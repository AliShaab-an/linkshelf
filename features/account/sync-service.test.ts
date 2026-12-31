import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_STORAGE_KEY, type AccountProfile } from '@/domain/account';
import { createKeyBundle, dataKeyId, type KeyBundle } from '@/domain/cloud-crypto';
import { createEmptyDatabase, INBOX_PROJECT_ID } from '@/domain/defaults';
import type { LinkShelfDatabase, SavedLink } from '@/domain/schemas';
import { localRecords } from '@/domain/sync';
import { AccountStore } from '@/storage/account-store';
import { CloudBackupStore } from '@/storage/cloud-backup-store';
import { LinkShelfRepository } from '@/storage/repository';
import type { StorageAdapter } from '@/storage/storage-adapter';
import { SYNC_STORAGE_KEY, SyncStore } from '@/storage/sync-store';
import { CloudPremiumRequiredError, CloudUnauthorizedError, type CloudApi, type CloudEncryption } from './cloud-api';
import { SyncDisabledError, SyncResyncRequiredError, type PullResult, type PushResult, type SyncApi, type WireChange } from './sync-api';
import { createSyncService } from './sync-service';

class MemoryStorage implements StorageAdapter {
  values: Record<string, unknown> = {};
  async get(key: string) { return structuredClone(this.values[key]); }
  async set(key: string, value: unknown) { this.values[key] = structuredClone(value); }
}

type Stored = WireChange & { rev: number; serverUpdatedAt: number };

/** An in-memory stand-in for the backend's sync API, with the same rules (docs/sync.md). */
class FakeSyncServer implements SyncApi {
  generation: string | null = null;
  rev = 0;
  prunedRev = 0;
  records = new Map<string, Stored>();
  premium = true;
  revoked = false;
  encryption: CloudEncryption | null = 'standard';
  keyBundle: KeyBundle | null = null;
  calls = 0;
  private generations = 0;

  private check() {
    this.calls++;
    if (this.revoked) throw new CloudUnauthorizedError('signed out');
    if (!this.premium) throw new CloudPremiumRequiredError('Sync is part of LinkShelf Premium.');
  }

  async status() {
    this.calls++;
    return { enabled: this.generation !== null, generation: this.generation, recordCount: [...this.records.values()].filter(record => !record.deleted).length, lastChangeAt: null, maxChangesPerPush: 500 };
  }

  async push(_token: string, input: { encryption: CloudEncryption; generation: string | null; changes: WireChange[] }): Promise<PushResult> {
    this.check();
    if (input.encryption !== this.encryption) throw new Error('wrong protection');
    if (this.generation === null) {
      if (input.generation !== null) throw new SyncDisabledError('disabled');
      this.generation = `gen-${++this.generations}`;
    } else if (input.generation !== null && input.generation !== this.generation) {
      throw new SyncResyncRequiredError('resync');
    }
    const results: PushResult['results'] = input.changes.map((change) => {
      if (input.encryption === 'private' && !change.deleted && typeof change.payload !== 'string') throw new Error('Private records must be encrypted.');
      const key = `${change.kind}:${change.id}`;
      const current = this.records.get(key);
      if (change.updated_at > Date.now() + 5 * 60_000) return { kind: change.kind, id: change.id, status: 'clock_ahead' as const };
      if (current && current.updated_at >= change.updated_at) {
        const { serverUpdatedAt: _s, ...stored } = current;
        return { kind: change.kind, id: change.id, status: 'stale' as const, current: stored };
      }
      this.rev++;
      this.records.set(key, { ...structuredClone(change), payload: change.deleted ? null : structuredClone(change.payload), rev: this.rev, serverUpdatedAt: Date.now() });
      return { kind: change.kind, id: change.id, status: 'applied' as const };
    });
    return { generation: this.generation!, rev: this.rev, results };
  }

