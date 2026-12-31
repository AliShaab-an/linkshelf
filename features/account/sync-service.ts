import type { AccountState } from '@/domain/account';
import { decryptPayload, encryptPayload, fromBase64, toBase64, type KeyBundle } from '@/domain/cloud-crypto';
import { INBOX_PROJECT_ID } from '@/domain/constants';
import type { LinkShelfDatabase } from '@/domain/schemas';
import { localChanges, mergeRemoteChanges, withAgreed, type SyncChange, type SyncShadow } from '@/domain/sync';
import type { AccountStore } from '@/storage/account-store';
import { currentDataKey, type CloudBackupStore } from '@/storage/cloud-backup-store';
import { INITIAL_SYNC_STATE, type SyncLocalState, type SyncStore } from '@/storage/sync-store';
import { AccountApiError } from './account-api';
import { CloudPremiumRequiredError, CloudUnauthorizedError, type CloudApi, type CloudEncryption } from './cloud-api';
import { SyncDisabledError, SyncResyncRequiredError, type SyncApi, type WireChange } from './sync-api';

/** What the interface may see: never the token, data key or shadow. */
export type SyncView =
  | { status: 'unavailable' }
  | { status: 'signed_out' }
  | {
    status: 'ready';
    /** The plan includes sync. Turning it off and deleting the server copy work regardless. */
    entitled: boolean;
    enabled: boolean;
    /** The account's cloud protection; sync needs it chosen first (in Cloud backup). */
    encryption: CloudEncryption | null;
    /** Private mode: this computer holds the data key. Always true for Standard. */
    unlocked: boolean;
    running: boolean;
    /** Local changes not yet synced (only counted while sync is on). */
    pending: number;
    lastSyncedAt?: string;
    lastRun?: SyncLocalState['lastRun'];
    notice?: string;
    /** Records kept by the server for this account, or null when it has no copy. */
    serverRecords: number | null;
  };

export type SyncResult =
  | { success: true; sync: SyncView }
  | { success: false; sync?: SyncView; error: { message: string } };

export interface SyncServiceOptions {
  accounts: AccountStore;
  api: SyncApi | null;
  cloudApi: CloudApi | null;
  store: SyncStore;
  cloudStore: CloudBackupStore;
  readDatabase: () => Promise<LinkShelfDatabase>;
  /** Write through the validated storage path; the callback gets the current library. */
  updateDatabase: (update: (current: LinkShelfDatabase) => LinkShelfDatabase) => Promise<unknown>;
  /** A local automatic backup before this computer's first sync. */
  backupBeforeFirstSync: () => Promise<unknown>;
  /** After remote changes were written (for example, to reschedule reminders). */
  onLibraryChanged: () => Promise<unknown>;
  onUnauthorized: () => Promise<unknown>;
  now?: () => number;
}

const FEATURE = 'sync';

/**
 * Why a sync runs:
 * - `full`: push and pull (startup, Sync now, turning sync on);
 * - `local`: only if something changed on this computer (shortly after a local edit);
 * - `check`: push local changes if any, otherwise ask the server whether anything is new
 *   (one small request) and merge only when it is (every minute, and when a window gains focus).
 */
export type SyncTrigger = 'full' | 'local' | 'check';
const PUSH_BATCH = 200;
const MAX_PULL_PAGES = 500;

/** Private mode needs the passphrase on this computer first. */
class LockedError extends Error {}

