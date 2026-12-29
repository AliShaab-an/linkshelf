import { useSyncExternalStore } from 'react';
import { BEHAVIOR_STORAGE_KEY, DEFAULT_BEHAVIOR, parseBehavior, type Behavior } from '@/domain/behavior';

// One copy for the whole page: every link card reads it, so they must not each listen to storage.
let current = DEFAULT_BEHAVIOR;
let following = false;
const listeners = new Set<() => void>();

function adopt(value: unknown) {
  current = parseBehavior(value);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!following) {
    following = true;
    browser.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && Object.hasOwn(changes, BEHAVIOR_STORAGE_KEY)) adopt(changes[BEHAVIOR_STORAGE_KEY].newValue);
    });
    void browser.storage.local.get(BEHAVIOR_STORAGE_KEY)
      .then(stored => adopt(stored[BEHAVIOR_STORAGE_KEY]))
      .catch(() => undefined); // The defaults stay in use.
  }
  return () => { listeners.delete(listener); };
}

/** This browser's preferences, kept current in every open LinkShelf page. */
export function useBehavior(): Behavior {
  return useSyncExternalStore(subscribe, () => current, () => DEFAULT_BEHAVIOR);
}

/** Shows the change at once; if it cannot be saved, the page goes back to what is stored. */
export async function changeBehavior(patch: Partial<Behavior>): Promise<void> {
  adopt({ ...current, ...patch });
  await navigator.locks.request(BEHAVIOR_STORAGE_KEY, async () => {
    const stored = parseBehavior((await browser.storage.local.get(BEHAVIOR_STORAGE_KEY))[BEHAVIOR_STORAGE_KEY]);
    try {
      await browser.storage.local.set({ [BEHAVIOR_STORAGE_KEY]: { ...stored, ...patch } });
    } catch (error) {
      adopt(stored);
      throw error;
    }
  });
}
