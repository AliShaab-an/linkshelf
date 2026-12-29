import { useEffect, useState } from 'react';
import { buttonClass } from '@/entrypoints/sidepanel/components/ui/styles';
import { getCurrentWindowTabs, quickPark } from '@/messaging/contracts';

/** Parks the whole window, or only the tabs selected in the tab bar, into the default project. */
export function ParkManyButton({ tabId }: { tabId: number }) {
  const [target, setTarget] = useState<{ count: number; selected: boolean }>();
  const [working, setWorking] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean }>();

  useEffect(() => {
    let current = true;
    void Promise.all([getCurrentWindowTabs(), browser.tabs.query({ highlighted: true, currentWindow: true })]).then(([response, highlighted]) => {
      if (!current || !response.success) return;
      const eligible = new Set(response.tabs.filter(tab => tab.status === 'eligible').map(tab => tab.id));
      const selected = highlighted.length > 1;
      setTarget({ selected, count: selected ? highlighted.filter(tab => tab.id !== undefined && eligible.has(tab.id)).length : eligible.size });
    }).catch(() => undefined); // The rest of the popup works without this button.
    return () => { current = false; };
  }, []);

  async function park() {
    if (working) return;
    setWorking(true);
    setResult(undefined);
    try {
      // The popup may close with its tab; the worker finishes and shows a notification with Undo.
      const response = await quickPark('selection', tabId);
      setResult(response.success ? { text: `${response.title}. ${response.message}`, failed: false } : { text: response.error.message, failed: true });
      if (response.success) setTarget(undefined);
    } catch {
      setResult({ text: 'LinkShelf could not confirm the result. Check Saved and your open tabs.', failed: true });
    } finally { setWorking(false); }
  }

  return <>
    {target && target.count > 1 && <button type="button" className={buttonClass('secondary', 'mt-2 min-h-11 w-full')} disabled={working} onClick={() => void park()}>
      {working ? 'Parking tabs…' : target.selected ? `Park ${target.count} selected tabs` : `Park all ${target.count} tabs in this window`}
    </button>}
    {result && <p role={result.failed ? 'alert' : 'status'} className={`mt-2 rounded-lg p-2.5 text-sm wrap-anywhere ${result.failed ? 'bg-red-50 text-red-800' : 'bg-emerald-50 text-emerald-800'}`}>{result.text}</p>}
  </>;
}
