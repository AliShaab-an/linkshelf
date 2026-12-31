import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { describeAgo, describeWaiting, recentSessions, summarizeDashboard, type DashboardSummary, type RecentSession } from '@/domain/dashboard';
import { managerProjectHash } from '@/domain/manager';
import { getArchivedLinks, getAutoBackups, getDueReminderLinks, getParkedLinks, getParkedSessionGroups, getProjects } from '@/messaging/contracts';
import { DueReminders } from './DueReminders';
import { EmptyState, SkeletonCards } from './ui/Feedback';
import { Icon, type IconName } from './ui/Icon';
import { SectionHeader } from './ui/SectionHeader';
import { buttonClass } from './ui/styles';
import { onLibraryChange } from './useDueReminderCount';

interface BackupStatus { enabled: boolean; lastAt?: string; problem?: 'space' | 'failed' }

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

function Tile({ icon, label, value, detail, href }: { icon: IconName; label: string; value: number; detail: string; href?: string }) {
  const body = <>
    <span className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-sm font-medium text-slate-700"><Icon name={icon} className="size-4 text-slate-500" />{label}</span>
      <span className="text-2xl leading-none font-bold tracking-tight tabular-nums text-slate-900">{value}</span>
    </span>
    <span className="mt-1.5 block text-xs text-slate-600">{detail}</span>
  </>;
  const shape = 'block rounded-xl border border-slate-200 bg-white px-4 py-3';
  return href
    ? <a href={href} className={`${shape} hover:border-blue-300 hover:bg-blue-50`}>{body}</a>
    : <div className={shape}>{body}</div>;
}

function Panel({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return <section aria-labelledby={id} className="rounded-xl border border-slate-200 bg-white p-4">
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h3 id={id} className="text-base font-semibold text-slate-900">{title}</h3>
      {action}
    </div>
    {children}
  </section>;
}

/** The Manager's landing page: what needs attention now, then where everything stands. */
export function HomeSection() {
  const heading = useRef<HTMLHeadingElement>(null);
  const [summary, setSummary] = useState<DashboardSummary>();
  const [sessions, setSessions] = useState<RecentSession[]>([]);
  const [backup, setBackup] = useState<BackupStatus>();
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [parked, archived, due, projects, groups, backups] = await Promise.all([
        getParkedLinks(), getArchivedLinks(), getDueReminderLinks(), getProjects(), getParkedSessionGroups(),
        // Backup status is extra context: if it can not be read, the rest of the page still works.
        getAutoBackups().catch(() => undefined),
      ]);
      if (!parked.success) throw new Error(parked.error.message);
      if (!archived.success) throw new Error(archived.error.message);
      if (!due.success) throw new Error(due.error.message);
      if (!projects.success) throw new Error(projects.error.message);
      setSummary(summarizeDashboard({ parked: parked.links, archived: archived.links, due: due.links, projects: projects.projects }));
      setSessions(groups.success ? recentSessions(groups.groups, projects.projects, 5) : []);
      setBackup(backups?.success ? {
        enabled: backups.enabled,
        lastAt: backups.backups.map(entry => entry.createdAt).sort().at(-1),
        ...(backups.problem ? { problem: backups.problem } : {}),
      } : undefined);
      setError('');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'LinkShelf could not load your overview.');
    }
  }, []);

  useEffect(() => {
    void load();
    // This page stays open in a tab, so it follows changes made in the sidebar and catches up when shown again.
    const refresh = () => { if (document.visibilityState === 'visible') void load(); };
    const stop = onLibraryChange(refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { stop(); document.removeEventListener('visibilitychange', refresh); };
  }, [load]);

  const busiest = Math.max(1, ...(summary?.projects.map(entry => entry.count) ?? []));

  return <div className="max-w-6xl">
    <SectionHeader headingRef={heading} title="Home" description="What needs attention, and where your saved links stand." />
    {error && <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {!summary && !error && <SkeletonCards count={2} />}
    {summary && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Tile icon="check" label="To review" value={summary.toReview} href="#review"
          detail={summary.oldestWaitingSince ? `Oldest has waited ${describeWaiting(summary.oldestWaitingSince, new Date())}` : 'Nothing is waiting'} />
        <Tile icon="today" label="Reminders due" value={summary.dueReminders}
          detail={summary.dueReminders ? 'Restore or snooze them below' : 'Nothing is due right now'} />
        <Tile icon="archive" label="Archived" value={summary.archived} href="#archive"
          detail={summary.archived ? 'Kept for later, out of the way' : 'Nothing archived yet'} />
      </div>

      <section aria-label="Reminders due now" className="mt-6 empty:hidden">
        <DueReminders layout="row" header={<h3 className="mb-2 text-base font-semibold text-slate-900">Due now</h3>} />
      </section>

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel id="home-projects" title="Waiting by project"
          action={summary.toReview > 0 && <a href="#review" className={buttonClass('primary')}>Start reviewing</a>}>
          {summary.projects.length
            ? <ul className="mt-2 -mx-2">
              {summary.projects.map(({ project, count }) => <li key={project.id}>
                <a href={managerProjectHash(project.id)} title={`Show ${project.name} in the Library`}
                  className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-100">
                  <span className="truncate text-left font-medium" dir="auto">{project.name}</span>
                  <span className="shrink-0 text-slate-600 tabular-nums">{plural(count, 'link', 'links')}</span>
                  <span aria-hidden="true" className="col-span-2 mt-1 h-1 rounded-full bg-slate-100">
                    <span className="block h-full rounded-full bg-blue-300" style={{ width: `${Math.max(3, Math.round(count / busiest * 100))}%` }} />
                  </span>
                </a>
              </li>)}
            </ul>
            : <div className="mt-3"><EmptyState title="All caught up">Park some tabs from the sidebar and they will show up here.</EmptyState></div>}
        </Panel>

        <div className="grid min-w-0 grid-cols-1 gap-4">
          <Panel id="home-recent" title="Recently parked">
            {sessions.length
              ? <ul className="mt-1 divide-y divide-slate-100">
                {sessions.map(session => <li key={session.id} className="py-2 text-sm">
                  <span className="block truncate text-left font-medium" dir="auto">{session.label}{!session.named && session.linkCount > 1 ? ` + ${session.linkCount - 1} more` : ''}</span>
                  <span className="block truncate text-xs text-slate-600">{session.projectName} · {plural(session.linkCount, 'link', 'links')} · {describeAgo(session.createdAt, new Date())}</span>
                </li>)}
              </ul>
              : <p className="mt-2 text-sm text-slate-600">Nothing parked yet.</p>}
          </Panel>
          {backup && <Panel id="home-backups" title="Backups">
            <p className="mt-1 text-sm text-slate-700">{backupLine(backup)}</p>
            {backup.problem && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{backup.problem === 'space' ? 'The last automatic backup did not fit in the space Chrome allows.' : 'The last automatic backup could not be made.'}</p>}
            <a href="#settings/data" className={buttonClass('secondary', 'mt-3')}>{backup.enabled ? 'Backup settings' : 'Turn on automatic backups'}</a>
          </Panel>}
        </div>
      </div>
    </>}
  </div>;
}

function backupLine(backup: BackupStatus) {
  if (!backup.enabled) return 'Automatic backups are off. Turn them on so a mistake never costs you your library.';
  return backup.lastAt ? `Last automatic backup: ${describeAgo(backup.lastAt, new Date())}.` : 'Automatic backups are on, but none has been made yet.';
}
