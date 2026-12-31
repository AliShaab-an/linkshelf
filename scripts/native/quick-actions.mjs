// One-click parking, Undo, menus, address bar search and the settings behind them, in real Chrome.
// Chrome's own menus and toolbar cannot be clicked from a test, so their events are sent to the worker instead.
import assert from 'node:assert/strict';
import path from 'node:path';
import { createHarness, navigateSidebar, poll } from './harness.mjs';

const h = await createHarness();
const { page } = h;
const checks = [];
const worker = () => h.worker();
const setBehavior = async patch => {
  await page.evaluate(async patch => {
    const { linkshelfBehavior = {} } = await chrome.storage.local.get('linkshelfBehavior');
    await chrome.storage.local.set({ linkshelfBehavior: { ...linkshelfBehavior, ...patch } });
  }, patch);
};
const openUrls = () => page.evaluate(async () => (await chrome.tabs.query({})).map(tab => tab.url || tab.pendingUrl));
const getTab = id => page.evaluate(id => chrome.tabs.get(id), id);
const parked = async () => (await h.raw()).links.filter(link => link.status === 'parked');
const menu = (menuItemId, tab, extra = {}) => worker().evaluate(({ info, tab }) => chrome.contextMenus.onClicked.dispatch(info, tab), { info: { menuItemId, ...extra }, tab });
const notifications = () => page.evaluate(() => chrome.notifications.getAll());

