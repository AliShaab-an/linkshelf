import { describe, expect, it, vi } from 'vitest';
import { CloudBackupsExistError, CloudPremiumRequiredError, CloudUnauthorizedError, createCloudApi } from './cloud-api';

const summary = {
  id: '01JZ', encryption: 'standard', size_bytes: 5, checksum: 'a'.repeat(64),
  link_count: 3, project_count: 1, device_name: 'LinkShelf on Chrome (Windows)', created_at: '2026-11-29T10:00:00+00:00',
};

function api(...responses: Response[]) {
  const fetcher = vi.fn(async (..._args: unknown[]) => responses.shift() ?? new Response(null, { status: 500 }));
  return { client: createCloudApi('https://linkshelf.test', fetcher as unknown as typeof fetch), fetcher };
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('cloud API client', () => {
  it('uploads the raw bytes with the details in the query string', async () => {
    const { client, fetcher } = api(json(201, { data: summary }));
    const bytes = new Uint8Array([1, 2, 3, 4, 5]);

    await expect(client.upload('t', { bytes, checksum: 'a'.repeat(64), encryption: 'standard', linkCount: 3, projectCount: 1, deviceName: 'LinkShelf on Chrome (Windows)' }))
      .resolves.toMatchObject({ id: '01JZ', linkCount: 3, sizeBytes: 5 });

    const [url, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    const parsed = new URL(url);
    expect(parsed.pathname).toBe('/api/v1/cloud/backups');
    expect(Object.fromEntries(parsed.searchParams)).toEqual({ checksum: 'a'.repeat(64), encryption: 'standard', device_name: 'LinkShelf on Chrome (Windows)', link_count: '3', project_count: '1' });
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t');
    expect(init.body).toBeInstanceOf(Blob);
    expect((init.body as Blob).type).toBe('application/octet-stream');
    expect(new Uint8Array(await (init.body as Blob).arrayBuffer())).toEqual(bytes);
  });

  it('never sends content counts for private backups', async () => {
    const { client, fetcher } = api(json(201, { data: { ...summary, encryption: 'private', link_count: null, project_count: null } }));

    await client.upload('t', { bytes: new Uint8Array([1]), checksum: 'a'.repeat(64), encryption: 'private', linkCount: 3, projectCount: 1, deviceName: 'x' });

    const url = new URL((fetcher.mock.calls[0] as unknown as [string])[0]);
    expect(url.searchParams.has('link_count')).toBe(false);
    expect(url.searchParams.has('project_count')).toBe(false);
  });

  it('maps signed-out, premium and conflict answers to their own errors', async () => {
    const { client } = api(
      json(401, { message: 'Unauthenticated.' }),
      json(403, { error: 'premium_required', feature: 'cloud_backup' }),
      json(409, { error: 'backups_exist' }),
      json(422, { message: 'Invalid', errors: { checksum: ['The backup was damaged on the way. Try again.'] } }),
    );

    await expect(client.listBackups('t')).rejects.toBeInstanceOf(CloudUnauthorizedError);
    await expect(client.putSettings('t', { encryption: 'standard' })).rejects.toBeInstanceOf(CloudPremiumRequiredError);
    await expect(client.putSettings('t', { encryption: 'standard' })).rejects.toBeInstanceOf(CloudBackupsExistError);
    await expect(client.listBackups('t')).rejects.toThrow('damaged on the way');
  });

  it('explains a backup whose stored file can no longer be read', async () => {
    const { client } = api(json(410, { error: 'backup_unreadable' }));

    await expect(client.download('t', '01JZ')).rejects.toThrow('can no longer be read');
  });

  it('downloads bytes exactly as stored', async () => {
    const { client } = api(new Response(new Uint8Array([9, 8, 7]), { status: 200 }));

    expect(await client.download('t', '01JZ')).toEqual(new Uint8Array([9, 8, 7]));
  });
});
