import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ACCOUNT_STORAGE_KEY } from '@/domain/account';
import { MIN_PASSPHRASE_LENGTH } from '@/domain/cloud-crypto';
import type { LinkShelfBackup } from '@/domain/schemas';
import { cloudBackup, type CloudBackupAction, type CloudBackupResponse, type CloudView } from '@/messaging/contracts';
import { FeatureRow, relativeTime } from './FeatureRow';
import { OperationFeedback } from './ui/OperationFeedback';
import { buttonClass } from './ui/styles';

type Encryption = 'private' | 'standard';

const PROTECTION: Record<Encryption, { title: string; summary: string; points: string[] }> = {
  private: {
    title: 'Private (end-to-end)',
    summary: 'Private: only you can read your cloud data',
    points: [
      'Only you can read your synced data and backups: they are encrypted on this computer with your passphrase before upload.',
      'If you lose both your passphrase and your recovery key, your cloud data cannot be recovered. Your data on this computer is not affected.',
      'Future AI features will work only on this device, or on what you choose to send.',
    ],
  },
  standard: {
    title: 'Standard',
    summary: 'Standard: encrypted on LinkShelf\'s servers',
    points: [
      'Encrypted on LinkShelf\'s servers, so your cloud data can always be recovered.',
      'Works with future AI features across your whole library.',
    ],
  },
};

const formatSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/**
 * Cloud protection and cloud backup share one state. `version` changes after every update,
 * so other cards (Sync) can refresh when protection is chosen or unlocked.
 */
export function useCloud() {
  const [cloud, setCloud] = useState<CloudView | null>(null);
  const [version, setVersion] = useState(0);
  const mounted = useRef(true);

  const act = useCallback(async (action: CloudBackupAction): Promise<CloudBackupResponse> => {
    const response = await cloudBackup(action);
    if (mounted.current && response.cloud) { setCloud(response.cloud); setVersion(value => value + 1); }
    return response;
  }, []);

  useEffect(() => {
    mounted.current = true;
    void act({ action: 'state' }).catch(() => undefined);
    // Sign-in, sign-out and plan changes elsewhere update these cards.
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && Object.hasOwn(changes, ACCOUNT_STORAGE_KEY)) void act({ action: 'state' }).catch(() => undefined);
    };
    browser.storage.onChanged?.addListener(changed);
    return () => { mounted.current = false; browser.storage.onChanged?.removeListener(changed); };
  }, [act]);

  return { cloud, act, version };
}

export type CloudState = ReturnType<typeof useCloud>;

/** Progress, success and error messages for one card's own actions. */
function useRunner(act: CloudState['act']) {
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const run = useCallback(async (label: string | null, action: CloudBackupAction, done?: (response: CloudBackupResponse) => void) => {
    if (label) { setPending(label); setMessage(null); setError(null); }
    try {
      const response = await act(action);
      if (!mounted.current) return;
      if (!response.success) setError(response.error.message);
      else done?.(response);
    } catch (caught) {
      if (mounted.current) setError(caught instanceof Error ? caught.message : 'LinkShelf could not complete this cloud action.');
    } finally {
      if (mounted.current && label) setPending(null);
    }
  }, [act]);

  return { pending, message, error, setMessage, run, busy: pending !== null };
}

/**
 * Settings › Account › Cloud protection: Private or Standard, chosen once for sync and cloud backup.
 * Private also needs the passphrase on each computer.
 */
