import { describe, expect, it, vi } from 'vitest';
import { CloudPremiumRequiredError, CloudUnauthorizedError } from './cloud-api';
import { createSyncApi, SyncDisabledError, SyncResyncRequiredError } from './sync-api';

function api(...responses: Response[]) {
  const fetcher = vi.fn(async (..._args: unknown[]) => responses.shift() ?? new Response(null, { status: 500 }));
  return { client: createSyncApi('https://linkshelf.test', fetcher as unknown as typeof fetch), fetcher };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('sync API client', () => {
  it('pushes changes as JSON, leaving out the generation on a first sync', async () => {
    const { client, fetcher } = api(json(200, { generation: 'g'.repeat(26), rev: 1, results: [{ kind: 'link', id: 'l1', status: 'applied', rev: 1 }] }));
    const change = { kind: 'link' as const, id: 'l1', updated_at: 5, deleted: false, payload: { id: 'l1' } };

    await expect(client.push('t', { encryption: 'standard', generation: null, changes: [change] })).resolves.toMatchObject({ rev: 1 });

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://linkshelf.test/api/v1/sync/changes');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t');
    expect(JSON.parse(init.body as string)).toEqual({ encryption: 'standard', changes: [change] });
  });

  it('pulls after a cursor with its generation', async () => {
    const { client, fetcher } = api(json(200, { generation: 'g', rev: 9, has_more: false, changes: [{ kind: 'settings', id: 'settings', rev: 9, updated_at: 0, deleted: false, payload: 'Y2lwaGVy' }] }));

    await expect(client.pull('t', { since: 4, generation: 'g' })).resolves.toMatchObject({ rev: 9, changes: [{ payload: 'Y2lwaGVy' }] });
    expect((fetcher.mock.calls[0] as unknown as [string])[0]).toBe('https://linkshelf.test/api/v1/sync/changes?since=4&generation=g');
  });

  it('maps the server answers the service reacts to', async () => {
    const { client } = api(
      json(401, { message: 'Unauthenticated.' }),
      json(403, { error: 'premium_required', feature: 'sync' }),
      json(409, { error: 'resync_required' }),
      json(409, { error: 'sync_disabled' }),
      json(422, { message: 'Invalid', errors: { 'changes.0.payload': ['This record is too large to sync.'] } }),
      json(200, { unexpected: true }),
    );
    const pull = () => client.pull('t', { since: 0, generation: null });

    await expect(pull()).rejects.toBeInstanceOf(CloudUnauthorizedError);
    await expect(pull()).rejects.toBeInstanceOf(CloudPremiumRequiredError);
    await expect(pull()).rejects.toBeInstanceOf(SyncResyncRequiredError);
    await expect(pull()).rejects.toBeInstanceOf(SyncDisabledError);
    await expect(pull()).rejects.toThrow('too large to sync');
    await expect(pull()).rejects.toThrow('did not understand');
  });
});
