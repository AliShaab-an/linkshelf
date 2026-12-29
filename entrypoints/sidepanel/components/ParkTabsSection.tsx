import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { SectionHeader } from './ui/SectionHeader';
import { localReminderToUtc, toLocalDateTimeInputValue } from '@/domain/reminders';
import { SESSION_NAME_MAX_LENGTH, type Project } from '@/domain/schemas';
import { getCurrentWindowTabs, getParkDuplicates, getSettings, parkSelectedTabs, type WindowTabCandidate } from '@/messaging/contracts';
import { Modal } from './ui/Modal';
import { OperationWarnings } from './ui/OperationWarnings';
import { Button } from './ui/Button';
import { Dropdown } from './ui/Dropdown';
import { Icon } from './ui/Icon';
import { iconButton, listPanel } from './ui/styles';
import { LinkFavicon } from './SavedLinkCard';
import { parkingOutcome, type SavedSessionTarget } from '../parking-outcome';

export function ParkTabsSection({ initialProjectId, onViewSession }: { initialProjectId?: string; onViewSession(target: SavedSessionTarget): void }) {
  const [projects, setProjects] = useState<Project[]>([]);
  const [tabs, setTabs] = useState<WindowTabCandidate[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string>();
  const [projectError, setProjectError] = useState<string>();
  const [projectId, setProjectId] = useState('');
  const [note, setNote] = useState('');
  const [name, setName] = useState('');
  const [reminderLocal, setReminderLocal] = useState('');
  const [extraDetails, setExtraDetails] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [pending, setPending] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [error, setError] = useState<string>();
  const [warnings, setWarnings] = useState<string[]>([]);
  const [result, setResult] = useState<ReturnType<typeof parkingOutcome>>();
  const inFlight = useRef(false);
  const sectionHeading = useRef<HTMLHeadingElement>(null);
  const refreshButton = useRef<HTMLButtonElement>(null);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  const [selectedNotice, setSelectedNotice] = useState('');
  const [duplicateIds, setDuplicateIds] = useState<number[]>([]);
  const [duplicateMode, setDuplicateMode] = useState<'skip' | 'park'>('skip');
  const selected = new Set(selectedIds);
  const eligibleTabs = tabs.filter(tab => tab.status === 'eligible');
  const selectedTabs = eligibleTabs.filter(tab => selected.has(tab.id));
  const project = projects.find(item => item.id === projectId);
  const unavailableTabs = tabs.filter(tab => tab.status !== 'eligible');
  const duplicates = new Set(duplicateIds);
  const selectedDuplicates = selectedTabs.filter(tab => duplicates.has(tab.id));
  const skipping = duplicateMode === 'skip' ? selectedDuplicates.length : 0;
  const toSave = selectedTabs.length - skipping;

  function renderTab(tab: WindowTabCandidate) {
    return <li key={tab.id}>
      <label className={`flex min-h-12 items-center gap-3 px-3 py-2 ${selected.has(tab.id) ? 'bg-blue-50' : tab.status === 'eligible' ? 'cursor-pointer hover:bg-slate-50' : ''}`}>
        <input type="checkbox" className="size-4 shrink-0 accent-blue-700" aria-label={`Select ${tab.title}`}
          checked={selected.has(tab.id)} disabled={tab.status !== 'eligible' || loading || !!loadError || pending}
          onChange={() => choose(selected.has(tab.id) ? selectedIds.filter(id => id !== tab.id) : [...selectedIds, tab.id])} />
        <LinkFavicon link={tab} />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 wrap-anywhere text-left text-sm font-semibold leading-snug" dir="auto" title={tab.title}>{tab.title}</span>
          <span className="block truncate text-xs text-slate-600">{tab.domain}</span>
          {tab.reason && <span className="mt-1 block text-xs text-slate-600">{tab.reason}</span>}
        </span>
        {tab.status !== 'eligible' && <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold capitalize">{tab.status}</span>}
      </label>
    </li>;
  }

  async function review() {
    setResult(undefined);
    setError(undefined);
    setDuplicateIds([]);
    setDuplicateMode('skip');
    setReviewing(true);
    try {
      const response = await getParkDuplicates(selectedIds);
      if (response.success) setDuplicateIds(response.duplicateTabIds);
    } catch {
      // The check is advisory; parking without it keeps every selected tab.
    }
  }

  async function loadTabs(isCurrent = () => true) {
    setLoading(true);
    setLoadError(undefined);
    try {
      const response = await getCurrentWindowTabs();
      if (!isCurrent()) return;
      if (!response.success) throw new Error(response.error.message);
      const eligible = new Set(response.tabs.filter(tab => tab.status === 'eligible').map(tab => tab.id));
      setTabs(response.tabs);
      setSelectedIds(ids => ids.filter(id => eligible.has(id)));
      setNeedsRefresh(false);
    } catch (cause) {
      if (isCurrent()) setLoadError(cause instanceof Error ? cause.message : 'LinkShelf could not read this window’s tabs.');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }

  useEffect(() => {
    let current = true;
    void loadTabs(() => current);
    void getSettings().then(response => {
      if (!current) return;
      if (!response.success) throw new Error(response.error.message);
      setProjects(response.projects);
      const preferred = [initialProjectId, response.settings.defaultProjectId]
        .find(id => response.projects.some(item => item.id === id));
      setProjectId(preferred ?? response.projects.find(item => item.isInbox)?.id ?? response.projects[0]?.id ?? '');
    }).catch(cause => {
      if (current) setProjectError(cause instanceof Error ? cause.message : 'LinkShelf could not read projects.');
    });
    return () => { current = false; };
  }, [initialProjectId]);

  useLayoutEffect(() => { if (initialProjectId) sectionHeading.current?.focus(); }, [initialProjectId]);
  useLayoutEffect(() => { if (result) resultHeading.current?.focus(); }, [result]);

  function choose(ids: number[]) {
    setSelectedIds(ids);
    setSelectedNotice('');
    setResult(undefined);
    setError(undefined);
    setWarnings([]);
  }

  function back() {
    setReviewing(false);
    if (needsRefresh) setSelectedNotice('Refresh tabs before reviewing the selection again.');
    setError(undefined);
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || !selectedIds.length || inFlight.current || needsRefresh) return;
    let reminderAt: string | undefined;
    try {
      reminderAt = localReminderToUtc(reminderLocal);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Choose a valid future reminder.');
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(undefined);
    setWarnings([]);
    try {
      const response = await parkSelectedTabs(selectedIds, { projectId, name: selectedIds.length > 1 ? name.trim() || undefined : undefined, note: note.trim() || undefined, reminderAt, duplicates: selectedDuplicates.length ? duplicateMode : 'park' });
      setWarnings(response.warnings ?? []);
      if (!response.success) {
        setError(response.error.message);
        setNeedsRefresh(['TAB_NOT_FOUND', 'TAB_NOT_ELIGIBLE', 'TABS_MOVED', 'INVALID_SELECTION'].includes(response.error.code));
        return;
      }
      setSelectedIds([]);
      setNote('');
      setName('');
      setReminderLocal('');
      setExtraDetails(false);
      setReviewing(false);
      setResult(parkingOutcome(response, project.id));
      await loadTabs();
    } catch {
      setNeedsRefresh(true);
      setError('LinkShelf could not confirm the result. Check Saved and your open tabs before trying again.');
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  return <>
    <SectionHeader headingRef={sectionHeading} title="Park tabs" description="Choose tabs in this window to save together."
      action={<button ref={refreshButton} type="button" className={iconButton} aria-label="Refresh" title="Refresh the list of tabs" disabled={loading || pending} onClick={() => {
        setSelectedNotice('');
        void loadTabs();
      }}><Icon name="refresh" className="size-4.5" /></button>} />

    {result && <section aria-labelledby="parking-result-title" className={`mb-4 rounded-xl border p-4 ${result.unconfirmed ? 'border-amber-300 bg-amber-50' : 'border-emerald-200 bg-emerald-50'}`}>
      <h3 ref={resultHeading} tabIndex={-1} id="parking-result-title" className="font-semibold text-slate-900">{result.target ? 'Parking session saved' : 'Nothing new to save'}</h3>
      <p className="mt-1 wrap-anywhere text-sm">Saved {result.saved} {result.saved === 1 ? 'tab' : 'tabs'}{result.target && project ? ` to ${project.name}` : ''}.{result.skipped > 0 ? ` Skipped ${result.skipped} already saved ${result.skipped === 1 ? 'tab' : 'tabs'}.` : ''} {result.unconfirmed ? `Closed ${result.closed} of ${result.saved + result.skipped}.` : result.skipped > 0 ? 'All handled tabs closed.' : 'All saved tabs closed.'}</p>
      {result.unconfirmed > 0 && <p className="mt-2 text-sm">Chrome could not confirm closing {result.unconfirmed} {result.unconfirmed === 1 ? 'tab' : 'tabs'}. Check your open tabs before parking again.</p>}
      {result.target && <Button type="button" variant="primary" className="mt-3" onClick={() => onViewSession(result.target!)}>View saved session</Button>}
    </section>}
    {!reviewing && <OperationWarnings warnings={warnings} />}
    {loading && <p role="status" className="mb-3 text-sm text-slate-600">Reading tabs…</p>}
    {loadError && <p role="alert" className="mb-3 text-sm text-red-700">{loadError}</p>}
    {projectError && <p role="alert" className="mb-3 text-sm text-red-700">{projectError}</p>}
    {selectedNotice && <p role="status" className="mb-3 text-sm text-amber-900">{selectedNotice}</p>}
    {!loading && !loadError && eligibleTabs.length === 0 && <p className="mb-3 text-sm text-slate-600">No eligible tabs in this window.</p>}
    {eligibleTabs.length > 0 && <Button type="button" variant="quiet" className="-ms-3 mb-1" disabled={loading || !!loadError || pending}
      onClick={() => choose(selectedTabs.length === eligibleTabs.length ? [] : eligibleTabs.map(tab => tab.id))}>
      {selectedTabs.length === eligibleTabs.length ? 'Clear selection' : 'Select all'}
    </Button>}
    {eligibleTabs.length > 0 && <ul aria-label="Tabs in this window" className={`overflow-hidden ${listPanel}`}>{eligibleTabs.map(renderTab)}</ul>}
    {unavailableTabs.length > 0 && <details className="mt-3">
      <summary className="min-h-10 cursor-pointer content-center rounded text-sm font-semibold text-slate-700">{unavailableTabs.length} {unavailableTabs.length === 1 ? 'tab' : 'tabs'} can’t be parked</summary>
      <ul aria-label="Tabs that can’t be parked" className={`mt-2 overflow-hidden ${listPanel}`}>{unavailableTabs.map(renderTab)}</ul>
    </details>}
    <div className="parking-actions sticky bottom-2 z-30 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-2 ps-3 shadow-lg">
      <span role="status" className="text-sm font-semibold">{selectedTabs.length} selected</span>
      <Button type="button" variant="primary" disabled={!selectedTabs.length || !project || loading || !!loadError || pending || needsRefresh}
        onClick={() => void review()}>Review selection</Button>
    </div>

    {reviewing && <Modal titleId="parking-review-title" pending={pending} onClose={back}
      returnFocus={invoker => needsRefresh ? refreshButton.current : invoker}>
      <h3 id="parking-review-title" tabIndex={-1} className="text-lg font-bold">Review {selectedTabs.length} selected {selectedTabs.length === 1 ? 'tab' : 'tabs'}</h3>
      <form onSubmit={event => void confirm(event)} className="mt-3">
        <fieldset disabled={pending} className="min-w-0 space-y-3">
          <label className="block text-sm font-semibold" htmlFor="bulk-project">Save to project</label>
          <Dropdown id="bulk-project" className="w-full" value={projectId}
            options={projects.map(project => ({ value: project.id, label: project.name }))} onChange={setProjectId} />
          {selectedTabs.length > 1 && <div>
            <label className="block text-sm font-semibold" htmlFor="bulk-name">Session name (optional)</label>
            <input id="bulk-name" type="text" maxLength={SESSION_NAME_MAX_LENGTH} autoComplete="off" placeholder="For example, Trip planning"
              className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 p-2 text-sm" value={name} onChange={event => setName(event.target.value)} />
          </div>}
          <details open={extraDetails} onToggle={event => setExtraDetails(event.currentTarget.open)}>
            <summary className="cursor-pointer rounded py-2 text-sm font-semibold text-blue-800">Add note or reminder</summary>
            <label className="mt-2 block text-sm font-semibold" htmlFor="bulk-note">Shared note (optional)</label>
            <textarea id="bulk-note" rows={2} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm" value={note} onChange={event => setNote(event.target.value)} />
            <label className="mt-2 block text-sm font-semibold" htmlFor="bulk-reminder">Shared reminder (optional)</label>
            <input id="bulk-reminder" type="datetime-local" className="mt-1 w-full min-w-0 rounded-lg border border-slate-300 p-2 text-sm"
              min={toLocalDateTimeInputValue(new Date(Date.now() + 60_000))} value={reminderLocal} onChange={event => setReminderLocal(event.target.value)} />
            <p className="mt-1 text-xs text-slate-600">Uses your local time.</p>
          </details>
          <details>
            <summary className="cursor-pointer rounded py-2 text-sm font-semibold text-blue-800">Selected tabs</summary>
            <ul className="list-disc space-y-1 pl-5 text-sm">{selectedTabs.map(tab => <li key={tab.id}>{tab.title}</li>)}</ul>
          </details>
          {selectedDuplicates.length > 0 && <fieldset className="min-w-0 rounded-lg border border-amber-300 bg-amber-50 p-3">
            <legend className="px-1 text-sm font-semibold text-amber-950">{selectedDuplicates.length} of {selectedTabs.length} selected {selectedTabs.length === 1 ? 'tab is' : 'tabs are'} already saved</legend>
            <ul className="mb-2 list-disc space-y-0.5 pl-5 text-xs text-amber-950">{selectedDuplicates.slice(0, 5).map(tab => <li key={tab.id} className="wrap-anywhere">{tab.title}</li>)}{selectedDuplicates.length > 5 && <li>and {selectedDuplicates.length - 5} more</li>}</ul>
            <label className="flex items-start gap-2 text-sm"><input type="radio" name="duplicate-mode" className="mt-1 accent-blue-700" checked={duplicateMode === 'skip'} onChange={() => setDuplicateMode('skip')} /><span>Don’t save them again, but close the tabs</span></label>
            <label className="mt-1 flex items-start gap-2 text-sm"><input type="radio" name="duplicate-mode" className="mt-1 accent-blue-700" checked={duplicateMode === 'park'} onChange={() => setDuplicateMode('park')} /><span>Save them again</span></label>
          </fieldset>}
          <p className="rounded-lg bg-blue-50 p-3 text-sm text-blue-950">LinkShelf saves these tabs before attempting to close them. Unsaved changes on webpages cannot be restored.</p>
        </fieldset>
        <div role="status" aria-atomic="true">{pending && <p className="mt-2 text-sm">Saving before closing…</p>}</div>
        <div role="alert">{error && <p className="mt-2 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}</div>
        <OperationWarnings warnings={warnings} />
        <div className="sticky bottom-0 mt-3 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white py-2">
          <Button type="button" disabled={pending} onClick={back}>Back</Button>
          <Button type="submit" variant="primary" disabled={pending || needsRefresh || !project}>{toSave === 0 ? `Close ${selectedTabs.length}` : `Save & close ${selectedTabs.length}`}</Button>
        </div>
      </form>
    </Modal>}
  </>;
}
