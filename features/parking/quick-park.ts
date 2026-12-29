import type { ParkSelectedTabsResponse } from '@/messaging/contracts';
import { isEligibleUrl } from '@/domain/url';

/**
 * Which tabs one click, shortcut or menu item parks. `selection` means the tabs selected in the tab
 * bar, or the whole window when only the current tab is.
 */
export const QUICK_PARK_SCOPES = ['selection', 'window', 'others', 'left', 'right', 'all-windows'] as const;
export type QuickParkScope = (typeof QUICK_PARK_SCOPES)[number];

export interface QuickParkTab {
  id?: number;
  url?: string;
  windowId: number;
  index: number;
  pinned: boolean;
  highlighted?: boolean;
  incognito?: boolean;
}

/** The tab the person acted from. */
export type QuickParkAnchor = Pick<QuickParkTab, 'id' | 'windowId' | 'index' | 'incognito'>;

export interface QuickParkOutcome {
  saved: number;
  skipped: number;
  /** Tabs LinkShelf saved but left open, for example because the page changed. */
  stillOpen: number;
  sessionIds: string[];
  error?: string;
}

/** The parkable tabs in this scope, one list per window. Pinned tabs stay unless allowed. */
export function tabsForScope<Tab extends QuickParkTab>(tabs: readonly Tab[], anchor: QuickParkAnchor, scope: QuickParkScope, includePinned: boolean): Map<number, Tab[]> {
  const sameWindow = tabs.filter(tab => tab.windowId === anchor.windowId);
  const selected = sameWindow.filter(tab => tab.highlighted);
  const choose: Record<QuickParkScope, () => Tab[]> = {
    selection: () => selected.length > 1 ? selected : sameWindow,
    window: () => sameWindow,
    others: () => sameWindow.filter(tab => tab.id !== anchor.id),
    left: () => sameWindow.filter(tab => tab.index < anchor.index),
    right: () => sameWindow.filter(tab => tab.index > anchor.index),
    // Incognito windows are never swept up from a normal one, or the other way round.
    'all-windows': () => tabs.filter(tab => Boolean(tab.incognito) === Boolean(anchor.incognito)),
  };
  const byWindow = new Map<number, Tab[]>();
  for (const tab of choose[scope]()) {
    if (tab.id === undefined || !tab.url || !isEligibleUrl(tab.url) || (tab.pinned && !includePinned)) continue;
    byWindow.set(tab.windowId, [...(byWindow.get(tab.windowId) ?? []), tab]);
  }
  return byWindow;
}

export interface QuickParkDependencies {
  /** Every tab in normal browser windows. */
  queryTabs(): Promise<QuickParkTab[]>;
  includePinned: boolean;
  /** Parks one window's tabs as one session. */
  park(tabIds: number[]): Promise<ParkSelectedTabsResponse>;
  /** Closing a window's last tab closes the window, and with it perhaps Chrome, so something is opened first. */
  keepWindowOpen(windowId: number): Promise<void>;
}

/** Parks each window's tabs as a session of its own. A window that fails keeps its tabs; the others still go ahead. */
export async function executeQuickPark(scope: QuickParkScope, anchor: QuickParkAnchor, dependencies: QuickParkDependencies): Promise<QuickParkOutcome> {
  const tabs = await dependencies.queryTabs();
  const byWindow = tabsForScope(tabs, anchor, scope, dependencies.includePinned);
  const outcome: QuickParkOutcome = { saved: 0, skipped: 0, stillOpen: 0, sessionIds: [] };

  const here = byWindow.get(anchor.windowId);
  if (here && here.length === tabs.filter(tab => tab.windowId === anchor.windowId).length) {
    await dependencies.keepWindowOpen(anchor.windowId);
  }

  for (const windowTabs of byWindow.values()) {
    const response = await dependencies.park(windowTabs.map(tab => tab.id!));
    if (!response.success) {
      outcome.error ??= response.error.message;
      continue;
    }
    outcome.saved += response.linkIds.length;
    outcome.skipped += response.skippedDuplicateTabIds?.length ?? 0;
    outcome.stillOpen += response.failedToCloseTabIds.length;
    if (response.sessionId) outcome.sessionIds.push(response.sessionId);
  }
  return outcome;
}

const tabCount = (count: number) => `${count} ${count === 1 ? 'tab' : 'tabs'}`;

/** What happened, in words: always the real counts, never more than was confirmed. */
export function describeQuickPark(outcome: QuickParkOutcome, projectName: string): { title: string; message: string } {
  const { saved, skipped, stillOpen, error } = outcome;
  if (!saved && !skipped) {
    return error
      ? { title: 'LinkShelf could not park these tabs', message: error }
      : { title: 'No tabs to park', message: 'Pinned tabs and Chrome’s own pages stay open.' };
  }
  return {
    title: saved ? `Parked ${tabCount(saved)}` : 'Nothing new to save',
    message: [
      saved ? `Saved to ${projectName}.` : '',
      skipped ? `${tabCount(skipped)} already saved.` : '',
      stillOpen ? `${tabCount(stillOpen)} left open because Chrome could not confirm closing.` : '',
      error ? `Some tabs were not parked: ${error}` : '',
    ].filter(Boolean).join(' '),
  };
}

const UNDO_PREFIX = 'linkshelf-parked:';
/** Chrome limits notification ids to 500 characters. */
const MAX_UNDO_SESSIONS = 10;

/** A notification id that remembers which sessions its Undo button opens again; undefined when there are none, or too many. */
export function undoNotificationId(sessionIds: readonly string[]): string | undefined {
  return sessionIds.length > 0 && sessionIds.length <= MAX_UNDO_SESSIONS ? `${UNDO_PREFIX}${sessionIds.join(',')}` : undefined;
}

export function sessionsFromUndoNotification(notificationId: string): string[] {
  return notificationId.startsWith(UNDO_PREFIX) ? notificationId.slice(UNDO_PREFIX.length).split(',').filter(Boolean) : [];
}
