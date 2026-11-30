import { z } from 'zod';
import { AccountApiError } from './account-api';
import { CloudPremiumRequiredError, CloudUnauthorizedError, type CloudEncryption } from './cloud-api';

/** A record as the server sends and receives it (see the backend's docs/sync.md). */
export const WireChangeSchema = z.object({
  kind: z.enum(['project', 'session', 'link', 'settings']),
  id: z.string().min(1).max(100),
  updated_at: z.number().int().nonnegative(),
  deleted: z.boolean(),
  /** Standard: the record object. Private: base64 ciphertext. Null for deletes. */
  payload: z.union([z.record(z.string(), z.unknown()), z.string(), z.null()]),
});
export type WireChange = z.infer<typeof WireChangeSchema>;

const StatusSchema = z.object({
  data: z.object({
    enabled: z.boolean(),
    generation: z.string().nullable(),
    record_count: z.number().int().nonnegative(),
    last_change_at: z.string().nullable(),
    limits: z.object({ max_changes_per_push: z.number().int().positive(), page_size: z.number().int().positive() }),
  }),
});

const PushSchema = z.object({
  generation: z.string(),
  rev: z.number().int().nonnegative(),
  results: z.array(z.object({
    kind: z.string(),
    id: z.string(),
    status: z.enum(['applied', 'stale', 'clock_ahead', 'limit']),
    current: WireChangeSchema.optional(),
  })),
});

const PullSchema = z.object({
  generation: z.string().nullable(),
  rev: z.number().int().nonnegative(),
  has_more: z.boolean(),
  changes: z.array(WireChangeSchema.extend({ rev: z.number().int() })),
});

export interface SyncServerStatus {
  enabled: boolean;
  generation: string | null;
  recordCount: number;
  lastChangeAt: string | null;
  maxChangesPerPush: number;
}

export type PushResult = z.infer<typeof PushSchema>;
export type PullResult = z.infer<typeof PullSchema>;

/** The device's cursor can no longer be trusted: pull everything and merge again. */
export class SyncResyncRequiredError extends AccountApiError {}
/** The server copy was deleted (from another computer, or protection changed). */
export class SyncDisabledError extends AccountApiError {}

export interface SyncApi {
  status(token: string): Promise<SyncServerStatus>;
  push(token: string, input: { encryption: CloudEncryption; generation: string | null; changes: WireChange[] }): Promise<PushResult>;
  pull(token: string, input: { since: number; generation: string | null }): Promise<PullResult>;
  remove(token: string): Promise<void>;
}

export function createSyncApi(baseUrl: string, fetcher: typeof fetch = (...args) => fetch(...args)): SyncApi {
  async function request(method: string, path: string, token: string, body?: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await fetcher(`${baseUrl}/api/v1/${path}`, {
        method,
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new AccountApiError('LinkShelf could not reach your account. Check your connection; sync will try again.');
    }
    if (response.ok) return response;
    const details = await response.json().catch(() => null) as { error?: string; message?: string; errors?: Record<string, string[]> } | null;
    if (response.status === 401) throw new CloudUnauthorizedError('You were signed out. Sign in again to sync.');
    if (response.status === 403 && details?.error === 'premium_required') throw new CloudPremiumRequiredError('Sync is part of LinkShelf Premium.');
    if (response.status === 409 && details?.error === 'resync_required') throw new SyncResyncRequiredError('This computer needs to sync everything again.');
    if (response.status === 409 && details?.error === 'sync_disabled') throw new SyncDisabledError('Sync was turned off from another computer, or your cloud protection changed.');
    if (response.status === 422) {
      const first = details?.errors ? Object.values(details.errors)[0]?.[0] : undefined;
      throw new AccountApiError(first ?? details?.message ?? 'Your account refused these changes.');
    }
    if (response.status === 429) throw new AccountApiError('Too many sync requests in a short time. Sync will try again later.');
    throw new AccountApiError('Your account is not available right now. Sync will try again later.');
  }

  async function parse<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new AccountApiError('Your account sent an answer LinkShelf did not understand. Try again later.');
    return parsed.data;
  }

  return {
    async status(token) {
      const { data } = await parse(await request('GET', 'sync', token), StatusSchema);
      return { enabled: data.enabled, generation: data.generation, recordCount: data.record_count, lastChangeAt: data.last_change_at, maxChangesPerPush: data.limits.max_changes_per_push };
    },
    async push(token, input) {
      return parse(await request('POST', 'sync/changes', token, {
        encryption: input.encryption,
        ...(input.generation ? { generation: input.generation } : {}),
        changes: input.changes,
      }), PushSchema);
    },
    async pull(token, input) {
      const query = new URLSearchParams({ since: String(input.since) });
      if (input.generation) query.set('generation', input.generation);
      return parse(await request('GET', `sync/changes?${query}`, token), PullSchema);
    },
    async remove(token) {
      await request('DELETE', 'sync', token);
    },
  };
}
