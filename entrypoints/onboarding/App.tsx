import { useState } from 'react';
import { ACCOUNT_API_BASE_URL } from '@/features/account/account-config';
import { buttonClass } from '../sidepanel/components/ui/styles';

interface ChromeSidePanelApi {
  open(options: { windowId: number }): Promise<void>;
}

export default function App() {
  const [error, setError] = useState<string | null>(null);

  async function begin() {
    try {
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      const chromeApi = globalThis as typeof globalThis & { chrome?: { sidePanel?: ChromeSidePanelApi } };
      if (tab?.windowId === undefined || !chromeApi.chrome?.sidePanel) {
        throw new Error('Click the LinkShelf toolbar icon to begin.');
      }
      await chromeApi.chrome.sidePanel.open({ windowId: tab.windowId });
      window.close();
    } catch (caughtError) {
      setError(caughtError instanceof Error ? caughtError.message : 'LinkShelf could not open the side panel.');
    }
  }

  return (
    <main className="min-h-screen bg-slate-50 px-5 py-10 font-sans text-slate-900">
      <div className="mx-auto max-w-2xl">
        <img src="/icon/96.png" alt="" className="size-12 rounded-xl" />
        <h1 className="mt-4 text-3xl font-bold tracking-tight">Save every link for the right amount of time.</h1>
        <p className="mt-3 text-lg text-slate-600">Park tabs temporarily, return to them with context, and keep only the resources that deserve a permanent bookmark.</p>

        <section className="mt-8 rounded-2xl border border-blue-200 bg-blue-50 p-5">
          <h2 className="text-lg font-bold">Before you begin</h2>
          <p className="mt-2 text-sm leading-6 text-slate-700">When you choose to park a tab, LinkShelf saves its title, URL, project, optional note, and reminder. Unified search reads your Chrome bookmark titles and URLs. This information is used only to provide LinkShelf’s tab parking, search, restoration, bookmark, and reminder features.</p>
          <p className="mt-3 text-sm font-semibold leading-6 text-blue-900">{ACCOUNT_API_BASE_URL
            ? 'Your LinkShelf data stays in Chrome storage on this device. No account is needed. If you choose to sign in and turn on a Premium feature such as sync, cloud backup, or sharing, that feature sends data to the LinkShelf server.'
            : 'Your LinkShelf data stays in Chrome storage on this device. No account is needed and nothing is sent to a server.'} LinkShelf has no analytics or advertising, and it does not inject scripts into webpages.</p>
        </section>

        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold">Why Chrome asks for permissions</h2>
          <dl className="mt-4 space-y-4 text-sm">
            <div><dt className="font-semibold">Tabs</dt><dd className="mt-1 text-slate-600">Read the tabs you select, then close them only after they are safely stored; restore them later.</dd></div>
            <div><dt className="font-semibold">Bookmarks</dt><dd className="mt-1 text-slate-600">Search native bookmarks and convert a parked link into a bookmark you explicitly request.</dd></div>
            <div><dt className="font-semibold">Storage</dt><dd className="mt-1 text-slate-600">Keep projects, links, notes, reminders, and settings locally.</dd></div>
            <div><dt className="font-semibold">Alarms and notifications</dt><dd className="mt-1 text-slate-600">Schedule reminders you create and display them at the requested time.</dd></div>
            <div><dt className="font-semibold">Right-click menu</dt><dd className="mt-1 text-slate-600">Park tabs or save a link from any page. You can turn this menu off in Settings.</dd></div>
          </dl>
        </section>

        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold">Three quick ways to use it</h2>
          <ul className="mt-3 list-disc space-y-2 ps-5 text-sm text-slate-600">
            <li><strong className="text-slate-900">Click the icon</strong> to park this tab or the whole window. In Settings you can make one click park everything, open the sidebar, or open the Manager.</li>
            <li><strong className="text-slate-900">Right-click a page</strong> to park the other tabs, or a link to save it without opening it. Parked by mistake? The notification has Undo.</li>
            <li><strong className="text-slate-900">Type <kbd className="font-sans">ls</kbd> in the address bar</strong>, press Space, and find any saved link.</li>
          </ul>
        </section>

        {error && <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800" role="alert">{error}</p>}
        <button type="button" className={buttonClass('primary', 'mt-6 min-h-12 w-full text-base')} onClick={() => void begin()}>I understand — open LinkShelf</button>
        <p className="mt-3 text-center text-xs text-slate-500">You control every save, restore, bookmark, archive, removal, export, and import.</p>
      </div>
    </main>
  );
}