  async pull(_token: string, input: { since: number; generation: string | null }): Promise<PullResult> {
    this.check();
    if (this.generation === null) {
      if (input.generation !== null) throw new SyncDisabledError('disabled');
      return { generation: null, rev: 0, has_more: false, changes: [] };
    }
    if (input.generation !== null && input.generation !== this.generation) throw new SyncResyncRequiredError('resync');
    if (input.since > 0 && input.since < this.prunedRev) throw new SyncResyncRequiredError('resync');
    const changes = [...this.records.values()].filter(record => record.rev > input.since).sort((a, b) => a.rev - b.rev);
    const page = changes.slice(0, 3);
    const hasMore = changes.length > 3;
    return {
      generation: this.generation,
      rev: hasMore ? page[page.length - 1].rev : this.rev,
      has_more: hasMore,
      changes: page.map(({ serverUpdatedAt: _s, ...record }) => structuredClone(record)),
    };
  }

  async remove() {
    this.calls++;
    this.generation = null;
    this.records.clear();
    this.rev = 0;
  }

  /** As if the server copy was replaced: devices with the old generation must start over. */
  newGeneration() {
    this.generation = `gen-${++this.generations}`;
  }
}

const profile = (premium = true): AccountProfile => ({
  id: 7, name: 'Test Person', email: 'person@example.test', emailVerified: true,
  plan: premium ? 'premium' : 'free', premiumEndsAt: null,
  entitlements: { cloud_backup: premium, shared_collections: premium, sync: premium },
});

const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

function link(id: string, sessionId: string, projectId: string, extra: Partial<SavedLink> = {}): SavedLink {
  return {
    id, sessionId, projectId, title: `Link ${id}`, url: `https://${id}.test/`, normalizedUrl: `https://${id}.test/`, domain: `${id}.test`,
    status: 'parked', pinnedBeforeParking: false, createdAt: iso(-60_000), updatedAt: iso(-60_000), ...extra,
  };
}

/** One simulated computer: its own storage, library, and sync service. */
class Device {
  storage = new MemoryStorage();
  repository = new LinkShelfRepository(this.storage);
  backups = vi.fn<() => Promise<unknown>>(async () => 'saved');
  libraryChanged = vi.fn<() => Promise<unknown>>(async () => undefined);
  unauthorized = vi.fn<() => Promise<unknown>>(async () => undefined);
  service;

  constructor(server: FakeSyncServer, cloud: CloudApi) {
    this.storage.values[ACCOUNT_STORAGE_KEY] = { status: 'signed_in', token: '1|token', tokenExpiresAt: null, profile: profile(), refreshedAt: iso() };
    this.service = createSyncService({
      accounts: new AccountStore(this.storage),
      api: server,
      cloudApi: cloud,
      store: new SyncStore(this.storage),
      cloudStore: new CloudBackupStore(this.storage),
      readDatabase: () => this.repository.getDatabase(),
      updateDatabase: update => this.repository.updateDatabase(update),
      backupBeforeFirstSync: this.backups,
      onLibraryChanged: this.libraryChanged,
      onUnauthorized: this.unauthorized,
    });
  }

  edit(update: (db: LinkShelfDatabase) => LinkShelfDatabase) {
    return this.repository.updateDatabase(update);
  }

  database() {
    return this.repository.getDatabase();
  }

  syncState() {
    return new SyncStore(this.storage).get();
  }
}

/** The synced view of a library: what must be equal on every computer. */
async function syncedContent(device: Device) {
  const records = localRecords(await device.database());
  return Object.fromEntries([...records.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, record]) => [key, record.payload]));
}

