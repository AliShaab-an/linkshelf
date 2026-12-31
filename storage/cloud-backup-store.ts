import { z } from 'zod';
import { dataKeyId, fromBase64, type KeyBundle } from '@/domain/cloud-crypto';
import type { StorageAdapter } from './storage-adapter';

/**
 * This device's cloud backup state, in its own key. Backups, exports and recovery read only
 * `linkshelfDatabase`, so the Private data key never leaves the device through them.
 */
export const CLOUD_BACKUP_STORAGE_KEY = 'linkshelfCloudBackup';

export const CloudBackupLocalStateSchema = z.strictObject({
  version: z.literal(1),
  /** Daily automatic cloud backup; off by default. */
  autoEnabled: z.boolean(),
  /** Private mode: the unwrapped data key (base64), which key it is, and the account it belongs to. */
  dataKey: z.string().optional(),
  dataKeyId: z.string().optional(),
  dataKeyAccount: z.number().int().optional(),
  lastRun: z.strictObject({
    at: z.iso.datetime(),
    outcome: z.enum(['saved', 'failed']),
    message: z.string().optional(),
  }).optional(),
});
export type CloudBackupLocalState = z.infer<typeof CloudBackupLocalStateSchema>;

const INITIAL: CloudBackupLocalState = { version: 1, autoEnabled: false };

/**
 * The Private data key held here, if it is the one the account uses now. Protection can be changed on
 * another computer; data written with an outdated key could never be opened again.
 */
export function currentDataKey(local: CloudBackupLocalState, accountId: number, bundle: KeyBundle | null): Uint8Array<ArrayBuffer> | null {
  return local.dataKey && local.dataKeyAccount === accountId && bundle && local.dataKeyId === dataKeyId(bundle)
    ? fromBase64(local.dataKey) : null;
}

/** Serialized reads and writes; a damaged record means "off, locked", never an error. */
export class CloudBackupStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: StorageAdapter) {}

  private run<T>(action: () => Promise<T>): Promise<T> {
    const result = this.tail.then(action, action);
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async read(): Promise<CloudBackupLocalState> {
    const parsed = CloudBackupLocalStateSchema.safeParse(await this.storage.get(CLOUD_BACKUP_STORAGE_KEY));
    return parsed.success ? parsed.data : INITIAL;
  }

  get(): Promise<CloudBackupLocalState> {
    return this.run(() => this.read());
  }

  update(change: (state: CloudBackupLocalState) => CloudBackupLocalState): Promise<CloudBackupLocalState> {
    return this.run(async () => {
      const next = CloudBackupLocalStateSchema.parse(change(await this.read()));
      await this.storage.set(CLOUD_BACKUP_STORAGE_KEY, next);
      return next;
    });
  }

  /** On sign-out: forget the data key and stop automatic backups. */
  clear(): Promise<void> {
    return this.run(async () => {
      if ((await this.storage.get(CLOUD_BACKUP_STORAGE_KEY)) !== undefined) await this.storage.set(CLOUD_BACKUP_STORAGE_KEY, INITIAL);
    });
  }
}
