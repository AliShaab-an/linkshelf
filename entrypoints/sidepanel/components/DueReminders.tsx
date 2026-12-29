import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Project, SavedLink } from '@/domain/schemas';
import { getDueReminderLinks, getProjects, restoreLink } from '@/messaging/contracts';
import { describeLinkRestore } from '../restore-feedback';
import { ReminderLinkDialog } from './ReminderLinkDialog';
import { SavedLinkCard } from './SavedLinkCard';
import { SkeletonCards } from './ui/Feedback';
import { OperationFeedback } from './ui/OperationFeedback';
import { listPanel } from './ui/styles';
import { onLibraryChange } from './useDueReminderCount';

const snoozedUntil = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * The links whose reminder is due, with Restore and Snooze. Cards fill the sidebar's Today;
 * rows sit on the Manager's Home. The list follows the library while it stays open.
 */
export function DueReminders({ layout, header, empty }: {
  layout: 'card' | 'row';
  /** Shown above the list. Rows leave it out while nothing is due. */
  header: ReactNode;
  empty?: ReactNode;
}) {
  const [warnings, setWarnings] = useState<string[]>([]);
  const [links, setLinks] = useState<SavedLink[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [snoozeCandidate, setSnoozeCandidate] = useState<SavedLink | null>(null);
  const version = useRef(0);

  const load = useCallback(async (first: boolean) => {
    const request = ++version.current;
    try {
      const [linksResponse, projectsResponse] = await Promise.all([getDueReminderLinks(), getProjects()]);
      if (request !== version.current) return;
      if (!linksResponse.success) throw new Error(linksResponse.error.message);
      if (!projectsResponse.success) throw new Error(projectsResponse.error.message);
      // A later refresh must not wipe what the last action reported.
      if (first) setWarnings(linksResponse.warnings ?? []);
      setLinks(linksResponse.links);
      setProjects(projectsResponse.projects);
    } catch (caught) {
      if (request === version.current && first) setError(caught instanceof Error ? caught.message : 'LinkShelf could not load reminders.');
    } finally {
      if (request === version.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(true);
    const stop = onLibraryChange(() => void load(false));
    return () => { version.current++; stop(); };
  }, [load]);

  async function handleRestore(linkId: string) {
    setWarnings([]);
    setRestoringId(linkId);
    setError(null);
    setMessage(null);
    try {
      const response = await restoreLink(linkId);
      setWarnings(response.warnings ?? []);
      if (!response.success) {
        setError(describeLinkRestore(response));
        return;
      }
      if (response.restored) setLinks(current => current.filter(link => link.id !== linkId));
      setMessage(describeLinkRestore(response));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'LinkShelf could not restore this link.');
    } finally {
      setRestoringId(null);
    }
  }

  function finishSnooze(updated: SavedLink, change: 'set' | 'cleared', savedWarnings: string[]) {
    setLinks(current => current.filter(link => link.id !== updated.id));
    setSnoozeCandidate(null);
    setWarnings(savedWarnings);
    setMessage(change === 'cleared'
      ? `Dismissed the reminder for “${updated.title}”.`
      : `Snoozed “${updated.title}” until ${snoozedUntil.format(new Date(updated.reminderAt!))}.`);
  }

  return <>
    {!snoozeCandidate && <OperationFeedback pending={restoringId ? 'Restoring link…' : undefined} message={message} error={error} warnings={warnings} />}
    {snoozeCandidate && <ReminderLinkDialog link={snoozeCandidate} snooze returnFocus={invoker => invoker} onSaved={finishSnooze} onCancel={() => setSnoozeCandidate(null)} />}
    {(layout === 'card' || links.length > 0) && header}
    {isLoading && layout === 'card' && <SkeletonCards count={2} />}
    {!isLoading && !error && links.length === 0 && empty}
    {links.length > 0 && <div className={layout === 'row' ? listPanel : 'space-y-2'}>
      {links.map(link => <SavedLinkCard key={link.id} link={link} layout={layout} isDue
        projectName={projects.find(project => project.id === link.projectId)?.name ?? 'Unknown project'}
        isRestoring={restoringId === link.id}
        onRestore={() => void handleRestore(link.id)}
        onRemind={() => { setMessage(null); setError(null); setWarnings([]); setSnoozeCandidate(link); }} />)}
    </div>}
  </>;
}
