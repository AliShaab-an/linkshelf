import type { AccountState } from '@/domain/account';
import { readBackupFile, stringifyBackup } from '@/domain/backup';
import {
  CloudKeyError,
  createKeyBundle,
  dataKeyId,
  decryptPayload,
  encryptPayload,
  gunzip,
  gzip,
  rewrapWithPassphrase,
  sha256Hex,
  toBase64,
  unwrapWithPassphrase,
  unwrapWithRecoveryKey,
  type KeyBundle,
} from '@/domain/cloud-crypto';
import type { LinkShelfBackup } from '@/domain/schemas';
import type { AccountStore } from '@/storage/account-store';
import { currentDataKey, type CloudBackupLocalState, type CloudBackupStore } from '@/storage/cloud-backup-store';
import { AccountApiError } from './account-api';
import {
  CloudBackupsExistError,
  CloudUnauthorizedError,
  type CloudApi,
  type CloudBackupSummary,
  type CloudEncryption,
  type CloudSettings,
} from './cloud-api';

/** What the interface may see: never the token, key bundle or data key. */
export type CloudView =
  | { status: 'unavailable' }
  | { status: 'signed_out' }
  | {
    status: 'ready';
    /** The plan includes cloud backup (uploads and settings). Listing and restoring work regardless. */
    entitled: boolean;
    encryption: CloudEncryption | null;
    /** Private mode: this device holds the data key. Always true for Standard. */
    unlocked: boolean;
    backups: CloudBackupSummary[];
    limits: CloudSettings['limits'];
    autoEnabled: boolean;
    lastRun?: CloudBackupLocalState['lastRun'];
  };

export type CloudResult<T = object> =
  | ({ success: true; cloud: CloudView } & T)
  | { success: false; cloud?: CloudView; error: { message: string }; code?: 'backups_exist' | 'locked' };

export interface CloudBackupServiceOptions {
  accounts: AccountStore;
  api: CloudApi | null;
  store: CloudBackupStore;
  exportBackup: () => Promise<LinkShelfBackup>;
  clientName: () => Promise<string>;
  /** Called when the backend says the token is no longer valid. */
  onUnauthorized: () => Promise<unknown>;
  /** Protection was chosen or changed here; anything synced with the old one is gone from the server. */
  onProtectionChanged?: () => Promise<unknown>;
  now?: () => Date;
}

const FEATURE = 'cloud_backup';