export function CloudProtectionPanel({ state }: { state: CloudState }) {
  const { cloud } = state;
  const { pending, message, error, setMessage, run, busy } = useRunner(state.act);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [newPassphrase, setNewPassphrase] = useState('');

  if (!cloud || cloud.status !== 'ready') return null;
  // Free accounts that never used cloud features have nothing to protect yet.
  if (!cloud.encryption && !cloud.entitled && !recoveryKey) return null;

  const encryption = cloud.encryption;
  const locked = !!encryption && !cloud.unlocked;
  const attention = !encryption || locked || !!recoveryKey;
  const summary = recoveryKey ? 'Save your recovery key'
    : !encryption ? 'Choose how your cloud data is protected'
      : locked ? 'Locked on this computer: enter your passphrase'
        : PROTECTION[encryption].summary;
  const badge = !encryption ? 'Not set' : locked ? 'Locked' : encryption === 'private' ? 'Private' : 'Standard';
  const saved = () => setMessage('Protection saved. You can now use sync and cloud backup.');

  let body;
  if (recoveryKey) {
    body = <RecoveryKeyNotice recoveryKey={recoveryKey} onDone={() => { setRecoveryKey(null); saved(); }} />;
  } else if (!encryption) {
    body = <>
      <p className="mt-2 text-sm text-slate-600">Sync and cloud backup both use this choice. You can change it later.</p>
      <ProtectionChooser busy={busy} submitLabel="Save protection"
        onSubmit={(choice, passphrase) => void run('Saving protection…', { action: 'setup', encryption: choice, ...(passphrase ? { passphrase } : {}) }, response => {
          if (response.success && response.recoveryKey) setRecoveryKey(response.recoveryKey);
          else saved();
        })} />
    </>;
  } else if (locked) {
    body = <UnlockForm busy={busy}
      onUnlock={passphrase => void run('Unlocking…', { action: 'unlock', passphrase }, () => setMessage('Unlocked on this computer.'))}
      onRecover={(key, next) => void run('Recovering…', { action: 'recover', recoveryKey: key, newPassphrase: next }, () => setMessage('Recovered. Your new passphrase now protects your cloud data.'))} />;
  } else {
    body = <div className="mt-2 space-y-3">
      <ul className="list-disc space-y-1 pl-5 text-sm text-slate-600">{PROTECTION[encryption].points.map(point => <li key={point}>{point}</li>)}</ul>
      {cloud.entitled && (changing
        ? <ProtectionChooser busy={busy} current={encryption} submitLabel={encryption === 'private' ? 'Switch to Standard' : 'Switch to Private'} onCancel={() => setChanging(false)}
          warning={`${cloud.backups.length ? `Changing protection deletes your ${cloud.backups.length} existing cloud ${cloud.backups.length === 1 ? 'backup' : 'backups'}. Back up again afterwards. ` : ''}If you use sync, it turns off on every computer and its synced copy is deleted; turn it on again afterwards.`}
          onSubmit={(choice, passphrase) => void run('Changing protection…', { action: 'setup', encryption: choice, replaceExisting: true, ...(passphrase ? { passphrase } : {}) }, response => {
            setChanging(false);
            if (response.success && response.recoveryKey) setRecoveryKey(response.recoveryKey);
            else setMessage('Protection changed.');
          })} />
        : <div className="flex flex-wrap gap-2">
          <button type="button" className={buttonClass('secondary')} onClick={() => setChanging(true)}>{encryption === 'private' ? 'Switch to Standard…' : 'Switch to Private…'}</button>
          {encryption === 'private' && <button type="button" className={buttonClass('ghost')} onClick={() => setShowPassphrase(!showPassphrase)}>Change passphrase</button>}
        </div>)}
      {showPassphrase && !changing && <form className="flex flex-wrap items-end gap-2" onSubmit={event => {
        event.preventDefault();
        void run('Changing passphrase…', { action: 'change-passphrase', newPassphrase }, () => setMessage('Passphrase changed. Your recovery key still works.'));
        setNewPassphrase(''); setShowPassphrase(false);
      }}>
        <label className="block text-sm font-semibold text-slate-700">New passphrase
          <input type="password" autoComplete="new-password" minLength={MIN_PASSPHRASE_LENGTH} required className="mt-1 w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm" value={newPassphrase} onChange={event => setNewPassphrase(event.target.value)} />
        </label>
        <button type="submit" className={buttonClass('secondary')} disabled={busy}>Save passphrase</button>
      </form>}
    </div>;
  }

  return <FeatureRow id="cloud-protection" title="Cloud protection" summary={summary} badge={badge} tone={attention ? 'attention' : 'on'} attention={attention}>
    <OperationFeedback pending={pending ?? undefined} message={message} error={error} />
    {body}
  </FeatureRow>;
}

