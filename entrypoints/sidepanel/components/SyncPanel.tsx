import { useCallback, useEffect, useRef, useState } from 'react';
import { ACCOUNT_STORAGE_KEY } from '@/domain/account';
import { CLOUD_BACKUP_STORAGE_KEY } from '@/storage/cloud-backup-store';
import { SYNC_STORAGE_KEY } from '@/storage/sync-store';
import { sync, type SyncAction, type SyncView } from '@/messaging/contracts';
import { FeatureRow, relativeTime } from './FeatureRow';
import { OperationFeedback } from './ui/OperationFeedback';
import { buttonClass } from './ui/styles';

type Ready = Extract<SyncView, { status: 'ready' }>;

const when = (iso: string) => new Date(iso).toLocaleString();

/** Settings › Account › Sync (Premium): keep this library the same on every signed-in computer. */
export function SyncPanel({ cloudVersion = 0 }: { cloudVersion?: number }) {
  const [view, setView] = useState<SyncView | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const mounted = useRef(true);

  const run = useCallback(async (label: string | null, action: SyncAction, done?: () => void) => {
    if (label) { setPending(label); setMessage(null); setError(null); }
    try {
      const response = await sync(action);
      if (!mounted.current) return;
      if (response.sync) setView(response.sync);
      // When sync was turned off elsewhere, the card's notice already says so.
      const explained = response.sync?.status === 'ready' && !response.sync.enabled && response.sync.notice;
      if (!response.success) { if (label && !explained) setError(response.error.message); }
      else done?.();
    } catch (caught) {
      if (mounted.current && label) setError(caught instanceof Error ? caught.message : 'LinkShelf could not complete this sync action.');
    } finally {
      if (mounted.current && label) setPending(null);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void run(null, { action: 'state' });
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Sign-in, unlocking cloud backup, sync runs and library edits (pending count) refresh this card.
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area !== 'local') return;
      if ([ACCOUNT_STORAGE_KEY, CLOUD_BACKUP_STORAGE_KEY, SYNC_STORAGE_KEY, 'linkshelfDatabase'].some(key => Object.hasOwn(changes, key))) {
        clearTimeout(timer);
        timer = setTimeout(() => void run(null, { action: 'state' }), 800);
      }
    };
    browser.storage.onChanged?.addListener(changed);
    return () => { mounted.current = false; clearTimeout(timer); browser.storage.onChanged?.removeListener(changed); };
  }, [run]);

  // Choosing or unlocking cloud protection changes what this card can do.
  useEffect(() => { if (cloudVersion > 0) void run(null, { action: 'state' }); }, [cloudVersion, run]);

  if (!view || view.status !== 'ready') return null;
  const busy = pending !== null;

  const paused = view.enabled && !view.entitled;
  const problem = view.enabled && view.lastRun && view.lastRun.outcome !== 'synced' && view.lastRun.outcome !== 'paused' ? view.lastRun.message : undefined;
  const summary = !view.enabled
    ? view.notice ?? (view.entitled ? 'Off on this computer' : 'Keep your library the same on every computer')
    : paused ? 'Paused: your plan no longer includes sync'
    : view.running ? 'Syncing now…'
      : problem ? problem
        : !view.unlocked ? 'Enter your passphrase in Cloud protection'
          : view.lastSyncedAt ? `Synced ${relativeTime(view.lastSyncedAt)}${view.pending ? ` · ${view.pending} waiting` : ''}` : 'Not synced yet';
  const badge = !view.entitled && !view.enabled ? 'Premium' : paused ? 'Paused' : view.enabled ? 'On' : 'Off';
  const tone = !view.entitled && !view.enabled ? 'premium' as const : paused ? 'off' as const : problem || (view.notice && !view.enabled) ? 'attention' as const : view.enabled ? 'on' as const : 'off' as const;

  return <FeatureRow id="sync" title="Sync" summary={summary} badge={badge} tone={tone} attention={!!view.notice && !view.enabled}>
    <OperationFeedback pending={pending ?? undefined} message={message} error={error} />
    {view.notice && !view.enabled && <p className="mt-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" role="status">{view.notice}</p>}
    <Body view={view} busy={busy}
      onEnable={() => void run('Turning on sync…', { action: 'enable' }, () => setMessage('Sync is on. This computer is up to date.'))}
      onSyncNow={() => void run('Syncing…', { action: 'sync-now' }, () => setMessage('Up to date.'))}
      onDisable={() => void run('Turning off…', { action: 'disable' }, () => setMessage('Sync is off for this computer. Your data here stays as it is.'))} />
    {view.serverRecords !== null && <div className="mt-4 border-t border-slate-200 pt-3">
      <p className="text-xs text-slate-500">Your account keeps a synced copy of {view.serverRecords} {view.serverRecords === 1 ? 'item' : 'items'}.</p>
      {confirmDelete ? <div className="mt-2 space-y-2">
        <p className="text-sm text-slate-700">This turns sync off on every computer and deletes the synced copy from your account. The data on each computer stays as it is.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass('danger')} disabled={busy} onClick={() => { setConfirmDelete(false); void run('Deleting the synced copy…', { action: 'delete-server-copy' }, () => setMessage('Sync is off and the synced copy was deleted from your account.')); }}>Turn off and delete</button>
          <button type="button" className={buttonClass('ghost')} onClick={() => setConfirmDelete(false)}>Cancel</button>
        </div>
      </div> : <button type="button" className={buttonClass('ghost', 'mt-1')} disabled={busy} onClick={() => setConfirmDelete(true)}>Turn off sync everywhere and delete the synced copy</button>}
    </div>}
  </FeatureRow>;
}

