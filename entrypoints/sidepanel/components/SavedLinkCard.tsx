import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { DisplayDensity, SavedLink } from '@/domain/schemas';
import { addressLine } from '@/domain/behavior';
import { copyLinks } from '../copy-links';
import { useBehavior } from '../use-behavior';
import { Icon } from './ui/Icon';
import { buttonClass, iconButton, iconButtonAccent } from './ui/styles';

const linkDateFormatter = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export function formatLinkDate(value: string): string {
  return linkDateFormatter.format(new Date(value));
}

interface SavedLinkCardProps {
  cardId?: string;
  link: SavedLink;
  note?: string | null;
  projectName?: string;
  isDue?: boolean;
  density?: DisplayDensity;
  inSession?: boolean;
  showParkedDate?: boolean;
  isRestoring: boolean;
  onRestore?: () => void;
  onRestoreAndRemove?: () => void;
  onArchive?: () => void;
  onUnarchive?: () => void;
  onBookmark?: () => void;
  onMove?: () => void;
  onEditTags?: () => void;
  onRemind?: () => void;
  onRemove?: () => void;
  /** 'row' is the compact one-line layout used by the Manager's lists. */
  layout?: 'card' | 'row';
  /** With a row layout: whether the row's checkbox is ticked, and how to change it. */
  selected?: boolean;
  onSelectChange?: (selected: boolean) => void;
}

