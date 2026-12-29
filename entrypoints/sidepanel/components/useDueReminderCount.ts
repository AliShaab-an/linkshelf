import { useEffect, useState } from 'react';
import { getDueReminderLinks } from '@/messaging/contracts';

const REFRESH_DELAY_MS = 200;

/** Runs `refresh` shortly after LinkShelf's saved data changes, once for a burst of writes. */
export function onLibraryChange(refresh: () => void): () => void {
  let timeout: ReturnType<typeof setTimeout>;
  const changed: Parameters<typeof browser.storage.onChanged.addListener>[0] = (changes, area) => {
    if (area !== 'local' || !Object.hasOwn(changes, 'linkshelfDatabase')) return;
    clearTimeout(timeout);
    timeout = setTimeout(refresh, REFRESH_DELAY_MS);
  };
  browser.storage.onChanged.addListener(changed);
  return () => {
    clearTimeout(timeout);
    browser.storage.onChanged.removeListener(changed);
  };
}

/** How many reminders are due now, kept current while the sidebar or Manager stays open. */
export function useDueReminderCount(): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let version = 0;
    const load = () => {
      const request = ++version;
      void getDueReminderLinks()
        .then(response => { if (request === version && response.success) setCount(response.links.length); })
        .catch(() => undefined); // The badge is a hint; Today itself reports problems.
    };
    load();
    const stop = onLibraryChange(load);
    return () => { version++; stop(); };
  }, []);
  return count;
}
