import { useCallback, useEffect, useRef, useState } from 'react';
import { ACCOUNT_STORAGE_KEY } from '@/domain/account';
import { SHARE_EXPIRY_OPTIONS } from '@/domain/shared-collections';
import { sharedCollections, type SharedCollectionsAction, type SharedCollectionsResponse, type ShareView } from '@/messaging/contracts';
import { Dropdown } from './ui/Dropdown';
import { FeatureRow } from './FeatureRow';
import { OperationFeedback } from './ui/OperationFeedback';
import { buttonClass } from './ui/styles';

type Ready = Extract<ShareView, { status: 'ready' }>;
type Expiry = typeof SHARE_EXPIRY_OPTIONS[number]['value'];

/** Settings › Account › Shared collections (Premium): publish a project as a read-only link. */
export function SharedCollectionsPanel() {
  const [view, setView] = useState<ShareView | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const run = useCallback(async (label: string | null, action: SharedCollectionsAction, done?: (response: SharedCollectionsResponse) => void) => {
    if (label) { setPending(label); setMessage(null); setError(null); }
    try {
      const response = await sharedCollections(action);
      if (!mounted.current) return;
      if (response.shares) setView(response.shares);
      if (!response.success) setError(response.error.message);
      else done?.(response);
    } catch (caught) {
      if (mounted.current) setError(caught instanceof Error ? caught.message : 'LinkShelf could not complete this sharing action.');
    } finally {
      if (mounted.current && label) setPending(null);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void run(null, { action: 'state' });
    // Sign-in changes and library changes (new links, renamed projects) refresh this card.
    const changed = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && (Object.hasOwn(changes, ACCOUNT_STORAGE_KEY) || Object.hasOwn(changes, 'linkshelfDatabase'))) void run(null, { action: 'state' });
    };
    browser.storage.onChanged?.addListener(changed);
    return () => { mounted.current = false; browser.storage.onChanged?.removeListener(changed); };
  }, [run]);

  if (!view || view.status !== 'ready') return null;

  const live = view.shares.filter(share => !share.expired);
  const views = view.shares.reduce((total, share) => total + share.views, 0);
  const summary = view.shares.length === 0
    ? (view.entitled ? 'Nothing shared yet' : 'Share a project as a read-only link')
    : `${live.length} ${live.length === 1 ? 'link' : 'links'} shared · ${views} ${views === 1 ? 'view' : 'views'}`;

  return <FeatureRow id="shared-collections" title="Shared collections" summary={summary}
    badge={!view.entitled ? 'Premium' : live.length ? `${live.length} shared` : undefined} tone={!view.entitled ? 'premium' : 'on'}>
    <OperationFeedback pending={pending ?? undefined} message={message} error={error} />
    {view.entitled
      ? <ShareForm view={view} busy={pending !== null} onShare={(projectId, includeNotes, expiry) => void run('Sharing…', {
        action: 'share', projectId, includeNotes, expiresInDays: expiry === '' ? null : Number(expiry) as 1 | 7 | 30 | 90,
      }, response => {
        if (response.success && response.shared) {
          void navigator.clipboard?.writeText(response.shared.url).catch(() => undefined);
          setMessage(`Shared. The link is copied: ${response.shared.url}`);
        }
      })} />
      : <p className="mt-2 text-sm text-slate-600">Part of LinkShelf Premium: share a project as a read-only link anyone can open.{view.shares.length ? ' You can still stop sharing the collections below.' : ''}</p>}
    {view.shares.length > 0 && <SharesList view={view} busy={pending !== null}
      onUpdate={share => void run('Updating…', { action: 'share', projectId: share.projectId, includeNotes: share.includeNotes }, () => setMessage('Shared copy updated. The link stays the same.'))}
      onStop={id => void run('Stopping…', { action: 'stop', id }, () => setMessage('Stopped sharing. The link no longer works.'))} />}
  </FeatureRow>;
}

