import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ACCOUNT_STORAGE_KEY } from '@/domain/account';
import { MIN_PASSPHRASE_LENGTH } from '@/domain/cloud-crypto';
import type { LinkShelfBackup } from '@/domain/schemas';
import { cloudBackup, type CloudBackupAction, type CloudBackupResponse, type CloudView } from '@/messaging/contracts';
import { OperationFeedback } from './ui/OperationFeedback';
import { buttonClass } from './ui/styles';

type Ready = Extract<CloudView, { status: 'ready' }>;
type Encryption = 'private' | 'standard';

const PROTECTION: Record<Encryption, { title: string; points: string[] }> = {
  private: {
    title: 'Private (end-to-end)',
    points: [
      'Only you can read your backups: they are encrypted on this computer with your passphrase before upload.',
      'If you lose both your passphrase and your recovery key, your cloud backups cannot be recovered. Your data on this computer is not affected.',
      'Future AI features will work only on this device, or on what you choose to send.',
    ],
  },
  standard: {
    title: 'Standard',
    points: [
      'Encrypted on LinkShelf\'s servers, so your backups can always be recovered.',
      'Works with future AI features across your whole library.',
    ],
  },
};

const formatSize = (bytes: number) => bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

/** Settings › Account › Cloud backup (Premium). Restoring hands the backup to the normal import preview. */
export function CloudBackupPanel({ onRestore }: { onRestore: (backup: LinkShelfBackup, name: string) => void }) {
  const [cloud, setCloud] = useState<CloudView | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const mounted = useRef(true);

  const run = useCallback(async (label: string | null, action: CloudBackupAction, done?: (response: CloudBackupResponse) => void) => {
    if (label) { setPending(label); setMessage(null); setError(null); }
    try {
      const response = await cloudBackup(action);
      if (!mounted.current) return response;
      if (response.cloud) setCloud(response.cloud);
      if (!response.success) setError(response.error.message);
      else done?.(response);
      return response;
    } catch (caught) {
      if (mounted.current) setError(caught instanceof Error ? caught.message : 'LinkShelf could not complete this cloud backup action.');
      return null;
    } finally {
      if (mounted.current && label) setPending(null);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void run(null, { action: 'state' });
    // Sign-in, sign-out and plan changes elsewhere update this card.
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && Object.hasOwn(changes, ACCOUNT_STORAGE_KEY)) void run(null, { action: 'state' });
    };
    browser.storage.onChanged?.addListener(changed);
    return () => { mounted.current = false; browser.storage.onChanged?.removeListener(changed); };
  }, [run]);

  if (!cloud || cloud.status !== 'ready') return null;

  const card = (body: React.ReactNode) => <section aria-labelledby="cloud-backup-title" className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 id="cloud-backup-title" className="font-semibold text-slate-900">Cloud backup</h4>
      {cloud.encryption && <span className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${cloud.encryption === 'private' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-700'}`}>
        {PROTECTION[cloud.encryption].title}
      </span>}
    </div>
    <OperationFeedback pending={pending ?? undefined} message={message} error={error} />
    {body}
  </section>;

  if (recoveryKey) {
    return card(<RecoveryKeyNotice recoveryKey={recoveryKey} onDone={() => { setRecoveryKey(null); setMessage('Cloud backup is on. Choose Back up now to make your first backup.'); }} />);
  }

  if (!cloud.encryption) {
    if (!cloud.entitled) {
      return card(<p className="mt-2 text-sm text-slate-600">Part of LinkShelf Premium: keep copies of your library in your account and restore them on any computer. Your local backups and export stay free.</p>);
    }
    return card(<>
      <p className="mt-2 text-sm text-slate-600">Keep copies of your library in your account and restore them on any computer. First, choose how your backups are protected. You can change this later.</p>
      <ProtectionChooser busy={pending !== null} submitLabel="Turn on cloud backup"
        onSubmit={(encryption, passphrase) => void run('Turning on cloud backup…', { action: 'setup', encryption, ...(passphrase ? { passphrase } : {}) }, response => {
          if (response.success && response.recoveryKey) setRecoveryKey(response.recoveryKey);
          else setMessage('Cloud backup is on. Choose Back up now to make your first backup.');
        })} />
    </>);
  }

  if (!cloud.unlocked) {
    return card(<UnlockForm busy={pending !== null}
      onUnlock={passphrase => void run('Unlocking…', { action: 'unlock', passphrase }, () => setMessage('Unlocked on this computer.'))}
      onRecover={(key, newPassphrase) => void run('Recovering…', { action: 'recover', recoveryKey: key, newPassphrase }, () => setMessage('Recovered. Your new passphrase now protects your cloud backups.'))} />);
  }

  return card(<ReadyView cloud={cloud} busy={pending !== null} changing={changing} setChanging={setChanging}
    onBackup={() => void run('Backing up…', { action: 'backup' }, () => setMessage('Backed up to your account.'))}
    onAutomatic={enabled => void run(null, { action: 'automatic', enabled })}
    onRestore={id => void run('Preparing restore…', { action: 'restore', id }, response => {
      if (response.success && response.backup) onRestore(response.backup, response.name ?? 'Cloud backup');
    })}
    onDelete={id => void run('Deleting…', { action: 'delete', id }, () => setMessage('Cloud backup deleted.'))}
    onChangeProtection={(encryption, passphrase) => void run('Changing protection…', { action: 'setup', encryption, replaceExisting: true, ...(passphrase ? { passphrase } : {}) }, response => {
      setChanging(false);
      if (response.success && response.recoveryKey) setRecoveryKey(response.recoveryKey);
      else setMessage('Protection changed.');
    })}
    onChangePassphrase={newPassphrase => void run('Changing passphrase…', { action: 'change-passphrase', newPassphrase }, () => setMessage('Passphrase changed. Your recovery key still works.'))} />);
}