try {
  // The toolbar icon: Chrome keeps the popup and sidebar behaviour that LinkShelf sets.
  const popupAddress = () => page.evaluate(() => chrome.action.getPopup({}));
  const opensPanel = () => page.evaluate(async () => (await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick);
  await poll(popupAddress, value => value.endsWith('/popup.html'), 'popup by default');
  await setBehavior({ toolbarAction: 'sidebar' });
  await poll(popupAddress, value => value === '', 'no popup when the icon opens the sidebar');
  await poll(opensPanel, Boolean, 'Chrome opens the sidebar from the icon');
  await setBehavior({ toolbarAction: 'park-window' });
  await poll(opensPanel, value => !value, 'the icon no longer opens the sidebar');
  const keys = Object.fromEntries((await page.evaluate(() => chrome.commands.getAll())).map(command => [command.name, command.shortcut]));
  for (const name of ['park-current-tab', 'toggle-side-panel', 'open-search', 'open-today']) assert.ok(keys[name], `Chrome accepted the shortcut for ${name}`);
  checks.push('The toolbar icon follows its setting');

  // Park everything except one tab, then undo from the notification.
  const [first, second, third] = [await h.tab('quick-one'), await h.tab('quick-two'), await h.tab('quick-three')];
  await menu('page-park-others', await getTab(second.id));
  await poll(async () => (await parked()).length, count => count === 2, 'the other tabs parked');
  assert.deepEqual((await parked()).map(link => link.url).sort(), [first.url, third.url].sort());
  await poll(openUrls, urls => !urls.includes(first.url) && !urls.includes(third.url) && urls.includes(second.url), 'only the other tabs closed');
  assert.equal((await h.raw()).sessions.length, 1, 'one session holds them');
  const undoId = await poll(async () => Object.keys(await notifications()).find(id => id.startsWith('linkshelf-parked:')), Boolean, 'a notification offers Undo');
  await worker().evaluate(id => chrome.notifications.onButtonClicked.dispatch(id, 0), undoId);
  await poll(openUrls, urls => urls.includes(first.url) && urls.includes(third.url), 'Undo opened the tabs again');
  await poll(async () => (await parked()).length, count => count === 0, 'and took them off the list');
  checks.push('Park all tabs except this one, and Undo');

  // Left and right follow the tab's place; the toolbar click parks only the tabs selected in the tab bar.
  // A tab that Undo just reopened has no address until it starts loading, so wait for it.
  const urlOf = label => poll(() => page.evaluate(async label => (await chrome.tabs.query({})).find(tab => tab.url?.endsWith(`/${label}`)), label), Boolean, `the ${label} tab is open`);
  await worker().evaluate(async ids => { for (const [index, id] of ids.entries()) await chrome.tabs.move(id, { index: index + 1 }); },
    [(await urlOf('quick-one')).id, (await urlOf('quick-two')).id, (await urlOf('quick-three')).id]);
  await menu('page-park-right', await urlOf('quick-two'));
  await poll(async () => (await parked()).map(link => link.title), titles => titles.length === 1 && titles[0].includes('quick-three'), 'only the tab on the right parked');
  const four = await h.tab('quick-four');
  await worker().evaluate(async ids => {
    const tabs = await Promise.all(ids.map(id => chrome.tabs.get(id)));
    await chrome.tabs.highlight({ windowId: tabs[0].windowId, tabs: tabs.map(tab => tab.index) });
    chrome.action.onClicked.dispatch(await chrome.tabs.get(ids[0]));
  }, [(await urlOf('quick-one')).id, four.id]);
  await poll(async () => (await parked()).length, count => count === 3, 'the two selected tabs parked');
  await poll(openUrls, urls => urls.some(url => url?.endsWith('/quick-two')), 'an unselected tab stays');
  checks.push('Tabs to the right, and tabs selected in the tab bar');

  // Pinned tabs stay unless allowed, and come back pinned.
  const pinned = await h.tab('quick-pinned');
  await worker().evaluate(id => chrome.tabs.update(id, { pinned: true }), pinned.id);
  await menu('icon-park-window', await getTab(pinned.id));
  await poll(async () => (await parked()).length, count => count === 4, 'the window parked without its pinned tab');
  assert.ok((await openUrls()).includes(pinned.url));
  await h.ok({ type: 'PATCH_SETTINGS', payload: { includePinnedTabsByDefault: true } });
  await menu('icon-park-window', await getTab(pinned.id));
  const pinnedLink = await poll(async () => (await parked()).find(link => link.url === pinned.url), Boolean, 'pinned tab parked once allowed');
  assert.equal(pinnedLink.pinnedBeforeParking, true);
  await setBehavior({ openLink: 'stay' });
  await h.ok({ type: 'RESTORE_LINK', payload: { linkId: pinnedLink.id } });
  const back = await poll(() => urlOf('quick-pinned'), Boolean, 'pinned link restored');
  assert.equal(back.pinned, true);
  assert.equal(back.active, false, 'opened behind the current tab');
  checks.push('Pinned tabs are protected by default, and restored pinned and in the background when chosen');

  // Saving a link without opening it, and never twice.
  const tabsBefore = (await openUrls()).length;
  const linkUrl = 'https://www.example.com/articles/42?from=menu';
  const saveLink = async () => menu('page-save-link', await urlOf('quick-pinned'), { linkUrl });
  await saveLink();
  const saved = await poll(async () => (await parked()).find(link => link.url === linkUrl), Boolean, 'link saved from a page');
  assert.equal(saved.title, 'example.com/articles/42?from=menu');
  const count = (await parked()).length;
  await saveLink();
  await poll(async () => Object.keys(await notifications()).length, value => value > 0, 'told that it is already saved');
  assert.equal((await parked()).length, count);
  assert.equal((await openUrls()).length, tabsBefore);
  checks.push('Save a link from a page without opening it, once');

  // A session opens in a window of its own, without a leftover blank tab.
  const session = (await h.raw()).links.find(link => link.url.endsWith('/quick-four')).sessionId;
  const windowsBefore = await page.evaluate(async () => (await chrome.windows.getAll()).map(window => window.id));
  await h.ok({ type: 'RESTORE_SESSION', payload: { sessionId: session, newWindow: true } });
  const created = await page.evaluate(async before => (await chrome.windows.getAll({ populate: true })).filter(window => !before.includes(window.id))
    .map(window => window.tabs.map(tab => tab.url || tab.pendingUrl)), windowsBefore);
  assert.equal(created.length, 1);
  assert.deepEqual(created[0].map(url => url.split('/').pop()).sort(), ['quick-four', 'quick-one']);
  checks.push('A session restores into a new window');

  // Parking a whole window opens the Manager first, so the window survives.
  const windowId = (await urlOf('quick-four')).windowId;
  await menu('icon-park-window', await urlOf('quick-four'));
  await poll(() => page.evaluate(async id => (await chrome.tabs.query({ windowId: id })).map(tab => tab.url), windowId), urls => urls.length === 1 && urls[0].includes('/manager.html'), 'the Manager keeps the window open');
  checks.push('Parking every tab keeps the window open');

  // Address bar search.
  const suggestions = await worker().evaluate(() => new Promise(resolve => chrome.omnibox.onInputChanged.dispatch('quick-two', resolve)));
  assert.equal(suggestions.length, 1);
  assert.match(suggestions[0].content, /quick-two$/);
  await worker().evaluate(() => chrome.omnibox.onInputEntered.dispatch('articles 42', 'currentTab'));
  const manager = await poll(() => h.context.pages().find(candidate => candidate.url().includes('#search/')), Boolean, 'the Manager shows the search');
  await manager.getByText('example.com/articles/42?from=menu').first().waitFor();
  assert.equal(await manager.getByRole('searchbox', { name: 'Search saved links' }).inputValue(), 'articles 42');
  checks.push('Address bar suggestions and search');

  // Settings, from the page itself.
  await manager.setViewportSize({ width: 1280, height: 900 });
  await manager.goto(`chrome-extension://${h.id}/manager.html#settings/toolbar`);
  await manager.getByRole('radio', { name: 'Show the popup' }).check();
  await poll(popupAddress, value => value.endsWith('/popup.html'), 'the popup is back');
  await manager.getByText('Park all tabs in all windows').waitFor();
  assert.equal(await manager.getByRole('button', { name: 'Manage keyboard shortcuts' }).evaluate(el => getComputedStyle(el).cursor), 'pointer');
  await manager.getByRole('switch', { name: 'Right-click menu on web pages' }).click();
  await poll(() => page.evaluate(async () => (await chrome.storage.local.get('linkshelfBehavior')).linkshelfBehavior.pageMenu), value => value === false, 'page menu off');
  await manager.screenshot({ path: path.join(h.output, 'settings-toolbar-1280.png'), fullPage: true });
  await manager.getByRole('navigation', { name: 'Settings groups' }).getByRole('link', { name: 'General' }).click();
  await manager.getByRole('radio', { name: 'Full address' }).check();
  await manager.getByRole('radio', { name: 'Address only' }).check();
  await manager.screenshot({ path: path.join(h.output, 'settings-1280.png'), fullPage: true });
  assert.ok(await manager.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  checks.push('Settings change the toolbar icon, the lists and the menus');

  // The sidebar shows the chosen address and copies in the chosen format.
  await h.context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.bringToFront();
  await page.setViewportSize({ width: 320, height: 860 });
  await page.reload();
  await navigateSidebar(page, 'Saved');
  const card = page.locator('article').filter({ hasText: 'example.com/articles/42' }).first();
  await card.getByRole('button', { name: 'More link actions' }).click();
  await card.getByRole('button', { name: 'Copy link' }).click();
  await card.getByRole('status').getByText('Link copied.').waitFor();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), linkUrl);
  await page.getByRole('button', { name: 'Session actions' }).first().click();
  const copyAll = page.getByRole('button', { name: /^Copy \d+ links$/ });
  const total = Number((await copyAll.textContent()).match(/\d+/)[0]);
  await page.screenshot({ path: path.join(h.output, 'session-menu-320.png') });
  await copyAll.click();
  await page.getByText(`${total} links copied.`).waitFor();
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).split('\n').length, total);
  checks.push('Copy one link or a whole session in the chosen format');

  // The popup offers the whole window.
  const [popupTab] = [await h.tab('popup-one'), await h.tab('popup-two')];
  const popup = await h.context.newPage();
  await popup.addInitScript(tab => {
    const query = chrome.tabs.query.bind(chrome.tabs);
    chrome.tabs.query = options => options.active && options.currentWindow ? Promise.resolve([tab]) : query(options);
  }, await getTab(popupTab.id));
  await popup.goto(`chrome-extension://${h.id}/popup.html`);
  await popup.getByRole('button', { name: /^Park all \d+ tabs in this window$/ }).click();
  await popup.getByRole('status').getByText(/^Parked \d+ tabs\. Saved to Inbox\./).waitFor();
  await poll(openUrls, urls => !urls.some(url => url?.includes('/popup-one') || url?.includes('/popup-two')), 'the popup parked the window');
  checks.push('Park the whole window from the popup');

  console.log(JSON.stringify({ chrome: h.context.browser().version(), output: h.output, checks }, null, 2));
} finally {
  await h.close();
}