function ShareForm({ view, busy, onShare }: { view: Ready; busy: boolean; onShare: (projectId: string, includeNotes: boolean, expiry: Expiry) => void }) {
  const shareable = view.projects.filter(project => project.linkCount > 0);
  const [projectId, setProjectId] = useState(shareable[0]?.id ?? '');
  const [includeNotes, setIncludeNotes] = useState(false);
  const [expiry, setExpiry] = useState<Expiry>('');
  const selected = shareable.find(project => project.id === projectId) ?? shareable[0];
  const existing = selected ? view.shares.find(share => share.projectId === selected.id) : undefined;

  if (shareable.length === 0) return <p className="mt-2 text-sm text-slate-600">Save some links to a project, then share it here as a read-only link.</p>;

  return <div className="mt-2 space-y-3">
    <p className="text-sm text-slate-600">Publish a copy of a project's saved links as a read-only page. Update it any time; the link stays the same.</p>
    <div className="grid gap-3 md:grid-cols-3">
      <div>
        <label htmlFor="share-project" className="block text-xs font-bold uppercase tracking-wide text-slate-600">Project</label>
        <Dropdown id="share-project" className="mt-1 w-full" value={selected?.id ?? ''} disabled={busy} onChange={setProjectId}
          options={shareable.map(project => ({ value: project.id, label: `${project.name} (${project.linkCount})` }))} />
      </div>
      <div>
        <label htmlFor="share-expiry" className="block text-xs font-bold uppercase tracking-wide text-slate-600">Link works for</label>
        <Dropdown<Expiry> id="share-expiry" className="mt-1 w-full" value={expiry} disabled={busy} onChange={setExpiry}
          options={SHARE_EXPIRY_OPTIONS.map(option => ({ value: option.value, label: option.label }))} />
      </div>
      <label className="flex items-end gap-2 pb-2 text-sm text-slate-700">
        <input type="checkbox" checked={includeNotes} disabled={busy} onChange={event => setIncludeNotes(event.target.checked)} />
        Include notes and tags
      </label>
    </div>
    <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900" data-testid="share-warning">
      Anyone with the link can see this project's link titles and addresses{includeNotes ? ', notes, tags and description' : ''}. A shared collection is not end-to-end encrypted, even if your cloud backups are Private. Search engines are asked not to list it.
    </p>
    <button type="button" className={buttonClass('primary')} disabled={busy || !selected} onClick={() => selected && onShare(selected.id, includeNotes, expiry)}>
      {existing ? 'Update shared copy' : 'Create share link'}
    </button>
  </div>;
}

function SharesList({ view, busy, onUpdate, onStop }: {
  view: Ready; busy: boolean;
  onUpdate: (share: Ready['shares'][number]) => void; onStop: (id: string) => void;
}) {
  const [confirmStop, setConfirmStop] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const projectIds = new Set(view.projects.filter(project => project.linkCount > 0).map(project => project.id));

  return <ul className="mt-4 divide-y divide-slate-200 rounded-lg border border-slate-200" aria-label="Your shared collections">
    {view.shares.map(share => <li key={share.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="min-w-0 text-sm">
        <p className="truncate font-semibold text-slate-900">{share.title}</p>
        <p className="text-xs text-slate-500">
          {share.linkCount} {share.linkCount === 1 ? 'link' : 'links'} · {share.views} {share.views === 1 ? 'view' : 'views'}
          {share.includeNotes ? ' · with notes' : ''}
          {share.expired ? ' · expired' : share.expiresAt ? ` · until ${new Date(share.expiresAt).toLocaleDateString()}` : ''}
          {share.updatedAt ? ` · updated ${new Date(share.updatedAt).toLocaleDateString()}` : ''}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {confirmStop === share.id ? <>
          <button type="button" className={buttonClass('danger')} disabled={busy} onClick={() => { setConfirmStop(null); onStop(share.id); }}>Stop sharing</button>
          <button type="button" className={buttonClass('ghost')} onClick={() => setConfirmStop(null)}>Cancel</button>
        </> : <>
          <button type="button" className={buttonClass('secondary')} onClick={() => void navigator.clipboard.writeText(share.url).then(() => setCopied(share.id))}>{copied === share.id ? 'Copied' : 'Copy link'}</button>
          <a className={buttonClass('ghost')} href={share.url} target="_blank" rel="noreferrer">Open</a>
          <button type="button" className={buttonClass('ghost')} disabled={busy || !projectIds.has(share.projectId)}
            title={projectIds.has(share.projectId) ? undefined : 'The project no longer has saved links'}
            onClick={() => onUpdate(share)}>Update</button>
          <button type="button" className={buttonClass('ghost')} disabled={busy} onClick={() => setConfirmStop(share.id)}>Stop</button>
        </>}
      </div>
    </li>)}
  </ul>;
}