describe('sync service', () => {
  let server: FakeSyncServer;
  let cloud: CloudApi;
  let a: Device;
  let b: Device;

  beforeEach(() => {
    server = new FakeSyncServer();
    cloud = {
      getSettings: async () => ({ encryption: server.encryption, keyBundle: server.keyBundle, limits: { keep: 10, maxBytes: 1 } }),
    } as unknown as CloudApi;
    a = new Device(server, cloud);
    b = new Device(server, cloud);
  });

  /** Give a computer the unwrapped key of a bundle, as entering the passphrase does. */
  function unlock(device: Device, { bundle, dataKey }: Awaited<ReturnType<typeof createKeyBundle>>) {
    device.storage.values.linkshelfCloudBackup = {
      version: 1, autoEnabled: false, dataKey: Buffer.from(dataKey).toString('base64'), dataKeyId: dataKeyId(bundle), dataKeyAccount: 7,
    };
  }

  async function seedA() {
    await a.edit(db => ({
      ...db,
      projects: [...db.projects, { id: 'p1', name: 'Research', isInbox: false, createdAt: iso(-60_000), updatedAt: iso(-60_000) }],
      sessions: [{ id: 's1', projectId: 'p1', createdAt: iso(-60_000), updatedAt: iso(-60_000), sourceWindowId: 3 }],
      links: [link('l1', 's1', 'p1', { note: 'Read first' }), link('l2', 's1', 'p1')],
      settings: { ...db.settings, displayDensity: 'compact', defaultProjectId: 'p1' },
    }));
  }

  it('reports unavailable without a backend and signed out without an account', async () => {
    const offline = createSyncService({
      accounts: new AccountStore(a.storage), api: null, cloudApi: null, store: new SyncStore(a.storage), cloudStore: new CloudBackupStore(a.storage),
      readDatabase: () => a.database(), updateDatabase: async () => undefined, backupBeforeFirstSync: async () => undefined,
      onLibraryChanged: async () => undefined, onUnauthorized: async () => undefined,
    });
    expect(await offline.state()).toEqual({ success: true, sync: { status: 'unavailable' } });

    delete a.storage.values[ACCOUNT_STORAGE_KEY];
    expect(await a.service.state()).toEqual({ success: true, sync: { status: 'signed_out' } });
  });

  it('starts off, and does nothing on schedule until turned on', async () => {
    expect(await a.service.state()).toMatchObject({ success: true, sync: { status: 'ready', entitled: true, enabled: false, encryption: 'standard', unlocked: true, pending: 0, serverRecords: null } });
    expect(await a.service.runScheduled()).toBe('skipped');
    expect(server.generation).toBeNull();
  });

  it('keeps two computers the same, combining both libraries on the first sync', async () => {
    await seedA();
    await b.edit(db => ({ ...db, sessions: [{ id: 'sb', projectId: INBOX_PROJECT_ID, createdAt: iso(-1000), updatedAt: iso(-1000) }], links: [link('lb', 'sb', INBOX_PROJECT_ID)] }));

    expect(await a.service.enable()).toMatchObject({ success: true, sync: { enabled: true, pending: 0, serverRecords: 6, lastRun: { outcome: 'synced' } } });
    expect(a.backups).toHaveBeenCalledOnce();
    expect(await b.service.enable()).toMatchObject({ success: true, sync: { enabled: true, pending: 0 } });
    await a.service.syncNow();

    const content = await syncedContent(a);
    expect(await syncedContent(b)).toEqual(content);
    expect(Object.keys(content)).toEqual(expect.arrayContaining(['l:l1', 'l:l2', 'l:lb', 'p:p1', 's:s1', 's:sb']));
    // The new computer adopted the existing settings instead of resetting them.
    expect((await b.database()).settings).toMatchObject({ displayDensity: 'compact', defaultProjectId: 'p1' });
    // Window ids stay on the computer they belong to.
    expect((await b.database()).sessions.find(session => session.id === 's1')?.sourceWindowId).toBeUndefined();
    expect((await a.database()).sessions.find(session => session.id === 's1')?.sourceWindowId).toBe(3);
    expect(b.libraryChanged).toHaveBeenCalled();
  });

  it('syncs edits and deletes both ways, and the newest edit of a record wins', async () => {
    await seedA();
    await a.service.enable();
    await b.service.enable();

    await a.edit(db => ({ ...db, links: db.links.filter(item => item.id !== 'l2').map(item => item.id === 'l1' ? { ...item, title: 'From A', updatedAt: iso(1000) } : item) }));
    await b.edit(db => ({ ...db, links: db.links.map(item => item.id === 'l1' ? { ...item, title: 'From B (later)', updatedAt: iso(2000) } : item) }));
    await a.service.syncNow();
    await b.service.syncNow();
    await a.service.syncNow();

    const [linksA, linksB] = [(await a.database()).links, (await b.database()).links];
    expect(linksA.map(item => [item.id, item.title])).toEqual([['l1', 'From B (later)']]);
    expect(await syncedContent(b)).toEqual(await syncedContent(a));
    expect(linksB).toHaveLength(1);
  });

  it('moves links to the Inbox when their project was deleted on another computer', async () => {
    await seedA();
    await a.service.enable();
    await b.service.enable();

    await b.repository.deleteProjectAndMoveToInbox('p1');
    await b.service.syncNow();
    await a.service.syncNow();
    await b.service.syncNow();

    const db = await a.database();
    expect(db.projects.map(project => project.id)).toEqual([INBOX_PROJECT_ID]);
    expect(db.links.every(item => item.projectId === INBOX_PROJECT_ID)).toBe(true);
    expect(db.settings.defaultProjectId).toBe(INBOX_PROJECT_ID);
    expect(await syncedContent(b)).toEqual(await syncedContent(a));
  });

  it('skips the network on local-edit triggers when nothing changed here', async () => {
    await seedA();
    await a.service.enable();
    const calls = server.calls;

    expect(await a.service.runScheduled('local')).toBe('synced');
    expect(server.calls).toBe(calls);

    await a.edit(db => ({ ...db, links: db.links.map(item => ({ ...item, note: 'changed', updatedAt: iso(500) })) }));
    expect((await a.service.state()).success && (await a.service.state())).toMatchObject({ sync: { pending: 2 } });
    await a.service.runScheduled('local');
    expect(server.calls).toBeGreaterThan(calls);
    expect(await a.service.state()).toMatchObject({ sync: { pending: 0 } });
  });

  it('a check costs one request when nothing is new, and brings in changes from another computer', async () => {
    await seedA();
    await a.service.enable();
    await b.service.enable();
    const before = server.calls;

    expect(await b.service.runScheduled('check')).toBe('synced');
    expect(server.calls - before).toBe(1);

    await a.edit(db => ({ ...db, links: db.links.map(item => item.id === 'l1' ? { ...item, title: 'Edited on A', updatedAt: iso(500) } : item) }));
    await a.service.runScheduled('local');
    await b.service.runScheduled('check');
    expect((await b.database()).links.find(item => item.id === 'l1')?.title).toBe('Edited on A');
    expect(await b.service.state()).toMatchObject({ sync: { pending: 0, lastRun: { outcome: 'synced' } } });
  });

  it('encrypts every record in Private mode, and needs the passphrase on each computer', async () => {
    server.encryption = 'private';
    const key = await createKeyBundle('correct horse battery', 100_000);
    server.keyBundle = key.bundle;
    unlock(a, key);
    await seedA();

    await a.service.enable();
    const stored = [...server.records.values()];
    expect(stored.length).toBeGreaterThan(0);
    expect(stored.every(record => record.deleted || typeof record.payload === 'string')).toBe(true);
    expect(JSON.stringify(stored)).not.toContain('Research');
    expect(JSON.stringify(stored)).not.toContain('l1.test');

    const locked = await b.service.enable();
    expect(locked).toMatchObject({ success: false, sync: { unlocked: false }, error: { message: expect.stringContaining('passphrase') } });
    expect((await b.database()).links).toHaveLength(0);

    unlock(b, key);
    expect(await b.service.syncNow()).toMatchObject({ success: true, sync: { unlocked: true } });
    await a.service.syncNow();
    expect(await syncedContent(b)).toEqual(await syncedContent(a));
  });

  it('reports records it cannot decrypt instead of applying them', async () => {
    server.encryption = 'private';
    const key = await createKeyBundle('correct horse battery', 100_000);
    server.keyBundle = key.bundle;
    unlock(a, key);
    unlock(b, key);
    await seedA();
    await a.service.enable();
    server.records.get('link:l1')!.payload = 'ZGFtYWdlZA==';

    const result = await b.service.enable();
    expect(result).toMatchObject({ success: true, sync: { lastRun: { outcome: 'failed', message: expect.stringContaining('could not be read') } } });
    expect((await b.database()).links.map(item => item.id)).toEqual(['l2']);
  });

  it('never sends anything encrypted with a key the account no longer uses', async () => {
    server.encryption = 'private';
    server.keyBundle = (await createKeyBundle('chosen on another computer', 100_000)).bundle;
    unlock(a, await createKeyBundle('an outdated passphrase', 100_000));
    await seedA();

    expect(await a.service.enable()).toMatchObject({ success: false, sync: { unlocked: false }, error: { message: expect.stringContaining('passphrase') } });
    expect(server.records.size).toBe(0);
  });

  it('turns off at once when protection is changed on this computer, and starts fresh when turned on again', async () => {
    await seedA();
    await a.service.enable();
    await server.remove();
    await a.service.protectionChanged();

    expect(await a.service.state()).toMatchObject({ sync: { enabled: false, notice: expect.stringContaining('you changed your cloud protection') } });
    expect(await a.service.enable()).toMatchObject({ success: true, sync: { enabled: true, pending: 0 } });
    expect(server.records.has('link:l1')).toBe(true);
    expect((await a.database()).links).toHaveLength(2);
  });

  it('changing protection says nothing when sync was never on', async () => {
    await a.service.protectionChanged();
    expect((await a.syncState()).notice).toBeUndefined();
  });

  it('turns sync off on other computers when the server copy is deleted', async () => {
    await seedA();
    await a.service.enable();
    await b.service.enable();

    expect(await a.service.deleteServerCopy()).toMatchObject({ success: true, sync: { enabled: false, serverRecords: null } });
    expect(await b.service.runScheduled()).toBe('failed');
    expect(await b.service.state()).toMatchObject({ sync: { enabled: false, notice: expect.stringContaining('turned off from another computer') } });
    // Nothing local was removed on either computer.
    expect((await a.database()).links).toHaveLength(2);
    expect((await b.database()).links).toHaveLength(2);
  });

  it('starts over when the server asks, without deleting anything local', async () => {
    await seedA();
    await a.service.enable();
    await b.service.enable();
    await b.edit(db => ({ ...db, links: [...db.links, link('offline', 's1', 'p1', { updatedAt: iso(100) })] }));
    server.newGeneration();

    expect(await b.service.syncNow()).toMatchObject({ success: true, sync: { lastRun: { outcome: 'synced' } } });
    expect((await b.syncState()).generation).toBe(server.generation);
    expect((await b.database()).links.map(item => item.id).sort()).toEqual(['l1', 'l2', 'offline']);
    await a.service.syncNow();
    expect(await syncedContent(a)).toEqual(await syncedContent(b));
  });

  it('pauses when Premium ends, leaving local data alone', async () => {
    await seedA();
    await a.service.enable();
    server.premium = false;
    await a.edit(db => ({ ...db, links: db.links.map(item => ({ ...item, note: 'later', updatedAt: iso(500) })) }));

    expect(await a.service.runScheduled()).toBe('failed');
    expect(await a.service.state()).toMatchObject({ sync: { enabled: true, pending: 2, lastRun: { outcome: 'paused', message: expect.stringContaining('paused') } } });
    expect((await a.database()).links.every(item => item.note === 'later')).toBe(true);
  });

  it('refuses to turn on without Premium', async () => {
    a.storage.values[ACCOUNT_STORAGE_KEY] = { status: 'signed_in', token: '1|token', tokenExpiresAt: null, profile: profile(false), refreshedAt: iso() };
    expect(await a.service.enable()).toMatchObject({ success: false, error: { message: 'Sync is part of LinkShelf Premium.' } });
    expect(server.generation).toBeNull();
    expect(await a.service.runScheduled()).toBe('skipped');
  });

  it('signs out when the token is no longer valid', async () => {
    await seedA();
    await a.service.enable();
    server.revoked = true;

    expect(await a.service.syncNow()).toMatchObject({ success: false, sync: { status: 'signed_out' } });
    expect(a.unauthorized).toHaveBeenCalled();
  });

  it('needs cloud protection chosen first', async () => {
    server.encryption = null;
    expect(await a.service.enable()).toMatchObject({ success: false, sync: { encryption: null }, error: { message: expect.stringContaining('Cloud backup') } });
  });

  it('forgets everything on sign-out', async () => {
    await seedA();
    await a.service.enable();
    await a.service.forget();

    expect(a.storage.values[SYNC_STORAGE_KEY]).toEqual({ version: 1, enabled: false, cursor: 0, shadow: {} });
  });
});
