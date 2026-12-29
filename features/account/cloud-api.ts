import { z } from 'zod';
import { KeyBundleSchema, type KeyBundle } from '@/domain/cloud-crypto';
import { AccountApiError } from './account-api';

export const CloudEncryptionSchema = z.enum(['standard', 'private']);
export type CloudEncryption = z.infer<typeof CloudEncryptionSchema>;

const SettingsSchema = z.object({
  data: z.object({
    encryption: CloudEncryptionSchema.nullable(),
    key_bundle: KeyBundleSchema.nullable(),
    limits: z.object({ keep: z.number().int().positive(), max_bytes: z.number().int().positive() }),
  }),
});

const BackupSchema = z.object({
  id: z.string().min(1),
  encryption: CloudEncryptionSchema,
  size_bytes: z.number().int().nonnegative(),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
  link_count: z.number().int().nullable(),
  project_count: z.number().int().nullable(),
  device_name: z.string().nullable(),
  created_at: z.string(),
});

export interface CloudSettings {
  encryption: CloudEncryption | null;
  keyBundle: KeyBundle | null;
  limits: { keep: number; maxBytes: number };
}

export interface CloudBackupSummary {
  id: string;
  encryption: CloudEncryption;
  sizeBytes: number;
  checksum: string;
  linkCount: number | null;
  projectCount: number | null;
  deviceName: string | null;
  createdAt: string;
}

/** The token was revoked or expired: the extension is signed out. */
export class CloudUnauthorizedError extends AccountApiError {}
/** The account's plan does not include cloud backup (uploads and settings only). */
export class CloudPremiumRequiredError extends AccountApiError {}
/** Changing protection would delete existing cloud backups; the person must confirm. */
export class CloudBackupsExistError extends AccountApiError {}

export interface CloudApi {
  getSettings(token: string): Promise<CloudSettings>;
  putSettings(token: string, input: { encryption: CloudEncryption; keyBundle?: KeyBundle; replaceExisting?: boolean }): Promise<CloudSettings>;
  listBackups(token: string): Promise<CloudBackupSummary[]>;
  upload(token: string, input: { bytes: Uint8Array<ArrayBuffer>; checksum: string; encryption: CloudEncryption; linkCount?: number; projectCount?: number; deviceName: string }): Promise<CloudBackupSummary>;
  download(token: string, id: string): Promise<Uint8Array<ArrayBuffer>>;
  remove(token: string, id: string): Promise<void>;
}

const UPLOAD_TIMEOUT_MS = 120_000;
const REQUEST_TIMEOUT_MS = 30_000;

export function createCloudApi(baseUrl: string, fetcher: typeof fetch = (...args) => fetch(...args)): CloudApi {
  async function request(method: string, path: string, token: string, body?: BodyInit, json = true, timeout = REQUEST_TIMEOUT_MS): Promise<Response> {
    let response: Response;
    try {
      response = await fetcher(`${baseUrl}/api/v1/cloud/${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          ...(json && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body,
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new AccountApiError('LinkShelf could not reach your account. Check your connection and try again.');
    }
    if (response.ok) return response;

    const details = await response.json().catch(() => null) as { error?: string; message?: string; errors?: Record<string, string[]> } | null;
    if (response.status === 401) throw new CloudUnauthorizedError('You were signed out. Sign in again to use cloud backup.');
    if (response.status === 403 && details?.error === 'premium_required') throw new CloudPremiumRequiredError('Cloud backup is part of LinkShelf Premium.');
    if (response.status === 409 && details?.error === 'backups_exist') throw new CloudBackupsExistError('Changing protection deletes your existing cloud backups and synced copy.');
    if (response.status === 404) throw new AccountApiError('That cloud backup no longer exists.');
    if (response.status === 410) throw new AccountApiError('That cloud backup can no longer be read. Choose another one.');
    if (response.status === 413) throw new AccountApiError('This backup is too large for cloud backup.');
    if (response.status === 422) {
      const first = details?.errors ? Object.values(details.errors)[0]?.[0] : undefined;
      throw new AccountApiError(first ?? details?.message ?? 'Your account refused this backup.');
    }
    if (response.status === 429) throw new AccountApiError('Too many cloud backups in a short time. Try again later.');
    throw new AccountApiError('Your account is not available right now. Try again later.');
  }

  async function parse<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
    const parsed = schema.safeParse(await response.json().catch(() => null));
    if (!parsed.success) throw new AccountApiError('Your account sent an answer LinkShelf did not understand. Try again later.');
    return parsed.data;
  }

  const settings = (data: z.infer<typeof SettingsSchema>['data']): CloudSettings => ({
    encryption: data.encryption,
    keyBundle: data.key_bundle,
    limits: { keep: data.limits.keep, maxBytes: data.limits.max_bytes },
  });

  const summary = (backup: z.infer<typeof BackupSchema>): CloudBackupSummary => ({
    id: backup.id,
    encryption: backup.encryption,
    sizeBytes: backup.size_bytes,
    checksum: backup.checksum,
    linkCount: backup.link_count,
    projectCount: backup.project_count,
    deviceName: backup.device_name,
    createdAt: backup.created_at,
  });

  return {
    async getSettings(token) {
      return settings((await parse(await request('GET', 'settings', token), SettingsSchema)).data);
    },

    async putSettings(token, input) {
      const body = JSON.stringify({
        encryption: input.encryption,
        ...(input.keyBundle ? { key_bundle: input.keyBundle } : {}),
        ...(input.replaceExisting ? { replace_existing: true } : {}),
      });
      return settings((await parse(await request('PUT', 'settings', token, body), SettingsSchema)).data);
    },

    async listBackups(token) {
      return (await parse(await request('GET', 'backups', token), z.object({ data: z.array(BackupSchema) }))).data.map(summary);
    },

    /** The body is the raw bytes; the details go in the query string (see docs/cloud-backup.md). */
    async upload(token, input) {
      const query = new URLSearchParams({ checksum: input.checksum, encryption: input.encryption, device_name: input.deviceName });
      if (input.encryption === 'standard') {
        if (input.linkCount !== undefined) query.set('link_count', String(input.linkCount));
        if (input.projectCount !== undefined) query.set('project_count', String(input.projectCount));
      }
      const response = await request('POST', `backups?${query}`, token, new Blob([input.bytes], { type: 'application/octet-stream' }), false, UPLOAD_TIMEOUT_MS);
      return summary((await parse(response, z.object({ data: BackupSchema }))).data);
    },

    async download(token, id) {
      const response = await request('GET', `backups/${encodeURIComponent(id)}`, token, undefined, true, UPLOAD_TIMEOUT_MS);
      return new Uint8Array(await response.arrayBuffer());
    },

    async remove(token, id) {
      await request('DELETE', `backups/${encodeURIComponent(id)}`, token);
    },
  };
}
