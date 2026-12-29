import type { QuickParkScope } from '@/features/parking/quick-park';

/** What a menu item does. `park` names the tabs; `tab` is the one the menu was opened on. */
export type MenuAction =
  | { kind: 'park'; scope: 'tab' | QuickParkScope }
  | { kind: 'save-link' }
  | { kind: 'sidebar' }
  | { kind: 'manager' }
  | { kind: 'settings' };

type MenuContext = 'page' | 'selection' | 'link' | 'image' | 'video' | 'audio' | 'editable' | 'action';

interface MenuItem {
  id: string;
  title: string;
  contexts: MenuContext[];
  action: MenuAction;
}

const PAGE: MenuContext[] = ['page', 'selection', 'link', 'image', 'video', 'audio', 'editable'];

const pageItems: MenuItem[] = [
  { id: 'page-save-link', title: 'Save this link without opening it', contexts: ['link'], action: { kind: 'save-link' } },
  { id: 'page-park-tab', title: 'Park this tab', contexts: PAGE, action: { kind: 'park', scope: 'tab' } },
  { id: 'page-park-window', title: 'Park all tabs in this window', contexts: PAGE, action: { kind: 'park', scope: 'window' } },
  { id: 'page-park-others', title: 'Park all tabs except this one', contexts: PAGE, action: { kind: 'park', scope: 'others' } },
  { id: 'page-park-left', title: 'Park tabs to the left', contexts: PAGE, action: { kind: 'park', scope: 'left' } },
  { id: 'page-park-right', title: 'Park tabs to the right', contexts: PAGE, action: { kind: 'park', scope: 'right' } },
  { id: 'page-manager', title: 'Open the Manager', contexts: PAGE, action: { kind: 'manager' } },
];

/** Always present, so every action stays reachable whatever a click on the icon does. Chrome shows six at most. */
const toolbarItems: MenuItem[] = [
  { id: 'icon-park-tab', title: 'Park this tab', contexts: ['action'], action: { kind: 'park', scope: 'tab' } },
  { id: 'icon-park-window', title: 'Park all tabs in this window', contexts: ['action'], action: { kind: 'park', scope: 'window' } },
  { id: 'icon-sidebar', title: 'Open the sidebar', contexts: ['action'], action: { kind: 'sidebar' } },
  { id: 'icon-manager', title: 'Open the Manager', contexts: ['action'], action: { kind: 'manager' } },
  { id: 'icon-settings', title: 'LinkShelf settings', contexts: ['action'], action: { kind: 'settings' } },
];

export const menuItems = (pageMenu: boolean): MenuItem[] => pageMenu ? [...toolbarItems, ...pageItems] : toolbarItems;

export function menuAction(id: string | number): MenuAction | undefined {
  return [...toolbarItems, ...pageItems].find(item => item.id === id)?.action;
}

export interface ContextMenusApi {
  removeAll(): Promise<void>;
  create(item: { id: string; title: string; contexts: MenuContext[] }): unknown;
}

/** Replaces the whole menu. Calls run one after another: two at once would create the same ids twice. */
export function createMenuInstaller(menus: ContextMenusApi) {
  let tail: Promise<void> = Promise.resolve();
  return (pageMenu: boolean) => {
    tail = tail.catch(() => undefined).then(async () => {
      await menus.removeAll();
      for (const { id, title, contexts } of menuItems(pageMenu)) menus.create({ id, title, contexts });
    });
    return tail;
  };
}
