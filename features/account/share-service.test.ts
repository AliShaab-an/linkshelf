import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_STORAGE_KEY } from '@/domain/account';
import { createEmptyDatabase } from '@/domain/defaults';
import type { LinkShelfDatabase } from '@/domain/schemas';
import type { ShareContent } from '@/domain/shared-collections';
import { AccountStore } from '@/storage/account-store';
import type { StorageAdapter } from '@/storage/storage-adapter';
import { CloudUnauthorizedError } from './cloud-api';
import { createShareApi, type ShareApi, type SharedCollectionSummary } from './share-api';
import { createShareService } from './share-service';

class MemoryStorage implements StorageAdapter {
  values: Record<string, unknown> = {};
  async get(key: string) { return structuredClone(this.values[key]); }
  async set(key: string, value: unknown) { this.values[key] = structuredClone(value); }
}

class FakeShareApi implements ShareApi {
  shares: SharedCollectionSummary[] = [];
  lastContent?: ShareContent;
  lastExpiry?: number | null;
  revoked = false;
  async list() { if (this.revoked) throw new CloudUnauthorizedError('signed out'); return this.shares; }
  async share(_token: string, input: { projectId: string; includeNotes: boolean; expiresInDays?: number | null; content: ShareContent }) {
    this.lastContent = input.content;
    this.lastExpiry = input.expiresInDays;
    const existing = this.shares.find(share => share.projectId === input.projectId);
    const share: SharedCollectionSummary = {
      id: existing?.id ?? `s${this.shares.length + 1}`, url: `https://linkshelf.test/s/abcdefghijk${this.shares.length + 1}`,
      projectId: input.projectId, title: input.content.title, includeNotes: input.includeNotes, linkCount: input.content.items.length,
      views: 0, expiresAt: null, expired: false, updatedAt: '2026-11-30T10:00:00+00:00',
    };
    this.shares = [...this.shares.filter(item => item.projectId !== input.projectId), share];
    return share;
  }
  async stop(_token: string, id: string) { this.shares = this.shares.filter(share => share.id !== id); }
}

function library(): LinkShelfDatabase {
  const db = createEmptyDatabase();
  const inbox = db.projects[0];
  return {
    ...db,
    links: [{
      id: 'l1', sessionId: 's', projectId: inbox.id, title: 'Docs', url: 'https://docs.test/', normalizedUrl: 'https://docs.test/', domain: 'docs.test',
      note: 'private note', status: 'parked', pinnedBeforeParking: false, createdAt: '2026-11-30T10:00:00.000Z', updatedAt: '2026-11-30T10:00:00.000Z',
    }],
  };
}

describe('share service', () => {
  let storage: MemoryStorage;
  let api: FakeShareApi;
  let unauthorized: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
  let db: LinkShelfDatabase;

  const service = () => createShareService({ accounts: new AccountStore(storage), api, readDatabase: async () => db, onUnauthorized: unauthorized });
  const signIn = (premium = true) => {
    storage.values[ACCOUNT_STORAGE_KEY] = {
      status: 'signed_in', token: 't', tokenExpiresAt: null, refreshedAt: '2026-11-30T10:00:00.000Z',
      profile: { id: 1, name: 'P', email: 'p@example.test', emailVerified: true, plan: premium ? 'premium' : 'free', premiumEndsAt: null, entitlements: { shared_collections: premium } },
    };
  };

  beforeEach(() => {
    storage = new MemoryStorage();
    api = new FakeShareApi();
    unauthorized = vi.fn<() => Promise<unknown>>(async () => undefined);
    db = library();
    signIn();
  });

  it('lists projects with their shareable link counts', async () => {
    const result = await service().state();

    expect(result).toMatchObject({ success: true, shares: { status: 'ready', entitled: true, shares: [] } });
    if (result.success && result.shares.status === 'ready') expect(result.shares.projects[0].linkCount).toBe(1);
  });

  it('shares without notes unless asked, and updating keeps one share', async () => {
    const inbox = db.projects[0].id;
    const shares = service();

    const first = await shares.share({ projectId: inbox, includeNotes: false, expiresInDays: null });
    expect(first).toMatchObject({ success: true, shared: { linkCount: 1 } });
    expect(api.lastContent?.items[0]).toEqual({ title: 'Docs', url: 'https://docs.test/' });
    expect(api.lastExpiry).toBeNull();

    await shares.share({ projectId: inbox, includeNotes: true });
    expect(api.lastContent?.items[0].note).toBe('private note');
    expect(api.lastExpiry).toBeUndefined();
    expect(api.shares).toHaveLength(1);
  });

  it('refuses projects with nothing to share', async () => {
    db = { ...db, links: [] };

    expect(await service().share({ projectId: db.projects[0].id, includeNotes: false })).toMatchObject({ success: false, error: { message: expect.stringContaining('no saved links') } });
    expect(await service().share({ projectId: 'missing', includeNotes: false })).toMatchObject({ success: false, error: { message: expect.stringContaining('no longer exists') } });
  });

  it('stops sharing', async () => {
    await service().share({ projectId: db.projects[0].id, includeNotes: false });

    expect(await service().stop('s1')).toMatchObject({ success: true, shares: { shares: [] } });
  });

  it('reports free accounts and signed-out states', async () => {
    signIn(false);
    expect(await service().state()).toMatchObject({ shares: { entitled: false } });

    delete storage.values[ACCOUNT_STORAGE_KEY];
    expect(await service().state()).toEqual({ success: true, shares: { status: 'signed_out' } });

    const noBackend = createShareService({ accounts: new AccountStore(storage), api: null, readDatabase: async () => db, onUnauthorized: unauthorized });
    expect(await noBackend.state()).toEqual({ success: true, shares: { status: 'unavailable' } });
  });

  it('a revoked token signs the extension out', async () => {
    api.revoked = true;

    expect(await service().state()).toMatchObject({ success: false, shares: { status: 'signed_out' } });
    expect(unauthorized).toHaveBeenCalled();
  });
});

describe('share API client', () => {
  it('sends expiry only when chosen, so updates keep the current expiry', async () => {
    const bodies: unknown[] = [];
    const reply = { data: { id: 's1', url: 'https://linkshelf.test/s/abcdefghijkl', project_ref: 'p', title: 'T', include_notes: false, link_count: 1, views: 0, expires_at: null, expired: false, updated_at: null } };
    const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => { bodies.push(JSON.parse(String(init?.body))); return new Response(JSON.stringify(reply), { status: 201 }); });
    const client = createShareApi('https://linkshelf.test', fetcher as unknown as typeof fetch);
    const content = { title: 'T', items: [{ title: 'A', url: 'https://a.test' }] };

    await client.share('t', { projectId: 'p', includeNotes: false, content });
    await client.share('t', { projectId: 'p', includeNotes: false, expiresInDays: null, content });
    await client.share('t', { projectId: 'p', includeNotes: false, expiresInDays: 7, content });

    expect(bodies[0]).not.toHaveProperty('expires_in_days');
    expect(bodies[1]).toMatchObject({ expires_in_days: null });
    expect(bodies[2]).toMatchObject({ expires_in_days: 7, project_ref: 'p', include_notes: false, items: content.items });
  });
});
