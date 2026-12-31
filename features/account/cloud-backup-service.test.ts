import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCOUNT_STORAGE_KEY, type AccountProfile } from '@/domain/account';
import { createEmptyDatabase } from '@/domain/defaults';
import type { KeyBundle } from '@/domain/cloud-crypto';
import type { LinkShelfBackup } from '@/domain/schemas';
import { AccountStore } from '@/storage/account-store';
import { CLOUD_BACKUP_STORAGE_KEY, CloudBackupStore } from '@/storage/cloud-backup-store';
import type { StorageAdapter } from '@/storage/storage-adapter';
import { CloudBackupsExistError, CloudPremiumRequiredError, CloudUnauthorizedError, type CloudApi, type CloudBackupSummary, type CloudEncryption } from './cloud-api';
import { createCloudBackupService } from './cloud-backup-service';

vi.mock('@/domain/cloud-crypto', async (original) => {
  const actual = await original<typeof import('@/domain/cloud-crypto')>();
  // Fewer PBKDF2 rounds keep tests fast; the format is unchanged.
  return { ...actual, createKeyBundle: (passphrase: string) => actual.createKeyBundle(passphrase, 100_000) };
});

class MemoryStorage implements StorageAdapter {
  values: Record<string, unknown> = {};
  async get(key: string) { return structuredClone(this.values[key]); }
  async set(key: string, value: unknown) { this.values[key] = structuredClone(value); }
}

/** An in-memory stand-in for the backend's cloud API. */
class FakeServer implements CloudApi {
  encryption: CloudEncryption | null = null;
  keyBundle: KeyBundle | null = null;
  stored: Array<CloudBackupSummary & { bytes: Uint8Array<ArrayBuffer> }> = [];
  premium = true;
  revoked = false;
  private check() { if (this.revoked) throw new CloudUnauthorizedError('signed out'); }
  private settings() { return { encryption: this.encryption, keyBundle: this.keyBundle, limits: { keep: 10, maxBytes: 16 * 1024 * 1024 } }; }
  async getSettings() { this.check(); return this.settings(); }
  async putSettings(_token: string, input: { encryption: CloudEncryption; keyBundle?: KeyBundle; replaceExisting?: boolean }) {
    this.check();
    if (!this.premium) throw new CloudPremiumRequiredError('Cloud backup is part of LinkShelf Premium.');
    if (this.encryption && this.encryption !== input.encryption && this.stored.length && !input.replaceExisting) throw new CloudBackupsExistError('exists');
    // As the backend: a bundle for another data key replaces protection, and needs confirmation.
    const newKey = this.encryption === input.encryption && this.keyBundle?.recovery.ct !== input.keyBundle?.recovery.ct;
    if (newKey && !input.replaceExisting) throw new CloudBackupsExistError('exists');
    if (newKey || this.encryption !== input.encryption) this.stored = [];
    this.encryption = input.encryption;
    this.keyBundle = input.keyBundle ?? null;
    return this.settings();
  }
  async listBackups() { this.check(); return this.stored.map(({ bytes: _bytes, ...summary }) => summary).reverse(); }
  async upload(_token: string, input: { bytes: Uint8Array<ArrayBuffer>; checksum: string; encryption: CloudEncryption; linkCount?: number; projectCount?: number; deviceName: string }) {
    this.check();
    if (!this.premium) throw new CloudPremiumRequiredError('Cloud backup is part of LinkShelf Premium.');
    const summary: CloudBackupSummary = {
      id: `b${this.stored.length + 1}`, encryption: input.encryption, sizeBytes: input.bytes.byteLength, checksum: input.checksum,
      linkCount: input.linkCount ?? null, projectCount: input.projectCount ?? null, deviceName: input.deviceName, createdAt: new Date().toISOString(),
    };
    this.stored.push({ ...summary, bytes: input.bytes.slice() });
    return summary;
  }
  async download(_token: string, id: string) { this.check(); return this.stored.find(backup => backup.id === id)!.bytes.slice(); }
  async remove(_token: string, id: string) { this.check(); this.stored = this.stored.filter(backup => backup.id !== id); }
}

const profile = (premium = true): AccountProfile => ({
  id: 7, name: 'Test Person', email: 'person@example.test', emailVerified: true,
  plan: premium ? 'premium' : 'free', premiumEndsAt: null,
  entitlements: { cloud_backup: premium, shared_collections: premium, sync: premium },
});

function library(note: string): LinkShelfBackup {
  const database = createEmptyDatabase();
  return { format: 'linkshelf-backup', schemaVersion: 3, exportedAt: '2026-11-29T10:00:00.000Z', database: { ...database, projects: database.projects.map(project => ({ ...project, name: note })) } };
}

