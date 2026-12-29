import { getDomain, isEligibleUrl } from '@/domain/url';
import type { WindowTabCandidate, WindowTabStatus } from '@/messaging/contracts';

export interface WindowTabSnapshot {
  id?: number;
  title?: string;
  url?: string;
  index: number;
  active: boolean;
  pinned: boolean;
  favIconUrl?: string;
}

function getTabStatus(tab: WindowTabSnapshot, includePinned: boolean): {
  status: WindowTabStatus;
  reason?: string;
} {
  if (!tab.url || !isEligibleUrl(tab.url)) {
    return {
      status: 'restricted',
      reason: 'Chrome does not allow this page to be parked.',
    };
  }

  if (tab.pinned && !includePinned) {
    return {
      status: 'pinned',
      reason: 'Pinned tabs stay open. You can change this in Settings.',
    };
  }

  return { status: 'eligible' };
}

export function classifyWindowTabs(
  tabs: WindowTabSnapshot[],
  includePinned = false,
): WindowTabCandidate[] {
  return tabs
    .filter((tab): tab is WindowTabSnapshot & { id: number } => tab.id !== undefined)
    .map((tab) => {
      const url = tab.url ?? '';

      return {
        id: tab.id,
        title: tab.title || 'Untitled tab',
        url,
        domain: isEligibleUrl(url) ? getDomain(url) : 'Restricted page',
        index: tab.index,
        active: tab.active,
        pinned: tab.pinned,
        // Only web addresses, as when the tab is saved; Chrome's own pages use internal ones.
        ...(/^https?:/.test(tab.favIconUrl ?? '') ? { faviconUrl: tab.favIconUrl } : {}),
        ...getTabStatus(tab, includePinned),
      };
    })
    .sort((first, second) => first.index - second.index);
}