export function createCloudBackupService(options: CloudBackupServiceOptions) {
  const { accounts, api, store, exportBackup, clientName, onUnauthorized, onProtectionChanged, now = () => new Date() } = options;

  type SignedIn = Extract<AccountState, { status: 'signed_in' }>;

  async function signedIn(): Promise<SignedIn | null> {
    const state = await accounts.get();
    return state.status === 'signed_in' ? state : null;
  }

  /** The Private data key for this account, if this device has the current one. */
  function dataKeyFor(local: CloudBackupLocalState, account: SignedIn, settings: CloudSettings): Uint8Array<ArrayBuffer> | null {
    return currentDataKey(local, account.profile.id, settings.keyBundle);
  }

  async function view(account: SignedIn, settings?: CloudSettings): Promise<CloudView> {
    const [current, backups, local] = await Promise.all([
      settings ? Promise.resolve(settings) : api!.getSettings(account.token),
      api!.listBackups(account.token),
      store.get(),
    ]);
    return {
      status: 'ready',
      entitled: account.profile.entitlements[FEATURE] === true,
      encryption: current.encryption,
      unlocked: current.encryption !== 'private' || dataKeyFor(local, account, current) !== null,
      backups,
      limits: current.limits,
      autoEnabled: local.autoEnabled,
      ...(local.lastRun ? { lastRun: local.lastRun } : {}),
    };
  }

  /** Run an action for the signed-in account and answer with a fresh view. */
  async function act<T extends object>(step: (account: SignedIn) => Promise<T & { settings?: CloudSettings }>): Promise<CloudResult<T>> {
    if (!api) return { success: true, cloud: { status: 'unavailable' } } as CloudResult<T>;
    const account = await signedIn();
    if (!account) return { success: true, cloud: { status: 'signed_out' } } as CloudResult<T>;
    try {
      const { settings, ...rest } = await step(account);
      return { success: true, cloud: await view(account, settings), ...rest } as CloudResult<T>;
    } catch (error) {
      if (error instanceof CloudUnauthorizedError) {
        await onUnauthorized().catch(() => undefined);
        return { success: false, cloud: { status: 'signed_out' }, error: { message: error.message } };
      }
      const message = error instanceof AccountApiError || error instanceof CloudKeyError || error instanceof Error
        ? error.message
        : 'LinkShelf could not complete this cloud backup action.';
      const code = error instanceof CloudBackupsExistError ? 'backups_exist' as const : error instanceof LockedError ? 'locked' as const : undefined;
      const cloud = await view(account).catch(() => undefined);
      return { success: false, ...(cloud ? { cloud } : {}), error: { message }, ...(code ? { code } : {}) };
    }
  }

  async function rememberKey(account: SignedIn, dataKey: Uint8Array, bundle: KeyBundle) {
    await store.update(state => ({ ...state, dataKey: toBase64(dataKey), dataKeyId: dataKeyId(bundle), dataKeyAccount: account.profile.id }));
  }

  /** Make, compress, (encrypt,) and upload one backup of the library. */
  async function upload(account: SignedIn): Promise<CloudBackupSummary> {
    const settings = await api!.getSettings(account.token);
    if (!settings.encryption) throw new Error('Choose how cloud backups are protected first.');
    const backup = await exportBackup();
    let bytes = await gzip(new TextEncoder().encode(stringifyBackup(backup)));
    if (settings.encryption === 'private') {
      const dataKey = dataKeyFor(await store.get(), account, settings);
      if (!dataKey) throw new LockedError('Enter your passphrase on this computer to back up privately.');
      bytes = await encryptPayload(dataKey, bytes);
    }
    if (bytes.byteLength > settings.limits.maxBytes) throw new Error('This library is too large for cloud backup.');
    return api!.upload(account.token, {
      bytes,
      checksum: await sha256Hex(bytes),
      encryption: settings.encryption,
      ...(settings.encryption === 'standard' ? { linkCount: backup.database.links.length, projectCount: backup.database.projects.length } : {}),
      deviceName: await clientName(),
    });
  }

  async function recordRun(outcome: 'saved' | 'failed', message?: string) {
    await store.update(state => ({ ...state, lastRun: { at: now().toISOString(), outcome, ...(message ? { message } : {}) } }));
  }

  const service = {
    state: () => act(async () => ({})),

    /** Choose protection the first time (or switch, after confirmation). Private returns the recovery key once. */
    setUp: (input: { encryption: CloudEncryption; passphrase?: string; replaceExisting?: boolean }) =>
      act<{ recoveryKey?: string }>(async (account) => {
        // Only a deliberate change replaces protection; otherwise someone chose it elsewhere in the meantime.
        const save = (settings: Parameters<CloudApi['putSettings']>[1]) => api!.putSettings(account.token, { ...settings, replaceExisting: input.replaceExisting })
          .catch((error: unknown) => {
            throw error instanceof CloudBackupsExistError && !input.replaceExisting
              ? new CloudBackupsExistError('Cloud protection was already chosen on another computer, so nothing was changed.') : error;
          });
        if (input.encryption === 'standard') {
          const settings = await save({ encryption: 'standard' });
          await store.update(state => ({ version: 1, autoEnabled: state.autoEnabled, ...(state.lastRun ? { lastRun: state.lastRun } : {}) }));
          await onProtectionChanged?.();
          return { settings };
        }
        const { bundle, dataKey, recoveryKey } = await createKeyBundle(input.passphrase ?? '');
        const settings = await save({ encryption: 'private', keyBundle: bundle });
        await rememberKey(account, dataKey, bundle);
        await onProtectionChanged?.();
        return { settings, recoveryKey };
      }),

    /** Private mode on a new computer: unlock with the passphrase. */
    unlock: (passphrase: string) => act(async (account) => {
      const settings = await api!.getSettings(account.token);
      if (settings.encryption !== 'private' || !settings.keyBundle) throw new Error('Cloud backups for this account are not end-to-end encrypted.');
      await rememberKey(account, await unwrapWithPassphrase(settings.keyBundle, passphrase), settings.keyBundle);
      return { settings };
    }),

    /** Forgotten passphrase: unlock with the recovery key and choose a new passphrase. */
    recover: (input: { recoveryKey: string; newPassphrase: string }) => act(async (account) => {
      const current = await api!.getSettings(account.token);
      if (current.encryption !== 'private' || !current.keyBundle) throw new Error('Cloud backups for this account are not end-to-end encrypted.');
      const dataKey = await unwrapWithRecoveryKey(current.keyBundle, input.recoveryKey);
      const bundle = await rewrapWithPassphrase(current.keyBundle, dataKey, input.newPassphrase);
      const settings = await api!.putSettings(account.token, { encryption: 'private', keyBundle: bundle });
      await rememberKey(account, dataKey, bundle);
      return { settings };
    }),

    /** Change the passphrase on a computer that is already unlocked. */
    changePassphrase: (newPassphrase: string) => act(async (account) => {
      const current = await api!.getSettings(account.token);
      const dataKey = dataKeyFor(await store.get(), account, current);
      if (current.encryption !== 'private' || !current.keyBundle) throw new Error('Cloud backups for this account are not end-to-end encrypted.');
      if (!dataKey) throw new LockedError('Unlock cloud backup on this computer first.');
      const settings = await api!.putSettings(account.token, { encryption: 'private', keyBundle: await rewrapWithPassphrase(current.keyBundle, dataKey, newPassphrase) });
      return { settings };
    }),

    backUpNow: () => act(async (account) => {
      try {
        await upload(account);
        await recordRun('saved');
        return {};
      } catch (error) {
        await recordRun('failed', error instanceof Error ? error.message : undefined);
        throw error;
      }
    }),

    /** Download, verify, decrypt and validate one backup; the caller previews and imports it. */
    restore: (id: string) => act<{ backup: LinkShelfBackup; name: string }>(async (account) => {
      const summary = (await api!.listBackups(account.token)).find(backup => backup.id === id);
      if (!summary) throw new Error('That cloud backup no longer exists.');
      let bytes = await api!.download(account.token, id);
      if (await sha256Hex(bytes) !== summary.checksum) throw new Error('This cloud backup was damaged on the way. Try again.');
      if (summary.encryption === 'private') {
        const dataKey = dataKeyFor(await store.get(), account, await api!.getSettings(account.token));
        if (!dataKey) throw new LockedError('Enter your passphrase on this computer to restore this backup.');
        bytes = await decryptPayload(dataKey, bytes);
      }
      const json = new TextDecoder().decode(await gunzip(bytes));
      const backup = await readBackupFile({ size: json.length, text: async () => json });
      return { backup, name: `Cloud backup from ${new Date(summary.createdAt).toLocaleString()}` };
    }),

    remove: (id: string) => act(async (account) => {
      await api!.remove(account.token, id);
      return {};
    }),

    setAutomatic: (enabled: boolean) => act(async () => {
      await store.update(state => ({ ...state, autoEnabled: enabled }));
      return {};
    }),

    /** The daily alarm. Never throws, and does nothing unless every condition holds. */
    async runDaily(): Promise<'saved' | 'skipped' | 'failed'> {
      try {
        if (!api) return 'skipped';
        const account = await signedIn();
        const local = await store.get();
        if (!account || !local.autoEnabled || account.profile.entitlements[FEATURE] !== true) return 'skipped';
        await upload(account);
        await recordRun('saved');
        return 'saved';
      } catch (error) {
        if (error instanceof CloudUnauthorizedError) await onUnauthorized().catch(() => undefined);
        await recordRun('failed', error instanceof Error ? error.message : undefined).catch(() => undefined);
        return 'failed';
      }
    },

    /** Called when the extension is signed out. */
    forget: () => store.clear(),
  };

  return service;
}

/** Private mode needs the passphrase on this computer first. */
class LockedError extends Error {}

export type CloudBackupService = ReturnType<typeof createCloudBackupService>;