export function createSyncService(options: SyncServiceOptions) {
  const { accounts, api, cloudApi, store, cloudStore, readDatabase, updateDatabase, backupBeforeFirstSync, onLibraryChanged, onUnauthorized } = options;
  const now = options.now ?? (() => Date.now());
  type SignedIn = Extract<AccountState, { status: 'signed_in' }>;

  let running: Promise<void> | null = null;
  let again = false;

  async function signedIn(): Promise<SignedIn | null> {
    const state = await accounts.get();
    return state.status === 'signed_in' ? state : null;
  }

  async function dataKey(account: SignedIn, bundle: KeyBundle | null): Promise<Uint8Array<ArrayBuffer> | null> {
    return currentDataKey(await cloudStore.get(), account.profile.id, bundle);
  }

  async function encode(change: SyncChange, key: Uint8Array<ArrayBuffer> | null): Promise<WireChange> {
    let payload: WireChange['payload'] = change.payload;
    if (key && change.payload) payload = toBase64(await encryptPayload(key, new TextEncoder().encode(JSON.stringify(change.payload))));
    return { kind: change.kind, id: change.id, updated_at: change.updatedAt, deleted: change.deleted, payload };
  }

  /** Null when the record cannot be read here (wrong key, damaged, or the wrong shape). */
  async function decode(wire: WireChange, key: Uint8Array<ArrayBuffer> | null): Promise<SyncChange | null> {
    if (wire.deleted) return { kind: wire.kind, id: wire.id, updatedAt: wire.updated_at, deleted: true, payload: null };
    try {
      let payload: unknown = wire.payload;
      if (key) {
        if (typeof payload !== 'string') return null;
        payload = JSON.parse(new TextDecoder().decode(await decryptPayload(key, fromBase64(payload))));
      }
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
      return { kind: wire.kind, id: wire.id, updatedAt: wire.updated_at, deleted: false, payload: payload as Record<string, unknown> };
    } catch {
      return null;
    }
  }

  /** The local state for this account; a different account starts from nothing. */
  async function stateFor(account: SignedIn): Promise<SyncLocalState> {
    const local = await store.get();
    if (local.accountId === account.profile.id) return local;
    return { ...INITIAL_SYNC_STATE, accountId: account.profile.id };
  }

  /** One round: push local changes, pull remote ones, merge them into the library. */
  async function cycle(account: SignedIn, trigger: SyncTrigger): Promise<void> {
    const local = await stateFor(account);
    if (!local.enabled) return;

    const at = now();
    const database = await readDatabase();
    if (!database.projects.some(project => project.id === INBOX_PROJECT_ID && project.isInbox)) {
      throw new Error('This library uses an older Inbox format that sync does not support.');
    }
    const changes = localChanges(database, local.shadow, at);
    if (changes.length === 0 && trigger === 'local') return;
    if (changes.length === 0 && trigger === 'check' && local.generation) {
      // Nothing to send: one small request tells whether another computer changed anything.
      const peek = await api!.pull(account.token, { since: local.cursor, generation: local.generation });
      if (peek.changes.length === 0) {
        const checked = new Date(now()).toISOString();
        await store.update(state => ({ ...state, cursor: peek.rev, lastSyncedAt: checked, lastRun: state.lastRun?.outcome === 'synced' ? state.lastRun : { at: checked, outcome: 'synced' } }));
        return;
      }
    }

    const settings = await cloudApi!.getSettings(account.token);
    if (!settings.encryption) throw new Error('Choose how your cloud data is protected (in Cloud backup) to start syncing.');
    const key = settings.encryption === 'private' ? await dataKey(account, settings.keyBundle) : null;
    if (settings.encryption === 'private' && !key) throw new LockedError('Enter your cloud passphrase on this computer (in Cloud backup) to sync privately.');

    if (!local.generation) await backupBeforeFirstSync().catch(() => undefined);

    const startCursor = local.generation ? local.cursor : 0;
    const startGeneration = local.generation ?? null;
    let generation = startGeneration;
    let shadow: SyncShadow = local.shadow;
    /** Server versions to merge: those that won over a pushed change, then the pulled ones. */
    const wire: WireChange[] = [];
    let unreadable = 0;
    let clockAhead = 0;
    let limited = 0;

    for (let start = 0; start < changes.length; start += PUSH_BATCH) {
      const batch = changes.slice(start, start + PUSH_BATCH);
      const result = await api!.push(account.token, {
        encryption: settings.encryption,
        generation,
        changes: await Promise.all(batch.map(change => encode(change, key))),
      });
      generation = result.generation;
      result.results.forEach((outcome, index) => {
        const change = batch[index];
        if (!change || outcome.id !== change.id) return;
        if (outcome.status === 'applied') shadow = withAgreed(shadow, change);
        if (outcome.status === 'clock_ahead') clockAhead++;
        if (outcome.status === 'limit') limited++;
        if (outcome.status === 'stale' && outcome.current) wire.push(outcome.current);
      });
      // Remember what the server now has, so an interruption does not resend it.
      await store.update(state => ({ ...state, accountId: account.profile.id, generation: generation ?? undefined, shadow }));
    }

    let cursor = startGeneration !== null && startGeneration === generation ? startCursor : 0;
    for (let page = 0; page < MAX_PULL_PAGES; page++) {
      const result = await api!.pull(account.token, { since: cursor, generation });
      if (result.generation) generation = result.generation;
      wire.push(...result.changes);
      cursor = result.rev;
      if (!result.has_more) break;
    }

    const remote: SyncChange[] = [];
    for (const item of wire) {
      const change = await decode(item, key);
      if (change) remote.push(change);
      else unreadable++;
    }

    let applied = 0;
    if (remote.length > 0) {
      await updateDatabase((current) => {
        const merged = mergeRemoteChanges(current, remote, shadow, at);
        shadow = merged.shadow;
        applied = merged.applied;
        unreadable += merged.unreadable;
        return merged.database;
      });
    }

    const problems = [
      unreadable ? `${unreadable} ${unreadable === 1 ? 'change' : 'changes'} could not be read here. Update LinkShelf on every computer, or check your cloud passphrase.` : '',
      clockAhead ? 'This computer\'s clock is ahead, so some changes were not synced. Check the date and time settings.' : '',
      limited ? 'Your account has reached the sync limit, so some new items were not synced.' : '',
    ].filter(Boolean);
    const finished = new Date(now()).toISOString();
    await store.update(state => ({
      ...state,
      accountId: account.profile.id,
      generation: generation ?? undefined,
      cursor,
      shadow,
      lastSyncedAt: finished,
      lastRun: { at: finished, outcome: problems.length ? 'failed' : 'synced', ...(problems.length ? { message: problems.join(' ') } : {}) },
    }));
    if (applied > 0) await onLibraryChanged().catch(() => undefined);
  }

  /** Run one cycle at a time; a request during a run schedules one more run after it. */
  async function runExclusive(account: SignedIn, trigger: SyncTrigger): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await runWithRecovery(account, trigger);
          // Anything asked for during the run is covered by sending what changed since.
          trigger = 'local';
        } while (again);
      } finally {
        running = null;
      }
    })();
    return running;
  }

  async function runWithRecovery(account: SignedIn, trigger: SyncTrigger): Promise<void> {
    try {
      await cycle(account, trigger);
    } catch (error) {
      if (error instanceof SyncResyncRequiredError) {
        // Start over: combine everything with the server copy; nothing local is deleted for
        // lack of a server record.
        await store.update(state => ({ ...state, generation: undefined, cursor: 0, shadow: {} }));
        await cycle(account, 'full');
        return;
      }
      throw error;
    }
  }

  async function recordFailure(error: unknown): Promise<string> {
    if (error instanceof CloudUnauthorizedError) await onUnauthorized().catch(() => undefined);
    if (error instanceof SyncDisabledError) {
      await store.update(state => ({ ...INITIAL_SYNC_STATE, accountId: state.accountId, notice: 'Sync was turned off from another computer, or your cloud protection changed. Turn it on again to keep this computer up to date.' }));
      return error.message;
    }
    const message = error instanceof AccountApiError || error instanceof Error ? error.message : 'LinkShelf could not sync.';
    const outcome = error instanceof CloudPremiumRequiredError ? 'paused' as const : 'failed' as const;
    await store.update(state => ({
      ...state,
      lastRun: { at: new Date(now()).toISOString(), outcome, message: outcome === 'paused' ? 'Sync is paused because your plan no longer includes it. Your data on this computer is unchanged.' : message },
    })).catch(() => undefined);
    return message;
  }

  async function view(account: SignedIn): Promise<SyncView> {
    const [local, settings, server] = await Promise.all([
      stateFor(account),
      cloudApi!.getSettings(account.token),
      api!.status(account.token).catch(() => null),
    ]);
    let pending = 0;
    if (local.enabled) pending = localChanges(await readDatabase(), local.shadow, now()).length;
    return {
      status: 'ready',
      entitled: account.profile.entitlements[FEATURE] === true,
      enabled: local.enabled,
      encryption: settings.encryption,
      unlocked: settings.encryption !== 'private' || (await dataKey(account, settings.keyBundle)) !== null,
      running: running !== null,
      pending,
      ...(local.lastSyncedAt ? { lastSyncedAt: local.lastSyncedAt } : {}),
      ...(local.lastRun ? { lastRun: local.lastRun } : {}),
      ...(local.notice ? { notice: local.notice } : {}),
      serverRecords: server?.enabled ? server.recordCount : null,
    };
  }

  async function act(step: (account: SignedIn) => Promise<void>): Promise<SyncResult> {
    if (!api || !cloudApi) return { success: true, sync: { status: 'unavailable' } };
    const account = await signedIn();
    if (!account) return { success: true, sync: { status: 'signed_out' } };
    try {
      await step(account);
      return { success: true, sync: await view(account) };
    } catch (error) {
      const message = await recordFailure(error);
      if (error instanceof CloudUnauthorizedError) return { success: false, sync: { status: 'signed_out' }, error: { message } };
      const sync = await view(account).catch(() => undefined);
      return { success: false, ...(sync ? { sync } : {}), error: { message } };
    }
  }

  return {
    state: () => act(async () => undefined),

    /** Turn sync on for this computer and run the first sync. */
    enable: () => act(async (account) => {
      if (account.profile.entitlements[FEATURE] !== true) throw new CloudPremiumRequiredError('Sync is part of LinkShelf Premium.');
      await store.update(state => {
        // Turning it on starts fresh, so nothing left from an earlier server copy is trusted.
        const base = state.enabled && state.accountId === account.profile.id ? state : { ...INITIAL_SYNC_STATE, accountId: account.profile.id };
        const { notice: _notice, lastRun: _lastRun, ...rest } = base;
        return { ...rest, enabled: true };
      });
      await runExclusive(account, 'full');
    }),

    /** Stop syncing on this computer. The server copy and other computers are unaffected. */
    disable: () => act(async (account) => {
      await store.update(state => ({ ...INITIAL_SYNC_STATE, accountId: account.profile.id, ...(state.lastSyncedAt ? { lastSyncedAt: state.lastSyncedAt } : {}) }));
    }),

    /** Turn sync off everywhere and delete the server copy. Data on every computer stays. */
    deleteServerCopy: () => act(async (account) => {
      await api!.remove(account.token);
      await store.update(() => ({ ...INITIAL_SYNC_STATE, accountId: account.profile.id }));
    }),

    syncNow: () => act(async (account) => {
      if (account.profile.entitlements[FEATURE] !== true) throw new CloudPremiumRequiredError('Sync is part of LinkShelf Premium.');
      await runExclusive(account, 'full');
    }),

    /**
     * Alarms, startup, window focus and local edits. Never throws, and does nothing unless
     * sync is on and the plan includes it.
     */
    async runScheduled(trigger: SyncTrigger = 'full'): Promise<'synced' | 'skipped' | 'failed'> {
      try {
        if (!api || !cloudApi) return 'skipped';
        const account = await signedIn();
        if (!account || account.profile.entitlements[FEATURE] !== true) return 'skipped';
        const local = await stateFor(account);
        if (!local.enabled) return 'skipped';
        await runExclusive(account, trigger);
        return 'synced';
      } catch (error) {
        await recordFailure(error).catch(() => undefined);
        return 'failed';
      }
    },

    /** Whether local edits should schedule a sync soon. */
    async isEnabled(): Promise<boolean> {
      return (await store.get()).enabled;
    },

    /** Cloud protection was changed on this computer, which deleted the synced copy: say so at once. */
    async protectionChanged(): Promise<void> {
      await store.update(state => state.enabled
        ? { ...INITIAL_SYNC_STATE, accountId: state.accountId, notice: 'Sync was turned off because you changed your cloud protection. Turn it on again on each computer.' }
        : state);
    },

    /** Called when the extension is signed out. */
    forget: () => store.clear(),
  };
}

export type SyncService = ReturnType<typeof createSyncService>;
