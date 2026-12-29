import { z } from 'zod';
import type { ShareContent } from '@/domain/shared-collections';
import { AccountApiError } from './account-api';
import { CloudPremiumRequiredError, CloudUnauthorizedError } from './cloud-api';

const ShareSchema = z.object({
  id: z.string().min(1),
  url: z.url(),
  project_ref: z.string(),
  title: z.string(),
  include_notes: z.boolean(),
  link_count: z.number().int().nonnegative(),
  views: z.number().int().nonnegative(),
  expires_at: z.string().nullable(),
  expired: z.boolean(),
  updated_at: z.string().nullable(),
});

export interface SharedCollectionSummary {
  id: string;
  url: string;
  projectId: string;
  title: string;
  includeNotes: boolean;
  linkCount: number;
  views: number;
  expiresAt: string | null;
  expired: boolean;
  updatedAt: string | null;
}

export interface ShareApi {
  list(token: string): Promise<SharedCollectionSummary[]>;
  /** `expiresInDays`: undefined keeps the current expiry, null removes it. */
  share(token: string, input: { projectId: string; includeNotes: boolean; expiresInDays?: number | null; content: ShareContent }): Promise<SharedCollectionSummary>;
  stop(token: string, id: string): Promise<void>;
}

export function createShareApi(baseUrl: string, fetcher: typeof fetch = (...args) => fetch(...args)): ShareApi {
  async function request(method: string, path: string, token: string, body?: unknown): Promise<Response> {
    let response: Response;
    try {
      response = await fetcher(`${baseUrl}/api/v1/${path}`, {
        method,
        headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      throw new AccountApiError('LinkShelf could not reach your account. Check your connection and try again.');
    }
    if (response.ok) return response;
    const details = await response.json().catch(() => null) as { error?: string; message?: string; errors?: Record<string, string[]> } | null;
    if (response.status === 401) throw new CloudUnauthorizedError('You were signed out. Sign in again to share collections.');
    if (response.status === 403 && details?.error === 'premium_required') throw new CloudPremiumRequiredError('Shared collections are part of LinkShelf Premium.');
    if (response.status === 404) throw new AccountApiError('That shared collection no longer exists.');
    if (response.status === 422) {
      const first = details?.errors ? Object.values(details.errors)[0]?.[0] : undefined;
      throw new AccountApiError(first ?? details?.message ?? 'Your account refused this shared collection.');
    }
    if (response.status === 429) throw new AccountApiError('Too many changes in a short time. Try again in a minute.');
    throw new AccountApiError('Your account is not available right now. Try again later.');
  }

  const summary = (share: z.infer<typeof ShareSchema>): SharedCollectionSummary => ({
    id: share.id, url: share.url, projectId: share.project_ref, title: share.title, includeNotes: share.include_notes,
    linkCount: share.link_count, views: share.views, expiresAt: share.expires_at, expired: share.expired, updatedAt: share.updated_at,
  });

  async function parse<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new AccountApiError('Your account sent an answer LinkShelf did not understand. Try again later.');
    return parsed.data;
  }

  return {
    async list(token) {
      return (await parse(await request('GET', 'shares', token), z.object({ data: z.array(ShareSchema) }))).data.map(summary);
    },
    async share(token, input) {
      const body = {
        project_ref: input.projectId,
        title: input.content.title,
        include_notes: input.includeNotes,
        ...(input.content.description ? { description: input.content.description } : {}),
        ...(input.expiresInDays !== undefined ? { expires_in_days: input.expiresInDays } : {}),
        items: input.content.items,
      };
      return summary((await parse(await request('POST', 'shares', token, body), z.object({ data: ShareSchema }))).data);
    },
    async stop(token, id) {
      await request('DELETE', `shares/${encodeURIComponent(id)}`, token);
    },
  };
}
