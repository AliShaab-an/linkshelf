// The search box in Saved: the open project first, then every other project, the Archive and Chrome bookmarks.
// Also covers what shares its page: following changes made elsewhere, and the Bin's counter.
import assert from 'node:assert/strict';
import path from 'node:path';
import { choose, createHarness, navigateSidebar, poll } from './harness.mjs';
import { dataset } from '../performance/fixtures.mjs';

const h = await createHarness();
const { page } = h;
const checks = [];
const input = page.getByRole('searchbox', { name: 'Search saved links' });
const card = title => page.getByRole('article').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
const elsewhere = page.getByRole('heading', { name: 'Everywhere else', exact: true });
const top = locator => locator.evaluate(el => el.getBoundingClientRect().top + scrollY);

try {
  const data = dataset(100, 'few', h.base);
  const base = data.links.find(link => link.status === 'parked');
  const { reminderAt, reminderNotifiedAt, ...plain } = base;
  const make = (id, title, sessionId, extra = {}) => ({ ...plain, id, title, sessionId, projectId: data.sessions.find(session => session.id === sessionId).projectId,
    url: `${h.base}/${id}`, normalizedUrl: `${h.base}/${id}`, note: undefined, ...extra });
  const stamp = new Date().toISOString();
  data.links = [
    make('here', 'Tide tables here', 'restore-session', { tags: ['sea'] }),
    make('here-too', 'Unrelated page', 'restore-session'),
    make('there', 'Tide tables in another project', 'session-0', { tags: ['sea'] }),
    make('old', 'Tide tables archived', 'restore-session', { status: 'archived', archivedAt: stamp }),
    make('gone', 'Tide tables removed', 'session-1', { status: 'removed', removedAt: stamp }),
  ];
  data.settings.notificationsEnabled = false;
  assert.equal((await h.seed(data)).status.state, 'healthy');
  await page.evaluate(url => chrome.bookmarks.create({ title: 'Tide tables bookmark', url }), `${h.base}/bookmark`);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.reload();
  await navigateSidebar(page, 'Saved');
  await choose(page.getByLabel('Project', { exact: true }), 'restore-probe');
  await card('Tide tables here').waitFor();
  assert.equal(await elsewhere.count(), 0, 'nothing extra without a search');

  await input.fill('tide tables');
  for (const title of ['Tide tables in another project', 'Tide tables archived', 'Tide tables bookmark']) await card(title).waitFor();
  assert.equal(await card('Tide tables here').count(), 1, 'a match in the open project is listed once');
  assert.equal(await card('Tide tables removed').count(), 0, 'removed links stay in the Bin');
  assert.equal(await card('Unrelated page').count(), 0);
  assert.ok(await top(card('Tide tables here')) < await top(elsewhere), 'the open project comes first');
  assert.ok(await top(elsewhere) < await top(card('Tide tables in another project')));
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: path.join(h.output, 'saved-search-320.png'), fullPage: true });
  checks.push('One box finds matches in the open project first, then other projects, the Archive and Chrome bookmarks');

  await input.fill('tag:sea');
  await card('Tide tables in another project').waitFor();
  await poll(() => page.getByRole('article').count(), count => count === 2, 'tag: works in both parts');
  await input.fill('another project');
  await page.getByText('No matches in this project').waitFor();
  await card('Tide tables in another project').waitFor();
  checks.push('tag: filters work, and a link in another project is found when this one has no match');

  // Acting on a result elsewhere keeps the search box usable.
  await card('Tide tables in another project').getByRole('button', { name: 'More link actions' }).click();
  await page.getByRole('group', { name: 'Link actions' }).getByRole('button', { name: 'Archive', exact: true }).click();
  await page.getByText('Archived “Tide tables in another project”.').waitFor();
  await page.getByRole('button', { name: 'Clear search', exact: true }).click();
  assert.equal(await input.inputValue(), '');
  await poll(() => input.evaluate(el => document.activeElement === el), Boolean, 'focus returns to the box');
  await elsewhere.waitFor({ state: 'detached' });
  checks.push('Results elsewhere can be acted on, and clearing returns to the project');

  // Another window, the Manager or sync changes the library while Saved is open.
  const changed = await h.raw();
  changed.links.push(make('arrived', 'Arrived from another computer', 'restore-session'));
  await page.evaluate(value => chrome.storage.local.set({ linkshelfDatabase: value }), changed);
  await card('Arrived from another computer').waitFor();
  changed.projects = changed.projects.filter(project => project.id !== 'restore-probe');
  changed.sessions = changed.sessions.map(session => session.projectId === 'restore-probe' ? { ...session, projectId: 'inbox' } : session);
  changed.links = changed.links.map(link => link.projectId === 'restore-probe' ? { ...link, projectId: 'inbox' } : link);
  await page.evaluate(value => chrome.storage.local.set({ linkshelfDatabase: value }), changed);
  await poll(() => page.getByRole('combobox', { name: 'Project', exact: true }).getAttribute('data-value'), value => value === 'inbox', 'a project deleted elsewhere falls back to the Inbox');
  await card('Arrived from another computer').waitFor();
  checks.push('Saved follows changes made elsewhere while it stays open, including a deleted project');

  // The Manager's pages do too, and the Bin answers several requests at once.
  const list = { type: 'TRASH', payload: { action: 'list' } };
  const answers = await Promise.all([h.rpc(list), h.rpc(list), h.rpc(list)]);
  assert.deepEqual(answers.map(answer => answer.success), [true, true, true]);
  for (const name of ['Library', 'Review']) {
    await navigateSidebar(page, name);
    const next = await h.raw();
    const session = next.sessions.find(item => item.projectId === 'inbox');
    next.links.push({ ...make('here', `Arrived in ${name}`, 'restore-session'), id: `arrived-${name}`, sessionId: session.id, projectId: 'inbox', url: `${h.base}/${name}`, normalizedUrl: `${h.base}/${name}` });
    await page.evaluate(value => chrome.storage.local.set({ linkshelfDatabase: value }), next);
    await page.getByText(`Arrived in ${name}`, { exact: true }).first().waitFor();
  }
  checks.push('Library and Review follow changes made elsewhere, and the Bin answers requests made at the same time');

  assert.deepEqual(h.requests, []);
  console.log(JSON.stringify({ checks, output: h.output }));
} catch (error) {
  await page.screenshot({ path: path.join(h.output, 'failure.png'), fullPage: true }).catch(() => {});
  console.log(JSON.stringify({ checks, output: h.output }));
  throw error;
} finally {
  await h.close();
}