describe('cloud backup service', () => {
  let storage: MemoryStorage;
  let server: FakeServer;
  let unauthorized: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
  let current: LinkShelfBackup;

  function service(storageForDevice = storage) {
    return createCloudBackupService({
      accounts: new AccountStore(storageForDevice),
      api: server,
      store: new CloudBackupStore(storageForDevice),
      exportBackup: async () => current,
      clientName: async () => 'LinkShelf on Chrome (Windows)',
      onUnauthorized: unauthorized,
    });
  }

  function signIn(target: MemoryStorage, premium = true) {
    target.values[ACCOUNT_STORAGE_KEY] = { status: 'signed_in', token: '1|token', tokenExpiresAt: null, profile: profile(premium), refreshedAt: '2026-11-29T10:00:00.000Z' };
  }

  beforeEach(() => {
    storage = new MemoryStorage();
    server = new FakeServer();
    unauthorized = vi.fn<() => Promise<unknown>>(async () => undefined);
    current = library('Secret project name');
    signIn(storage);
  });

  it('reports unavailable without a backend and signed out without an account', async () => {
    const noBackend = createCloudBackupService({ accounts: new AccountStore(storage), api: null, store: new CloudBackupStore(storage), exportBackup: async () => current, clientName: async () => 'x', onUnauthorized: unauthorized });
    expect(await noBackend.state()).toEqual({ success: true, cloud: { status: 'unavailable' } });

    delete storage.values[ACCOUNT_STORAGE_KEY];
    expect(await service().state()).toEqual({ success: true, cloud: { status: 'signed_out' } });
  });

  it('starts unchosen, off and entitled for Premium', async () => {
    expect(await service().state()).toMatchObject({ success: true, cloud: { status: 'ready', entitled: true, encryption: null, unlocked: true, backups: [], autoEnabled: false } });
  });

  it('standard mode uploads a compressed backup with counts and restores it', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'standard' });

    expect(await cloud.backUpNow()).toMatchObject({ success: true, cloud: { backups: [{ encryption: 'standard', linkCount: 0, projectCount: 1 }] } });
    expect(server.stored[0].bytes[0]).toBe(0x1f); // gzip
    const restored = await cloud.restore('b1');

    expect(restored).toMatchObject({ success: true, name: expect.stringContaining('Cloud backup from') });
    if (restored.success) expect(restored.backup.database.projects[0].name).toBe('Secret project name');
  });

  it('private mode never sends readable data or the key, and shows the recovery key once', async () => {
    const cloud = service();

    const setUp = await cloud.setUp({ encryption: 'private', passphrase: 'correct horse battery staple' });
    expect(setUp).toMatchObject({ success: true, cloud: { encryption: 'private', unlocked: true } });
    if (!setUp.success) throw new Error('setup failed');
    expect(setUp.recoveryKey).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{4}){12}$/);

    await cloud.backUpNow();
    const uploaded = new TextDecoder().decode(server.stored[0].bytes);
    expect(uploaded.startsWith('LSE1')).toBe(true);
    expect(uploaded).not.toContain('Secret project name');
    expect(server.stored[0].linkCount).toBeNull();
    expect(JSON.stringify(server.keyBundle)).not.toContain((storage.values[CLOUD_BACKUP_STORAGE_KEY] as { dataKey: string }).dataKey);

    const restored = await cloud.restore('b1');
    if (!restored.success) throw new Error(restored.error.message);
    expect(restored.backup.database.projects[0].name).toBe('Secret project name');
  });

  it('a second computer must unlock with the passphrase, or recover with the recovery key', async () => {
    const first = service();
    const setUp = await first.setUp({ encryption: 'private', passphrase: 'correct horse battery staple' });
    await first.backUpNow();
    const recoveryKey = setUp.success ? setUp.recoveryKey! : '';

    const otherDevice = new MemoryStorage();
    signIn(otherDevice);
    const second = service(otherDevice);

    expect(await second.state()).toMatchObject({ cloud: { encryption: 'private', unlocked: false } });
    expect(await second.restore('b1')).toMatchObject({ success: false, code: 'locked' });
    expect(await second.unlock('wrong passphrase!!')).toMatchObject({ success: false, error: { message: expect.stringContaining('not correct') } });

    expect(await second.recover({ recoveryKey, newPassphrase: 'a brand new passphrase' })).toMatchObject({ success: true, cloud: { unlocked: true } });
    expect(await second.restore('b1')).toMatchObject({ success: true });

    // The first computer keeps working; a third unlocks with the new passphrase.
    expect(await first.restore('b1')).toMatchObject({ success: true });
    const third = new MemoryStorage();
    signIn(third);
    expect(await service(third).unlock('a brand new passphrase')).toMatchObject({ success: true, cloud: { unlocked: true } });
  });

  it('switching protection needs confirmation and replaces existing backups', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'standard' });
    await cloud.backUpNow();

    expect(await cloud.setUp({ encryption: 'private', passphrase: 'correct horse battery staple' })).toMatchObject({ success: false, code: 'backups_exist' });
    expect(server.stored).toHaveLength(1);

    expect(await cloud.setUp({ encryption: 'private', passphrase: 'correct horse battery staple', replaceExisting: true })).toMatchObject({ success: true, cloud: { encryption: 'private', backups: [] } });
  });

  it('a computer with an outdated key is locked instead of using it', async () => {
    const first = service();
    await first.setUp({ encryption: 'private', passphrase: 'correct horse battery staple' });
    const otherDevice = new MemoryStorage();
    signIn(otherDevice);
    const second = service(otherDevice);
    await second.unlock('correct horse battery staple');
    await second.setUp({ encryption: 'standard', replaceExisting: true });
    await second.setUp({ encryption: 'private', passphrase: 'chosen on the second one', replaceExisting: true });

    expect(await first.state()).toMatchObject({ cloud: { encryption: 'private', unlocked: false } });
    expect(await first.backUpNow()).toMatchObject({ success: false, code: 'locked' });
    expect(server.stored).toHaveLength(0);
    expect(await first.unlock('chosen on the second one')).toMatchObject({ success: true, cloud: { unlocked: true } });
    expect(await first.backUpNow()).toMatchObject({ success: true });
    expect(await second.restore('b1')).toMatchObject({ success: true });
  });

  it('a computer that has not noticed yet cannot replace a key chosen elsewhere', async () => {
    await service().setUp({ encryption: 'private', passphrase: 'correct horse battery staple' });
    const chosen = server.keyBundle;
    const otherDevice = new MemoryStorage();
    signIn(otherDevice);

    expect(await service(otherDevice).setUp({ encryption: 'private', passphrase: 'a different passphrase' }))
      .toMatchObject({ success: false, cloud: { encryption: 'private', unlocked: false }, error: { message: expect.stringContaining('already chosen on another computer') } });
    expect(server.keyBundle).toEqual(chosen);
  });

  it('a new passphrase keeps every backup and every unlocked computer working', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'private', passphrase: 'correct horse battery staple' });
    await cloud.backUpNow();

    expect(await cloud.changePassphrase('a brand new passphrase')).toMatchObject({ success: true, cloud: { unlocked: true } });
    expect(await cloud.restore('b1')).toMatchObject({ success: true });
  });

  it('refuses short passphrases before contacting the server', async () => {
    expect(await service().setUp({ encryption: 'private', passphrase: 'short' })).toMatchObject({ success: false, error: { message: expect.stringContaining('at least 10') } });
    expect(server.encryption).toBeNull();
  });

  it('detects a damaged download', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'standard' });
    await cloud.backUpNow();
    server.stored[0].bytes[20] ^= 0xff;

    expect(await cloud.restore('b1')).toMatchObject({ success: false, error: { message: expect.stringContaining('damaged') } });
  });

  it('free accounts cannot upload but can still restore and delete', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'standard' });
    await cloud.backUpNow();
    server.premium = false;
    signIn(storage, false);

    expect(await cloud.state()).toMatchObject({ cloud: { entitled: false } });
    expect(await cloud.backUpNow()).toMatchObject({ success: false, error: { message: expect.stringContaining('Premium') } });
    expect(await cloud.restore('b1')).toMatchObject({ success: true });
    expect(await cloud.remove('b1')).toMatchObject({ success: true, cloud: { backups: [] } });
  });

  it('daily backups run only when turned on, signed in and entitled', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'standard' });

    expect(await cloud.runDaily()).toBe('skipped');
    await cloud.setAutomatic(true);
    expect(await cloud.runDaily()).toBe('saved');
    expect(await cloud.state()).toMatchObject({ cloud: { autoEnabled: true, lastRun: { outcome: 'saved' } } });

    signIn(storage, false);
    expect(await cloud.runDaily()).toBe('skipped');
    expect(server.stored).toHaveLength(1);
  });

  it('a revoked token signs out instead of failing silently', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'standard' });
    await cloud.setAutomatic(true);
    server.revoked = true;

    expect(await cloud.backUpNow()).toMatchObject({ success: false, cloud: { status: 'signed_out' } });
    expect(await cloud.runDaily()).toBe('failed');
    expect(unauthorized).toHaveBeenCalledTimes(2);
  });

  it('forgetting on sign-out removes the data key and stops daily backups', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'private', passphrase: 'correct horse battery staple' });
    await cloud.setAutomatic(true);

    await cloud.forget();

    expect(storage.values[CLOUD_BACKUP_STORAGE_KEY]).toEqual({ version: 1, autoEnabled: false });
    expect(await cloud.state()).toMatchObject({ cloud: { unlocked: false, autoEnabled: false } });
  });

  it('a data key from another account is never used', async () => {
    const cloud = service();
    await cloud.setUp({ encryption: 'private', passphrase: 'correct horse battery staple' });
    storage.values[ACCOUNT_STORAGE_KEY] = { status: 'signed_in', token: 't', tokenExpiresAt: null, profile: { ...profile(), id: 99 }, refreshedAt: '2026-11-29T10:00:00.000Z' };

    expect(await cloud.state()).toMatchObject({ cloud: { unlocked: false } });
  });
});