export function SavedLinkCard({ cardId, link, note = link.note, projectName, isDue = false, density = 'comfortable', inSession = false, showParkedDate = true, isRestoring, onRestore, onRestoreAndRemove, onArchive, onUnarchive, onBookmark, onMove, onEditTags, onRemind, onRemove, layout = 'card', selected = false, onSelectChange }: SavedLinkCardProps) {
  const [actionsOpen, setActionsOpen] = useState(false);
  const [opensDown, setOpensDown] = useState(true);
  const actionsButton = useRef<HTMLButtonElement>(null);
  const actionsPanel = useRef<HTMLDivElement>(null);
  const actionsId = useId();
  const row = layout === 'row';
  const address = addressLine(link, useBehavior().addressDisplay);
  const [copyStatus, setCopyStatus] = useState('');

  useEffect(() => {
    if (!copyStatus) return;
    const timer = setTimeout(() => setCopyStatus(''), 4000);
    return () => clearTimeout(timer);
  }, [copyStatus]);

  function copyLink() {
    void copyLinks([link]).then(setCopyStatus, (error: Error) => setCopyStatus(error.message));
  }

  // Due links offer Snooze as a button of its own, so a menu holding nothing else is left out.
  const snoozeButton = isDue && onRemind;
  const secondaryActions = Boolean(onMove || onEditTags || (onRemind && !snoozeButton) || onArchive || onUnarchive || onRemove || onRestoreAndRemove || (onBookmark && !row));

  // The menu opens downward like any dropdown, unless there is more room above it (below the sticky headers).
  useLayoutEffect(() => {
    if (!actionsOpen) return;
    const button = actionsButton.current;
    const panel = actionsPanel.current;
    if (!button || !panel) return;
    const styles = getComputedStyle(document.documentElement);
    const covered = ['--sidebar-shell-height', '--saved-toolbar-height']
      .reduce((total, name) => total + (Number.parseFloat(styles.getPropertyValue(name)) || 0), 0);
    const rect = button.getBoundingClientRect();
    const below = innerHeight - rect.bottom;
    setOpensDown(below >= panel.offsetHeight + 16 || below >= rect.top - covered);
  }, [actionsOpen]);

  useEffect(() => {
    if (!actionsOpen) return;
    function closeOutside(event: Event) {
      if (!(event.target instanceof Node) || actionsButton.current?.contains(event.target) ||
          actionsPanel.current?.contains(event.target)) return;
      setActionsOpen(false);
    }
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [actionsOpen]);

  function action(callback?: () => void) {
    actionsButton.current?.focus({ preventScroll: true });
    setActionsOpen(false);
    callback?.();
  }

  const menuItems = <>
    {onBookmark && !row && <ActionButton onClick={() => action(onBookmark)}>Bookmark in Chrome</ActionButton>}
    <ActionButton onClick={() => action(copyLink)}>Copy link</ActionButton>
    {onMove && <ActionButton onClick={() => action(onMove)}>Move to project</ActionButton>}
    {onArchive && <ActionButton onClick={() => action(onArchive)}>Archive</ActionButton>}
    {onEditTags && <ActionButton onClick={() => action(onEditTags)}>{link.tags?.length ? 'Edit tags' : 'Add tags'}</ActionButton>}
    {onRemind && !snoozeButton && <ActionButton onClick={() => action(onRemind)}>{isDue ? 'Snooze…' : link.reminderAt ? 'Change reminder' : 'Remind me…'}</ActionButton>}
    {onRestoreAndRemove && <ActionButton onClick={() => action(onRestoreAndRemove)}>Restore and remove from list</ActionButton>}
    {onUnarchive && <ActionButton onClick={() => action(onUnarchive)}>Return to project</ActionButton>}
    {onRemove && <ActionButton danger onClick={() => action(onRemove)}>Remove</ActionButton>}
  </>;

  const compact = density === 'compact';
  const actionsTrigger = secondaryActions && <button ref={actionsButton} type="button" className={iconButton} aria-label="More link actions" title="More actions" aria-expanded={actionsOpen && !isRestoring} aria-controls={actionsId} disabled={isRestoring} onClick={() => setActionsOpen((open) => !open)}><Icon name="more"/></button>;
  const primaryAction = 'inline-flex min-h-10 min-w-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-sm font-semibold disabled:opacity-45';

  if (row) {
    const dateLine = isDue && link.reminderAt ? `Due ${formatLinkDate(link.reminderAt)}` : link.status === 'archived' ? `Archived ${formatLinkDate(link.archivedAt ?? link.updatedAt)}` : `Parked ${formatLinkDate(link.createdAt)}`;
    // One line per link: the list's keyboard shortcuts act on the focused row, and its actions sit on the right.
    return <article id={cardId} data-link-row={link.id} tabIndex={0} aria-label={link.title}
      className={`relative flex flex-wrap items-center gap-x-3 px-3 py-1.5 outline-none first:rounded-t-xl last:rounded-b-xl focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-inset ${selected ? 'bg-blue-50' : 'hover:bg-slate-50'}`}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !actionsOpen) return;
        event.preventDefault();
        event.stopPropagation();
        actionsButton.current?.focus();
        setActionsOpen(false);
      }}>
      {onSelectChange && <input type="checkbox" className="size-4 shrink-0 accent-blue-700" aria-label={`Select ${link.title}`} checked={selected}
        disabled={isRestoring} onChange={event => onSelectChange(event.target.checked)} />}
      <LinkFavicon link={link} />
      <div className="min-w-0 flex-1 py-0.5">
        <h3 className="truncate text-left text-sm font-semibold text-slate-900" dir="auto" title={link.title}>{link.title}</h3>
        <p className="truncate text-xs text-slate-600" title={link.url}>{[address, projectName, dateLine].filter(Boolean).join(' · ')}</p>
        <CopyStatus message={copyStatus} />
        {link.tags && link.tags.length > 0 && <CardTags tags={link.tags} />}
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        {onRestore && <button type="button" aria-label={isRestoring ? 'Working…' : 'Restore link'} title="Restore link" className={`${primaryAction} text-blue-700 hover:bg-blue-50`} disabled={isRestoring} onClick={onRestore}><Icon name="undo" className="size-4 shrink-0"/><span className="hidden lg:inline">{isRestoring ? 'Working…' : 'Restore'}</span></button>}
        {onBookmark && <button type="button" aria-label="Bookmark in Chrome" title="Bookmark in Chrome" className={`${primaryAction} text-slate-700 hover:bg-slate-100`} disabled={isRestoring} onClick={onBookmark}><Icon name="bookmark" className="size-4 shrink-0"/><span className="hidden lg:inline">Bookmark</span></button>}
        {snoozeButton && <button type="button" className={`${primaryAction} text-slate-700 hover:bg-slate-100`} disabled={isRestoring} onClick={onRemind}><Icon name="clock" className="size-4 shrink-0"/>Snooze…</button>}
        {actionsTrigger}
      </div>
      {note && <div className={`min-w-0 basis-full pb-1.5 ${onSelectChange ? 'ps-[4.25rem]' : 'ps-9'}`}><NotePreview note={note} /></div>}
      {secondaryActions && <div id={actionsId} ref={actionsPanel} hidden={!actionsOpen || isRestoring}
        className={`dropdown-panel absolute right-3 ${opensDown ? 'top-full mt-1' : 'bottom-full mb-1'} z-20 min-w-40 space-y-1`} role="group" aria-label="Link actions">
        {actionsOpen && !isRestoring && menuItems}
      </div>}
    </article>;
  }

  const reminderPassed = link.reminderAt !== undefined && Date.parse(link.reminderAt) <= Date.now();
  const openTitle = onRestore && !isRestoring ? onRestore : undefined;
  const dateLine = isDue && link.reminderAt ? `Parked · Due ${formatLinkDate(link.reminderAt)}`
    : link.status === 'archived' ? `Archived ${formatLinkDate(link.archivedAt ?? link.updatedAt)}`
      : showParkedDate ? `Parked ${formatLinkDate(link.createdAt)}` : undefined;

  // In a session the link is a row on the session's panel; elsewhere it is a card of its own.
  return <article id={cardId} data-saved-row={inSession || undefined} tabIndex={inSession ? 0 : undefined}
    aria-label={inSession ? link.title : undefined}
    aria-keyshortcuts={inSession ? 'ArrowUp ArrowDown Enter Delete' : undefined}
    className={`relative ${inSession ? `px-3 last:rounded-b-xl hover:bg-slate-50 focus-visible:-outline-offset-2 ${compact ? 'py-0' : 'py-1'}` : `rounded-xl border bg-white px-3 ${compact ? 'py-1' : 'py-1.5'} ${isDue ? 'border-amber-300' : 'border-slate-200'}`}`}
    onKeyDown={(event) => {
      if (inSession && !isRestoring && event.target === event.currentTarget) {
        const shortcut = event.key === 'Enter' ? onRestore : event.key === 'Delete' ? onRemove : undefined;
        if (shortcut) {
          event.preventDefault();
          shortcut();
          return;
        }
      }
      if (event.key !== 'Escape' || !actionsOpen) return;
      event.preventDefault();
      event.stopPropagation();
      actionsButton.current?.focus();
      setActionsOpen(false);
    }}>
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-2"><LinkFavicon link={link} /></span>
      <div className={`min-w-0 flex-1 ${compact ? 'py-1.5' : 'py-2'}`}>
        {/* Clicking the title opens the link, as in the Library. The Restore button does the same for keyboards and screen readers. */}
        <h3 className={`${compact ? 'line-clamp-1' : 'line-clamp-2'} wrap-anywhere text-left text-sm font-semibold leading-snug text-slate-900 ${openTitle ? 'cursor-pointer hover:text-blue-700 hover:underline' : ''}`}
          dir="auto" title={link.title} onClick={openTitle}>{link.title}</h3>
        {(address || projectName) && <p className="mt-0.5 truncate text-xs text-slate-600" title={link.url}>{[address, projectName].filter(Boolean).join(' · ')}</p>}
        <CopyStatus message={copyStatus} />
        {dateLine && <p className={`mt-0.5 text-xs ${isDue ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>{dateLine}</p>}
        {!isDue && link.status === 'parked' && link.reminderAt && <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-amber-700"><Icon name="clock" className="size-3.5 shrink-0" />{reminderPassed ? 'Due' : 'Reminder'} {formatLinkDate(link.reminderAt)}</p>}
        {link.tags && link.tags.length > 0 && <CardTags tags={link.tags} />}
        {note && <NotePreview note={note} />}
      </div>
      {((onRestore && !isDue) || actionsTrigger) && <div className="-me-1.5 flex shrink-0 items-center">
        {onRestore && !isDue && <button type="button" aria-label={isRestoring ? 'Working…' : 'Restore link'} title="Restore link" className={iconButtonAccent} disabled={isRestoring} onClick={onRestore}><Icon name={isRestoring ? 'clock' : 'undo'} className="size-4.5"/></button>}
        {actionsTrigger}
      </div>}
    </div>

    {isDue && (onRestore || snoozeButton) && <div className="mb-1.5 ms-8.5 flex gap-2">
      {onRestore && <button type="button" aria-label={isRestoring ? undefined : 'Restore link'} className={buttonClass('primary', 'flex-1')} disabled={isRestoring} onClick={onRestore}>{isRestoring ? 'Working…' : 'Restore'}</button>}
      {snoozeButton && <button type="button" className={buttonClass('secondary', 'flex-1')} disabled={isRestoring} onClick={onRemind}>Snooze…</button>}
    </div>}

    {secondaryActions && <div id={actionsId} ref={actionsPanel} hidden={!actionsOpen || isRestoring}
      className={`dropdown-panel absolute right-2 ${opensDown ? 'top-11' : 'bottom-[calc(100%-0.5rem)]'} z-20 min-w-44 space-y-0.5`} role="group" aria-label="Link actions">
      {actionsOpen && !isRestoring && menuItems}
    </div>}
  </article>;
}

/** Always present, so screen readers announce the message when it arrives. */
function CopyStatus({ message }: { message: string }) {
  return <p role="status" className={message ? 'text-xs font-semibold text-emerald-800' : 'sr-only'}>{message}</p>;
}

const VISIBLE_CARD_TAGS = 3;

/** A bounded tag summary: the first few tags plus a count, all named in the list label. */
function CardTags({ tags }: { tags: string[] }) {
  const shown = tags.slice(0, VISIBLE_CARD_TAGS);
  const hidden = tags.length - shown.length;
  return <ul className="mt-1 flex flex-wrap gap-1" aria-label="Tags" title={tags.join(', ')}>
    {shown.map((tag) => <li key={tag} className="max-w-full truncate rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700" dir="auto">{tag}</li>)}
    {hidden > 0 && <li className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700" aria-label={`and ${hidden} more: ${tags.slice(VISIBLE_CARD_TAGS).join(', ')}`}>+{hidden}</li>}
  </ul>;
}

export function LinkFavicon({ link }: { link: Pick<SavedLink, 'domain' | 'faviconUrl'> }) {
  return <span className="relative grid size-6 shrink-0 place-items-center overflow-hidden rounded border border-slate-300 bg-white text-xs font-bold text-slate-700" aria-hidden="true">
    {link.domain.charAt(0).toUpperCase()}
    {link.faviconUrl && <img key={link.faviconUrl} src={link.faviconUrl} alt="" className="absolute inset-0 size-full object-contain" style={{ backgroundColor: '#fff' }}
      onError={event => { event.currentTarget.hidden = true; }} />}
  </span>;
}

export function NotePreview({ note }: { note: string }) {
  const [expanded, setExpanded] = useState(false);
  const [canExpand, setCanExpand] = useState(false);
  const noteRef = useRef<HTMLParagraphElement>(null);
  const noteId = useId();

  useEffect(() => setExpanded(false), [note]);
  useLayoutEffect(() => {
    if (expanded || !noteRef.current) return;
    setCanExpand(noteRef.current.scrollHeight > noteRef.current.clientHeight + 1);
  }, [expanded, note]);

  return <div className="mt-1.5 border-s-2 border-slate-200 ps-2">
    <p ref={noteRef} id={noteId} className={`${expanded ? '' : 'line-clamp-2'} whitespace-pre-wrap wrap-anywhere text-sm leading-5 text-slate-600`} dir="auto">{note}</p>
    {canExpand && <button type="button" className="min-h-8 rounded text-xs font-semibold text-blue-700 hover:text-blue-800" aria-controls={noteId} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? 'Show less' : 'Show more'}</button>}
  </div>;
}

function ActionButton({ children, danger = false, onClick }: { children: string; danger?: boolean; onClick(): void }) {
  return <button type="button" className={`dropdown-action ${danger ? 'text-red-700 hover:bg-red-50' : ''}`} onClick={onClick}>{children}</button>;
}
