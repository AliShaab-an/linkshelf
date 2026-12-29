import { useEffect, useState } from 'react';
import { Icon } from '@/entrypoints/sidepanel/components/ui/Icon';
import { buttonClass } from '@/entrypoints/sidepanel/components/ui/styles';
import { getDomain, isEligibleUrl } from '@/domain/url';
import { ActiveTabCard } from './components/ActiveTabCard';
import { ParkCurrentTabForm } from './components/ParkCurrentTabForm';
import { ParkManyButton } from './components/ParkManyButton';
import { openManager } from '@/messaging/contracts';
import { useInterfaceTheme } from '../sidepanel/use-interface-theme';

interface ActiveTab {
  id: number;
  title: string;
  domain: string;
  faviconUrl?: string;
  isEligible: boolean;
}

interface ChromeSidePanelApi {
  open(options: { windowId: number }): Promise<void>;
}

function getChromeSidePanelApi(): ChromeSidePanelApi | undefined {
  const chromeGlobal = globalThis as typeof globalThis & {
    chrome?: { sidePanel?: ChromeSidePanelApi };
  };
  return chromeGlobal.chrome?.sidePanel;
}

function App() {
  useInterfaceTheme();
  const [activeTab, setActiveTab] = useState<ActiveTab | null>(null);
  const [windowId, setWindowId] = useState<number>();
  const [isLoading, setIsLoading] = useState(true);
  const [openingSidebar, setOpeningSidebar] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarError, setSidebarError] = useState<string | null>(null);
  const [shortcut, setShortcut] = useState('');

  useEffect(() => {
    // The person may have changed or removed the shortcut, so show what Chrome has now.
    void browser.commands?.getAll()
      .then(commands => setShortcut(commands.find(command => command.name === 'park-current-tab')?.shortcut ?? ''))
      .catch(() => undefined);
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => {
        setWindowId(tab?.windowId);
        if (tab?.id === undefined || !tab.url) {
          throw new Error('Chrome did not return an active tab.');
        }
        setActiveTab({
          id: tab.id,
          title: tab.title || 'Untitled tab',
          domain: getDomain(tab.url),
          // Chrome's own pages use internal icon addresses; only web ones can be shown.
          ...(/^https?:/.test(tab.favIconUrl ?? '') ? { faviconUrl: tab.favIconUrl } : {}),
          isEligible: isEligibleUrl(tab.url),
        });
      })
      .catch(() => setError('LinkShelf could not read this tab.'))
      .finally(() => setIsLoading(false));
  }, []);

  async function openSidePanel() {
    if (openingSidebar) return;
    setOpeningSidebar(true);
    setSidebarError(null);
    try {
      const sidePanel = getChromeSidePanelApi();
      if (!sidePanel) {
        throw new Error('The Side Panel API is not available in this browser.');
      }
      if (windowId === undefined) throw new Error('Chrome could not identify this window.');
      await sidePanel.open({ windowId });
      window.close();
    } catch (caughtError) {
      setSidebarError(
        caughtError instanceof Error
          ? caughtError.message
          : 'LinkShelf could not open the side panel.',
      );
    } finally { setOpeningSidebar(false); }
  }

  async function showManager() {
    setSidebarError(null);
    try {
      const response = await openManager('home', windowId);
      if (!response.success) throw new Error(response.error.message);
      window.close();
    } catch (caughtError) {
      setSidebarError(caughtError instanceof Error ? caughtError.message : 'LinkShelf could not open the Manager.');
    }
  }

  return (
    <main className="box-border w-[360px] max-w-full bg-slate-50 p-3.5 font-sans text-slate-900">
      <header className="mb-3 flex items-center gap-2.5">
        <img src="/icon/48.png" alt="" className="size-7 rounded-lg" />
        <h1 className="text-base font-bold">Park this tab</h1>
      </header>

      {isLoading && <p role="status" className="text-sm text-slate-600">Reading current tab…</p>}
      {error && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-800" role="alert">{error}</p>}

      {activeTab && (
        <>
          <ActiveTabCard
            title={activeTab.title}
            domain={activeTab.domain}
            faviconUrl={activeTab.faviconUrl}
            isEligible={activeTab.isEligible}
          />
          {activeTab.isEligible && <ParkCurrentTabForm tabId={activeTab.id} />}
        </>
      )}
      {activeTab && <ParkManyButton tabId={activeTab.id} />}
      {windowId !== undefined && <>
        <div className="mt-2 grid grid-cols-2 gap-1.5 border-t border-slate-200 pt-2">
          <button type="button" className={buttonClass('ghost')}
            disabled={openingSidebar} onClick={() => void openSidePanel()}>
            <Icon name="sidebar" className="size-4" />{openingSidebar ? 'Opening sidebar…' : 'Open sidebar'}
          </button>
          <button type="button" className={buttonClass('ghost')} onClick={() => void showManager()}>
            <Icon name="manage" className="size-4" />Open Manager
          </button>
        </div>
        {shortcut && activeTab?.isEligible && <p className="mt-1.5 text-center text-xs text-slate-600">
          <kbd className="font-sans font-semibold text-slate-800">{shortcut}</kbd> parks a tab without opening this
        </p>}
        {sidebarError && <p className="mt-1 text-sm text-red-800" role="alert">{sidebarError}</p>}
      </>}
    </main>
  );
}

export default App;
