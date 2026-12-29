import { z } from 'zod';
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
  /** Private mode: the unwrapped data key (base64) and the account it belongs to. */
  dataKey: z.string().optional(),
  dataKeyAccount: z.number().int().optional(),
  lastRun: z.strictObject({
    at: z.iso.datetime(),
    outcome: z.enum(['saved', 'failed']),
    message: z.string().optional(),
  }).optional(),
});
export type CloudBackupLocalState = z.infer<typeof CloudBackupLocalStateSchema>;

const INITIAL: CloudBackupLocalState = { version: 1, autoEnabled: false };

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