/** Settings › Account › Cloud backup (Premium). Restoring hands the backup to the normal import preview. */
export function CloudBackupPanel({ state, onRestore }: { state: CloudState; onRestore: (backup: LinkShelfBackup, name: string) => void }) {
  const { cloud } = state;
  const { pending, message, error, setMessage, run, busy } = useRunner(state.act);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  if (!cloud || cloud.status !== 'ready') return null;

  const latest = cloud.backups[0];
  const lastRun = cloud.lastRun;
  const failed = lastRun !== undefined && lastRun.outcome !== 'saved';
  const usable = !!cloud.encryption && cloud.unlocked;
  const summary = !cloud.entitled && cloud.backups.length === 0 ? 'Keep copies of your library in your account'
    : !cloud.encryption ? 'Choose cloud protection first'
      : !cloud.unlocked ? 'Enter your passphrase in Cloud protection'
        : failed ? `Last backup was not saved${lastRun.message ? `: ${lastRun.message}` : ''}`
          : latest ? `${cloud.backups.length} ${cloud.backups.length === 1 ? 'backup' : 'backups'} · last ${relativeTime(latest.createdAt)}`
            : 'No backups yet';
  const badge = !cloud.entitled ? 'Premium' : cloud.autoEnabled ? 'Daily' : cloud.encryption ? 'Manual' : 'Off';
  const tone = !cloud.entitled ? 'premium' as const : failed ? 'attention' as const : usable && (cloud.autoEnabled || latest) ? 'on' as const : 'off' as const;

  let body;
  if (!cloud.entitled && cloud.backups.length === 0) {
    body = <p className="mt-2 text-sm text-slate-600">Part of LinkShelf Premium: keep copies of your library in your account and restore them on any computer. Your local backups and export stay free.</p>;
  } else if (!cloud.encryption) {
    body = <p className="mt-2 text-sm text-slate-600">Keep copies of your library in your account and restore them on any computer. First choose how your cloud data is protected in Cloud protection above.</p>;
  } else if (!cloud.unlocked) {
    body = <p className="mt-2 text-sm text-slate-600">Enter your passphrase in Cloud protection above to back up or restore on this computer.</p>;
  } else {
    body = <div className="mt-3 space-y-4">
      {cloud.entitled ? <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={buttonClass('primary')} disabled={busy} onClick={() => void run('Backing up…', { action: 'backup' }, () => setMessage('Backed up to your account.'))}>Back up now</button>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={cloud.autoEnabled} disabled={busy} onChange={event => void run(null, { action: 'automatic', enabled: event.target.checked })} />
          Back up automatically every day
        </label>
      </div> : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">New cloud backups need LinkShelf Premium. You can still restore or delete the backups below.</p>}

      {failed && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
        The backup on {new Date(lastRun.at).toLocaleString()} was not saved{lastRun.message ? `: ${lastRun.message}` : '.'}
      </p>}

      {cloud.backups.length === 0 ? <p className="text-sm text-slate-600">No cloud backups yet.</p> : <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200" aria-label="Cloud backups">
        {cloud.backups.map(backup => <li key={backup.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="min-w-0 text-sm">
            <p className="font-semibold text-slate-900">{new Date(backup.createdAt).toLocaleString()}</p>
            <p className="text-xs text-slate-500">
              {formatSize(backup.sizeBytes)} · {backup.linkCount === null ? 'End-to-end encrypted' : `${backup.linkCount} links in ${backup.projectCount ?? 0} projects`}{backup.deviceName ? ` · ${backup.deviceName}` : ''}
            </p>
          </div>
          <div className="flex gap-2">
            {confirmDelete === backup.id ? <>
              <button type="button" className={buttonClass('danger')} disabled={busy} onClick={() => { setConfirmDelete(null); void run('Deleting…', { action: 'delete', id: backup.id }, () => setMessage('Cloud backup deleted.')); }}>Delete permanently</button>
              <button type="button" className={buttonClass('ghost')} onClick={() => setConfirmDelete(null)}>Cancel</button>
            </> : <>
              <button type="button" className={buttonClass('secondary')} disabled={busy} onClick={() => void run('Preparing restore…', { action: 'restore', id: backup.id }, response => {
                if (response.success && response.backup) onRestore(response.backup, response.name ?? 'Cloud backup');
              })}>Restore</button>
              <button type="button" className={buttonClass('ghost')} disabled={busy} onClick={() => setConfirmDelete(backup.id)}>Delete</button>
            </>}
          </div>
        </li>)}
      </ul>}
      <p className="text-xs text-slate-500">Your account keeps the newest {cloud.limits.keep} backups. Restoring shows a preview first; nothing changes until you confirm.</p>
    </div>;
  }

  return <FeatureRow id="cloud-backup" title="Cloud backup" summary={summary} badge={badge} tone={tone}>
    <OperationFeedback pending={pending ?? undefined} message={message} error={error} />
    {body}
  </FeatureRow>;
}

function ProtectionChooser({ busy, current, submitLabel, warning, onSubmit, onCancel }: {
  busy: boolean;
  /** The protection in use, when changing it: only the other one is offered. */
  current?: Encryption;
  submitLabel: string; warning?: string;
  onSubmit: (encryption: Encryption, passphrase?: string) => void; onCancel?: () => void;
}) {
  const [encryption, setEncryption] = useState<Encryption>(current === 'private' ? 'standard' : 'private');
  const [passphrase, setPassphrase] = useState('');
  const [confirm, setConfirm] = useState('');
  const [problem, setProblem] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (encryption === 'private') {
      if (passphrase.length < MIN_PASSPHRASE_LENGTH) return setProblem(`Use a passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
      if (passphrase !== confirm) return setProblem('The passphrases do not match.');
    }
    setProblem('');
    onSubmit(encryption, encryption === 'private' ? passphrase : undefined);
  }

  return <form className="mt-3 space-y-3" onSubmit={submit}>
    <fieldset className="grid gap-3 md:grid-cols-2">
      <legend className="sr-only">How your cloud data is protected</legend>
      {(['private', 'standard'] as const).filter(option => option !== current).map(option => <label key={option}
        className={`cursor-pointer rounded-lg border p-3 ${encryption === option ? 'border-blue-600 bg-blue-50' : 'border-slate-200'}`}>
        <span className="flex items-center gap-2 font-semibold text-slate-900">
          <input type="radio" name="cloud-protection" value={option} checked={encryption === option} onChange={() => setEncryption(option)} />
          {PROTECTION[option].title}
        </span>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-600">{PROTECTION[option].points.map(point => <li key={point}>{point}</li>)}</ul>
      </label>)}
    </fieldset>
    {encryption === 'private' && <div className="grid gap-3 md:grid-cols-2">
      <label className="block text-sm font-semibold text-slate-700">Passphrase
        <input type="password" autoComplete="new-password" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={passphrase} onChange={event => setPassphrase(event.target.value)} />
      </label>
      <label className="block text-sm font-semibold text-slate-700">Confirm passphrase
        <input type="password" autoComplete="new-password" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" value={confirm} onChange={event => setConfirm(event.target.value)} />
      </label>
      <p className="text-xs text-slate-500 md:col-span-2">At least {MIN_PASSPHRASE_LENGTH} characters. A few unrelated words are easy to remember and hard to guess.</p>
    </div>}
    {warning && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{warning}</p>}
    {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={buttonClass('primary')} disabled={busy}>{submitLabel}</button>
      {onCancel && <button type="button" className={buttonClass('ghost')} disabled={busy} onClick={onCancel}>Cancel</button>}
    </div>
  </form>;
}

function RecoveryKeyNotice({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  return <div className="mt-3 space-y-3">
    <p className="text-sm text-slate-700"><strong>Save your recovery key.</strong> It is the only way back into your cloud data if you forget your passphrase. LinkShelf cannot show it again or recover it for you.</p>
    <p className="rounded-lg bg-slate-50 p-3 text-center font-mono text-sm font-bold break-all text-slate-900" data-testid="recovery-key">{recoveryKey}</p>
    <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={buttonClass('secondary')} onClick={() => void navigator.clipboard.writeText(recoveryKey).then(() => setCopied(true))}>{copied ? 'Copied' : 'Copy recovery key'}</button>
      <label className="flex items-center gap-2 text-sm text-slate-700"><input type="checkbox" checked={saved} onChange={event => setSaved(event.target.checked)} />I saved my recovery key somewhere safe</label>
    </div>
    <button type="button" className={buttonClass('primary')} disabled={!saved} onClick={onDone}>Continue</button>
  </div>;
}

function UnlockForm({ busy, onUnlock, onRecover }: { busy: boolean; onUnlock: (passphrase: string) => void; onRecover: (key: string, newPassphrase: string) => void }) {
  const [useRecovery, setUseRecovery] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [key, setKey] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [problem, setProblem] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!useRecovery) return onUnlock(passphrase);
    if (next.length < MIN_PASSPHRASE_LENGTH) return setProblem(`Use a new passphrase of at least ${MIN_PASSPHRASE_LENGTH} characters.`);
    if (next !== confirm) return setProblem('The new passphrases do not match.');
    setProblem('');
    onRecover(key, next);
  }

  const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm';
  return <form className="mt-2 space-y-3" onSubmit={submit}>
    <p className="text-sm text-slate-600">Your cloud data is end-to-end encrypted. {useRecovery ? 'Enter your recovery key and choose a new passphrase.' : 'Enter your passphrase to use sync and cloud backup on this computer.'}</p>
    {useRecovery ? <div className="grid gap-3 md:grid-cols-3">
      <label className="block text-sm font-semibold text-slate-700 md:col-span-3">Recovery key
        <input autoComplete="off" spellCheck={false} className={`${input} font-mono`} value={key} onChange={event => setKey(event.target.value)} placeholder="XXXX-XXXX-…" />
      </label>
      <label className="block text-sm font-semibold text-slate-700">New passphrase<input type="password" autoComplete="new-password" className={input} value={next} onChange={event => setNext(event.target.value)} /></label>
      <label className="block text-sm font-semibold text-slate-700">Confirm new passphrase<input type="password" autoComplete="new-password" className={input} value={confirm} onChange={event => setConfirm(event.target.value)} /></label>
    </div> : <label className="block max-w-sm text-sm font-semibold text-slate-700">Passphrase
      <input type="password" autoComplete="current-password" className={input} value={passphrase} onChange={event => setPassphrase(event.target.value)} />
    </label>}
    {problem && <p role="alert" className="text-sm text-red-700">{problem}</p>}
    <div className="flex flex-wrap gap-2">
      <button type="submit" className={buttonClass('primary')} disabled={busy}>{useRecovery ? 'Recover' : 'Unlock'}</button>
      <button type="button" className={buttonClass('ghost')} onClick={() => { setUseRecovery(!useRecovery); setProblem(''); }}>
        {useRecovery ? 'Use my passphrase instead' : 'Forgot passphrase? Use recovery key'}
      </button>
    </div>
  </form>;
}
