import { z } from 'zod';
import type { StorageAdapter } from './storage-adapter';

/**
 * This device's sync state, in its own key. Backups, exports and recovery read only
 * `linkshelfDatabase`, so this never travels with them.
 */
export const SYNC_STORAGE_KEY = 'linkshelfSync';

export const SyncLocalStateSchema = z.strictObject({
  version: z.literal(1),
  /** Sync is on for this computer. Off by default. */
  enabled: z.boolean(),
  /** The account the cursor and shadow belong to. */
  accountId: z.number().int().optional(),
  /** The server copy this device synced with; missing before the first sync. */
  generation: z.string().optional(),
  /** The last server revision this device has seen. */
  cursor: z.number().int().nonnegative(),
  /** Per record: [modified time, content hash] as last agreed with the server. */
  shadow: z.record(z.string(), z.tuple([z.number(), z.string()])),
  lastSyncedAt: z.iso.datetime().optional(),
  lastRun: z.strictObject({
    at: z.iso.datetime(),
    outcome: z.enum(['synced', 'failed', 'paused']),
    message: z.string().optional(),
  }).optional(),
  /** Something the person should know, such as sync being turned off from another computer. */
  notice: z.string().optional(),
});
export type SyncLocalState = z.infer<typeof SyncLocalStateSchema>;

export const INITIAL_SYNC_STATE: SyncLocalState = { version: 1, enabled: false, cursor: 0, shadow: {} };

/** Serialized reads and writes; a damaged record means "off", never an error. */
export class SyncStore {
  private tail: Promise<unknown> = Promise.resolve();

  constructor(private readonly storage: StorageAdapter) {}

  private run<T>(action: () => Promise<T>): Promise<T> {
    const result = this.tail.then(action, action);
    this.tail = result.catch(() => undefined);
    return result;
  }

  private async read(): Promise<SyncLocalState> {
    const parsed = SyncLocalStateSchema.safeParse(await this.storage.get(SYNC_STORAGE_KEY));
    return parsed.success ? parsed.data : INITIAL_SYNC_STATE;
  }

  get(): Promise<SyncLocalState> {
    return this.run(() => this.read());
  }

  update(change: (state: SyncLocalState) => SyncLocalState): Promise<SyncLocalState> {
    return this.run(async () => {
      const next = SyncLocalStateSchema.parse(change(await this.read()));
      await this.storage.set(SYNC_STORAGE_KEY, next);
      return next;
    });
  }

  /** On sign-out: turn sync off and forget what was synced. Local data is untouched. */
  clear(): Promise<void> {
    return this.run(async () => {
      if ((await this.storage.get(SYNC_STORAGE_KEY)) !== undefined) await this.storage.set(SYNC_STORAGE_KEY, INITIAL_SYNC_STATE);
    });
  }
}