function ProtectionChooser({ busy, submitLabel, warning, onSubmit, onCancel }: {
  busy: boolean; submitLabel: string; warning?: string;
  onSubmit: (encryption: Encryption, passphrase?: string) => void; onCancel?: () => void;
}) {
  const [encryption, setEncryption] = useState<Encryption>('private');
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
      <legend className="sr-only">How cloud backups are protected</legend>
      {(['private', 'standard'] as const).map(option => <label key={option}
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
    <p className="text-sm text-slate-700"><strong>Save your recovery key.</strong> It is the only way back into your cloud backups if you forget your passphrase. LinkShelf cannot show it again or recover it for you.</p>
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
    <p className="text-sm text-slate-600">Your cloud backups are end-to-end encrypted. {useRecovery ? 'Enter your recovery key and choose a new passphrase.' : 'Enter your passphrase to use them on this computer.'}</p>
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

function ReadyView({ cloud, busy, changing, setChanging, onBackup, onAutomatic, onRestore, onDelete, onChangeProtection, onChangePassphrase }: {
  cloud: Ready; busy: boolean; changing: boolean; setChanging: (value: boolean) => void;
  onBackup: () => void; onAutomatic: (enabled: boolean) => void; onRestore: (id: string) => void; onDelete: (id: string) => void;
  onChangeProtection: (encryption: Encryption, passphrase?: string) => void; onChangePassphrase: (passphrase: string) => void;
}) {
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [newPassphrase, setNewPassphrase] = useState('');
  const [showPassphrase, setShowPassphrase] = useState(false);

  return <div className="mt-2 space-y-4">
    {cloud.entitled ? <div className="flex flex-wrap items-center gap-3">
      <button type="button" className={buttonClass('primary')} disabled={busy} onClick={onBackup}>Back up now</button>
      <label className="flex items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" checked={cloud.autoEnabled} disabled={busy} onChange={event => onAutomatic(event.target.checked)} />
        Back up automatically every day
      </label>
    </div> : <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">New cloud backups need LinkShelf Premium. You can still restore or delete the backups below.</p>}

    {cloud.lastRun && <p className="text-xs text-slate-500">
      Last backup attempt: {new Date(cloud.lastRun.at).toLocaleString()} — {cloud.lastRun.outcome === 'saved' ? 'saved' : `not saved${cloud.lastRun.message ? ` (${cloud.lastRun.message})` : ''}`}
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
            <button type="button" className={buttonClass('danger')} disabled={busy} onClick={() => { setConfirmDelete(null); onDelete(backup.id); }}>Delete permanently</button>
            <button type="button" className={buttonClass('ghost')} onClick={() => setConfirmDelete(null)}>Cancel</button>
          </> : <>
            <button type="button" className={buttonClass('secondary')} disabled={busy} onClick={() => onRestore(backup.id)}>Restore</button>
            <button type="button" className={buttonClass('ghost')} disabled={busy} onClick={() => setConfirmDelete(backup.id)}>Delete</button>
          </>}
        </div>
      </li>)}
    </ul>}
    <p className="text-xs text-slate-500">Your account keeps the newest {cloud.limits.keep} backups. Restoring shows a preview first; nothing changes until you confirm.</p>

    {cloud.entitled && (changing
      ? <ProtectionChooser busy={busy} submitLabel="Change protection" onCancel={() => setChanging(false)}
        warning={`${cloud.backups.length ? `Changing protection deletes your ${cloud.backups.length} existing cloud ${cloud.backups.length === 1 ? 'backup' : 'backups'}. Back up again afterwards. ` : ''}If you use sync, it turns off on every computer and its synced copy is deleted; turn it on again afterwards.`}
        onSubmit={onChangeProtection} />
      : <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
        <button type="button" className={buttonClass('quiet')} onClick={() => setChanging(true)}>Change protection</button>
        {cloud.encryption === 'private' && <button type="button" className={buttonClass('quiet')} onClick={() => setShowPassphrase(!showPassphrase)}>Change passphrase</button>}
      </div>)}

    {showPassphrase && !changing && <form className="flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); onChangePassphrase(newPassphrase); setNewPassphrase(''); setShowPassphrase(false); }}>
      <label className="block text-sm font-semibold text-slate-700">New passphrase
        <input type="password" autoComplete="new-password" minLength={MIN_PASSPHRASE_LENGTH} required className="mt-1 w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm" value={newPassphrase} onChange={event => setNewPassphrase(event.target.value)} />
      </label>
      <button type="submit" className={buttonClass('secondary')} disabled={busy}>Save passphrase</button>
    </form>}
  </div>;
}