function Body({ view, busy, onEnable, onSyncNow, onDisable }: { view: Ready; busy: boolean; onEnable: () => void; onSyncNow: () => void; onDisable: () => void }) {
  if (!view.enabled) {
    if (!view.entitled) {
      return <p className="mt-2 text-sm text-slate-600">Part of LinkShelf Premium: keep your projects, saved links, notes and settings the same on every computer you use. Everything keeps working on this computer without it.</p>;
    }
    return <div className="mt-2 space-y-3">
      <p className="text-sm text-slate-600">Keep your projects, saved links (with notes, tags and reminders), removed links and settings the same on every computer signed in to this account.</p>
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">
        <li>The first sync combines this library with your synced copy; nothing on this computer is replaced. If automatic backups are on, a local backup is made first.</li>
        <li>When the same item is changed on two computers, the most recent change is kept.</li>
        <li>{view.encryption === 'private'
          ? 'Your cloud protection is Private: everything is encrypted on this computer before it is sent.'
          : view.encryption === 'standard'
            ? 'Your cloud protection is Standard: synced data is encrypted on LinkShelf\'s servers.'
            : 'Sync uses your cloud protection choice.'}</li>
      </ul>
      {!view.encryption
        ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">First choose how your cloud data is protected in Cloud protection above.</p>
        : !view.unlocked
          ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">Enter your passphrase in Cloud protection above to sync on this computer.</p>
          : <button type="button" className={buttonClass('primary')} disabled={busy} onClick={onEnable}>Turn on sync</button>}
    </div>;
  }

  const lastRun = view.lastRun;
  return <div className="mt-2 space-y-3">
    <dl className="grid gap-2 text-sm sm:grid-cols-2">
      <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-600">Last synced</dt><dd className="text-slate-900">{view.running ? 'Syncing now…' : view.lastSyncedAt ? when(view.lastSyncedAt) : 'Not yet'}</dd></div>
      <div><dt className="text-xs font-bold uppercase tracking-wide text-slate-600">Waiting to sync</dt><dd className="text-slate-900">{view.pending === 0 ? 'Nothing' : `${view.pending} ${view.pending === 1 ? 'change' : 'changes'}`}</dd></div>
    </dl>
    {lastRun && lastRun.outcome !== 'synced' && lastRun.message && <p className={`rounded-lg p-3 text-sm ${lastRun.outcome === 'paused' ? 'bg-slate-50 text-slate-700' : 'bg-amber-50 text-amber-900'}`} role="status">
      {lastRun.message} <span className="text-xs">({when(lastRun.at)})</span>
    </p>}
    {!view.unlocked && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">Enter your passphrase in Cloud protection above to keep syncing on this computer.</p>}
    <p className="text-xs text-slate-500">Changes are sent a few seconds after you make them. This computer checks for changes from your other computers every minute and whenever you switch to a Chrome window.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={buttonClass('primary')} disabled={busy || !view.entitled || !view.unlocked} onClick={onSyncNow}>Sync now</button>
      <button type="button" className={buttonClass('ghost')} disabled={busy} onClick={onDisable}>Turn off on this computer</button>
    </div>
  </div>;
}
