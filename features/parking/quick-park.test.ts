import { describe, expect, it, vi } from 'vitest';
import type { ParkSelectedTabsResponse } from '@/messaging/contracts';
import {
  describeQuickPark, executeQuickPark, sessionsFromUndoNotification, tabsForScope, undoNotificationId,
  type QuickParkScope, type QuickParkTab,
} from './quick-park';

const tab = (id: number, extra: Partial<QuickParkTab> = {}): QuickParkTab => ({ id, url: `https://example.com/${id}`, windowId: 1, index: id, pinned: false, ...extra });
const tabs = [
  tab(0, { pinned: true }), tab(1), tab(2, { highlighted: true }), tab(3), tab(4, { url: 'chrome://settings' }),
  tab(5, { windowId: 2, index: 0 }), tab(6, { windowId: 3, index: 0, incognito: true }),
];
const anchor = tabs[2];
const ids = (scope: QuickParkScope, includePinned = false, from = tabs) =>
  [...tabsForScope(from, anchor, scope, includePinned).values()].map(list => list.map(item => item.id));

const parked = (tabIds: number[]): ParkSelectedTabsResponse =>
  ({ success: true, saved: true, sessionId: `s${tabIds[0]}`, linkIds: tabIds.map(String), closedTabIds: tabIds, failedToCloseTabIds: [] });
const dependencies = (from = tabs) => ({
  queryTabs: async () => from,
  includePinned: false,
  park: vi.fn(async (tabIds: number[]) => parked(tabIds)),
  keepWindowOpen: vi.fn(async () => undefined),
});

describe('tabsForScope', () => {
  it('chooses the tabs each action names, without pinned tabs or Chrome pages', () => {
    expect(ids('window')).toEqual([[1, 2, 3]]);
    expect(ids('others')).toEqual([[1, 3]]);
    expect(ids('left')).toEqual([[1]]);
    expect(ids('right')).toEqual([[3]]);
    expect(ids('left', true)).toEqual([[0, 1]]);
  });

  it('keeps windows apart and never reaches into incognito windows', () => {
    expect(ids('all-windows')).toEqual([[1, 2, 3], [5]]);
  });

  it('uses the tabs selected in the tab bar, or the whole window when only one is', () => {
    expect(ids('selection')).toEqual([[1, 2, 3]]);
    expect(ids('selection', false, tabs.map(item => item.id === 3 ? { ...item, highlighted: true } : item))).toEqual([[2, 3]]);
  });
});

describe('executeQuickPark', () => {
  it('saves one session per window and adds up the results', async () => {
    const deps = dependencies();
    await expect(executeQuickPark('all-windows', anchor, deps)).resolves.toEqual({ saved: 4, skipped: 0, stillOpen: 0, sessionIds: ['s1', 's5'] });
    expect(deps.keepWindowOpen).not.toHaveBeenCalled();
  });

  it('opens something first when every tab in the window would close', async () => {
    const deps = dependencies([tab(1), tab(2)]);
    const order: string[] = [];
    deps.keepWindowOpen.mockImplementation(async () => { order.push('open'); return undefined; });
    deps.park.mockImplementation(async tabIds => { order.push('park'); return parked(tabIds); });
    await executeQuickPark('window', tab(1), deps);
    expect(order).toEqual(['open', 'park']);
  });

  it('carries on after a window fails and reports it', async () => {
    const deps = dependencies();
    deps.park.mockResolvedValueOnce({ success: false, saved: false, closedTabIds: [], error: { code: 'STORAGE_FAILED', message: 'Could not save.' } });
    const outcome = await executeQuickPark('all-windows', anchor, deps);
    expect(outcome).toMatchObject({ saved: 1, error: 'Could not save.' });
    expect(describeQuickPark(outcome, 'Inbox').message).toContain('Some tabs were not parked');
  });
});

describe('describeQuickPark', () => {
  it('says what was saved, skipped and left open', () => {
    expect(describeQuickPark({ saved: 3, skipped: 1, stillOpen: 1, sessionIds: ['a'] }, 'Trip')).toEqual({
      title: 'Parked 3 tabs',
      message: 'Saved to Trip. 1 tab already saved. 1 tab left open because Chrome could not confirm closing.',
    });
    expect(describeQuickPark({ saved: 0, skipped: 0, stillOpen: 0, sessionIds: [] }, 'Trip').title).toBe('No tabs to park');
  });
});

describe('undo notifications', () => {
  it('remembers a bounded number of sessions', () => {
    expect(sessionsFromUndoNotification(undoNotificationId(['a', 'b'])!)).toEqual(['a', 'b']);
    expect(undoNotificationId([])).toBeUndefined();
    expect(undoNotificationId(Array.from({ length: 11 }, String))).toBeUndefined();
    expect(sessionsFromUndoNotification('linkshelf-command-1')).toEqual([]);
  });
});
