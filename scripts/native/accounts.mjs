// Two separate Chrome profiles against a real local backend: sign-in through the website, sync in both
// protection modes, cloud backup, sharing, the end of Premium, and disconnecting a browser.
//
// Needs `npm run build:dev` and the backend running locally:
//   LINKSHELF_BACKEND_DIR  the backend repository
//   LINKSHELF_PHP          the PHP that runs its artisan (default: php)
//   LINKSHELF_SHOTS        optional folder for screenshots of the account screens
// It creates its own synthetic account in the local database and deletes it at the end.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHarness, poll } from './harness.mjs';
import { dataset } from '../performance/fixtures.mjs';

const backend = process.env.LINKSHELF_BACKEND_DIR;
assert.ok(backend, 'Set LINKSHELF_BACKEND_DIR to the local backend repository');
const php = process.env.LINKSHELF_PHP || 'php';
const origin = (await fs.readFile('.env.development', 'utf8')).match(/^WXT_API_BASE_URL=(\S+)/m)[1];
assert.match(origin, /\.test$|localhost|127\.0\.0\.1/, 'Only run this against a local backend');
const artisan = (...args) => execFileSync(php, ['artisan', ...args], { cwd: backend, encoding: 'utf8' });
const tinker = code => artisan('tinker', `--execute=${code}`).trim();

const email = `native-${Date.now()}@example.test`;
const password = `synthetic-${Date.now()}`;
const user = `App\\Models\\User::where('email', '${email}')->first()`;
const shots = process.env.LINKSHELF_SHOTS;
if (shots) await fs.mkdir(shots, { recursive: true });
const checks = [];
const errors = [];

tinker(`App\\Models\\User::factory()->create(['name' => 'Synthetic Person', 'email' => '${email}', 'password' => Illuminate\\Support\\Facades\\Hash::make('${password}')]);`);

const options = { pagePath: 'manager.html#settings/account', build: '.output/chrome-mv3-dev', allowed: [origin] };
const browsers = [];

async function open(name) {
  const h = await createHarness(options);
  h.name = name;
  browsers.push(h);
  h.page.on('pageerror', error => errors.push(`${name}: ${error.message}`));
  h.page.on('console', message => { if (message.type() === 'error') errors.push(`${name}: ${message.text()}`); });
  await h.page.setViewportSize({ width: 1280, height: 900 });
  return h;
}

const button = (h, name) => h.page.getByRole('button', { name, exact: typeof name === 'string' });
const row = (h, id) => h.page.getByTestId(`feature-${id}`);
const summary = (h, id) => h.page.getByTestId(`feature-${id}-summary`);
async function openRow(h, id) {
  const toggle = row(h, id).locator('h4 button');
  await toggle.waitFor();
  if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click();
}
const shot = async (h, name) => { if (shots) await h.page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }); };
const settle = (h, message, timeout = 30000) => h.page.getByText(message).first().waitFor({ timeout });

/** Log in on the website in the tab the extension opens, compare the codes, and approve. */
async function signIn(h) {
  const website = h.context.waitForEvent('page');
  await h.page.locator('#settings-account-title').waitFor();
  await h.page.getByRole('main').getByRole('button', { name: 'Log in', exact: true }).last().click();
  const tab = await website;
  await tab.locator('input[name=email]').fill(email);
  await tab.locator('input[name=password]').fill(password);
  await tab.locator('[data-test=login-button]').click();
  const shown = (await tab.locator('[data-test=user-code]').textContent()).trim();
  const expected = (await h.page.locator('[aria-label^="Sign-in code"]').textContent()).trim();
  assert.equal(shown, expected, 'the website and the extension show the same code');
  if (shots) await tab.screenshot({ path: path.join(shots, `${h.name}-connect.png`) });
  await tab.locator('[data-test=approve-button]').click();
  await tab.getByText('LinkShelf is connected').waitFor();
  await tab.close();
  await h.page.bringToFront();
  await h.page.getByTestId('account-plan').waitFor({ timeout: 30000 });
}

/** A record keeps device-only fields to itself, so compare what is meant to travel. */
function shared(database) {
  const strip = ({ sourceWindowId, bookmarkId, bookmarkedAt, ...record }) => record;
  const sort = list => list.map(strip).sort((a, b) => a.id < b.id ? -1 : 1);
  return { projects: sort(database.projects), sessions: sort(database.sessions), links: sort(database.links), settings: database.settings };
}
/** Both computers hold the same records; otherwise name the first few that differ. */
async function assertSame(label) {
  const [left, right] = await Promise.all(browsers.map(async h => shared(await h.raw())));
  const differences = [];
  for (const kind of ['projects', 'sessions', 'links']) {
    const other = new Map(right[kind].map(record => [record.id, record]));
    for (const record of left[kind]) {
      const match = other.get(record.id);
      other.delete(record.id);
      try { assert.deepEqual(match, record); } catch { differences.push({ kind, [browsers[0].name]: record, [browsers[1].name]: match }); }
    }
    for (const record of other.values()) differences.push({ kind, [browsers[1].name]: record });
  }
  assert.equal(differences.length, 0, `${label}: ${differences.length} differ: ${JSON.stringify(differences.slice(0, 3), null, 1)}`);
  assert.deepEqual(right.settings, left.settings, `${label}: settings`);
}
/** Sync until both agree. A repair made on both at once needs another round to settle on one time. */
async function settleBoth(label) {
  for (let round = 0; ; round++) {
    for (const h of [...browsers, ...browsers]) await syncNow(h);
    try { return await assertSame(label); } catch (error) { if (round === 2) throw error; }
  }
}
const syncNow = h => h.ok({ type: 'SYNC', payload: { action: 'sync-now' } });
const raw = async h => h.raw();
const linkIn = async (h, id) => (await raw(h)).links.find(link => link.id === id);

function library(prefix, base) {
  const value = dataset(100, 'few', base);
  const rename = id => id === 'inbox' ? id : `${prefix}-${id}`;
  value.projects = value.projects.map(project => ({ ...project, id: rename(project.id), name: project.isInbox ? project.name : `${prefix} ${project.name}` }));
  value.sessions = value.sessions.map(session => ({ ...session, id: rename(session.id), projectId: rename(session.projectId) }));
  value.links = value.links.map(link => ({ ...link, id: rename(link.id), sessionId: rename(link.sessionId), projectId: rename(link.projectId),
    // Recent, so the bin's own 30-day clean-up does not remove them during the test.
    ...(link.removedAt ? { removedAt: new Date().toISOString() } : {}) }));
  value.settings = { ...value.settings, defaultProjectId: 'inbox', notificationsEnabled: false };
  return value;
}

try {
  const a = await open('laptop');
  await a.seed(library('laptop', a.base));
  await signIn(a);
  assert.equal((await a.page.getByTestId('account-plan').textContent()).trim(), 'Free');
  await a.page.getByTestId('plan-upgrade').getByRole('link', { name: /^Try Premium free for 14 days$/ }).waitFor();
  await shot(a, 'account-free');
  assert.equal((await a.rpc({ type: 'SYNC', payload: { action: 'enable' } })).success, false, 'Free accounts cannot turn on sync');
  checks.push('Signing in through the website shows the same code on both sides; a Free account is offered the trial and cannot sync');

  artisan('linkshelf:premium:grant', email, '--reason=native test');
  await button(a, 'Refresh plan').click();
  await poll(() => a.page.getByTestId('account-plan').textContent(), text => text.trim() === 'Premium', 'Premium after refreshing');
  await openRow(a, 'cloud-protection');
  await row(a, 'cloud-protection').getByRole('radio', { name: /^Standard/ }).check();
  await button(a, 'Save protection').click();
  await settle(a, 'Protection saved.');
  await openRow(a, 'sync');
  await shot(a, 'account-premium');
  await button(a, 'Turn on sync').click();
  await settle(a, 'Sync is on. This computer is up to date.');
  checks.push('Premium appears after a refresh; Standard protection and the first sync work');

  const b = await open('desktop');
  await b.seed(library('desktop', b.base));
  await signIn(b);
  await openRow(b, 'sync');
  await button(b, 'Turn on sync').click();
  await settle(b, 'Sync is on. This computer is up to date.');
  await syncNow(a);
  await assertSame('after the first sync');
  assert.equal((await raw(a)).links.length, 200, 'the first sync combines both libraries and drops nothing');
  await shot(b, 'account-synced');
  checks.push('A second computer combines its library with the synced one; both end up identical with nothing lost');

  // Everyday edits, both directions, without pressing Sync now.
  await a.ok({ type: 'SET_LINK_TAGS', payload: { linkId: 'laptop-link-0', tags: ['reading'] } });
  await poll(async () => { await b.rpc({ type: 'SYNC', payload: { action: 'state' } }); return (await a.rpc({ type: 'SYNC', payload: { action: 'state' } })).sync.pending; },
    pending => pending === 0, 'the edit is sent by itself', 60000);
  await syncNow(b);
  assert.deepEqual((await linkIn(b, 'laptop-link-0')).tags, ['reading']);
  await b.ok({ type: 'REMOVE_LINK', payload: { linkId: 'laptop-link-1' } });
  await b.ok({ type: 'CREATE_PROJECT', payload: { name: 'Made on the desktop' } });
  await b.ok({ type: 'PATCH_SETTINGS', payload: { displayDensity: 'comfortable' } });
  await syncNow(b); await syncNow(a);
  assert.equal((await linkIn(a, 'laptop-link-1')).status, 'removed');
  assert.ok((await raw(a)).projects.some(project => project.name === 'Made on the desktop'));
  assert.equal((await raw(a)).settings.displayDensity, 'comfortable');
  checks.push('Tags, removals, new projects and settings travel both ways; edits are sent without pressing Sync now');

  // The same link changed on both computers while neither has synced: the later change wins everywhere.
  await a.ok({ type: 'SET_LINK_TAGS', payload: { linkId: 'laptop-link-2', tags: ['earlier'] } });
  await new Promise(resolve => setTimeout(resolve, 50));
  await b.ok({ type: 'SET_LINK_TAGS', payload: { linkId: 'laptop-link-2', tags: ['later'] } });
  await syncNow(b); await syncNow(a); await syncNow(b);
  assert.deepEqual((await linkIn(a, 'laptop-link-2')).tags, ['later']);
  assert.deepEqual((await linkIn(b, 'laptop-link-2')).tags, ['later']);
  // A project deleted on one computer while the other adds to it: the links move to the Inbox and none is lost.
  const doomed = 'laptop-restore-probe';
  await a.ok({ type: 'DELETE_PROJECT', payload: { projectId: doomed } });
  await b.ok({ type: 'SET_LINK_TAGS', payload: { linkId: 'laptop-link-3', tags: ['kept'] } });
  await settleBoth('after conflicts');
  assert.ok(!(await raw(b)).projects.some(project => project.id === doomed));
  assert.equal((await linkIn(b, 'laptop-link-3')).projectId, 'inbox');
  assert.equal((await raw(b)).links.length, 200);
  assert.equal((await b.rpc({ type: 'GET_STORAGE_STATUS' })).status.state, 'healthy');
  checks.push('The later of two conflicting edits wins on both computers, and deleting a project never loses a link');

  // The server is down: work continues and is sent later.
  artisan('down');
  await b.ok({ type: 'SET_LINK_TAGS', payload: { linkId: 'laptop-link-4', tags: ['offline'] } });
  const offline = await b.rpc({ type: 'SYNC', payload: { action: 'sync-now' } });
  artisan('up');
  assert.equal(offline.success, false);
  // PHP may answer with the maintenance page for a moment longer.
  await poll(() => b.rpc({ type: 'ACCOUNT_REFRESH' }), result => result.success, 'the server is back', 30000);
  await syncNow(b); await syncNow(a);
  assert.deepEqual((await linkIn(a, 'laptop-link-4')).tags, ['offline']);
  checks.push('Edits made while the server is down are kept and sent when it returns');

  // Cloud backup and restore through the normal preview.
  await a.page.reload();
  await openRow(a, 'cloud-backup');
  await button(a, 'Back up now').click();
  await settle(a, 'Backed up to your account.');
  await shot(a, 'account-backup');
  await row(a, 'cloud-backup').getByRole('button', { name: 'Restore', exact: true }).click();
  await poll(() => a.page.evaluate(() => location.hash + document.body.innerText.slice(0, 20000)), text => /Cloud backup/.test(text) && /(Merge|Replace)/i.test(text), 'the restore preview');
  await shot(a, 'restore-preview');
  checks.push('A cloud backup is stored and offered for restore through the import preview');

  // Sharing: the public page works without an account and stops when asked.
  const project = (await raw(a)).projects.find(item => !item.isInbox && item.id.startsWith('laptop-'));
  const share = await a.ok({ type: 'SHARED_COLLECTIONS', payload: { action: 'share', projectId: project.id, includeNotes: false, expiresInDays: null } });
  const visitor = await a.context.browser().newContext({ ignoreHTTPSErrors: true }).catch(() => null);
  const page = visitor ? await visitor.newPage() : await a.context.newPage();
  assert.equal((await page.goto(share.shared.url)).status(), 200);
  await page.getByRole('heading', { name: project.name }).waitFor();
  assert.ok(!(await page.content()).includes('Synthetic note'), 'notes stay private unless included');
  if (shots) await page.screenshot({ path: path.join(shots, 'shared-page.png') });
  await a.ok({ type: 'SHARED_COLLECTIONS', payload: { action: 'stop', id: share.shared.id } });
  assert.ok((await page.goto(share.shared.url)).status() >= 400, 'a stopped link no longer opens');
  await page.close();
  await visitor?.close();
  checks.push('A shared project opens for anyone without its notes, and stops working when sharing stops');

  // Private protection: the server must not be able to read anything.
  const passphrase = 'synthetic passphrase for tests';
  await a.page.goto(`chrome-extension://${a.id}/manager.html#settings/account`);
  await a.page.reload();
  await openRow(a, 'cloud-protection');
  await button(a, 'Switch to Private…').click();
  const fields = row(a, 'cloud-protection').locator('input[type=password]');
  await fields.nth(0).fill(passphrase); await fields.nth(1).fill(passphrase);
  await shot(a, 'private-chooser');
  await row(a, 'cloud-protection').getByRole('button', { name: 'Switch to Private', exact: true }).click();
  await poll(() => summary(a, 'cloud-protection').textContent(), text => text === 'Save your recovery key', 'the recovery key', 30000);
  await shot(a, 'recovery-key');
  const turnedOff = await a.ok({ type: 'SYNC', payload: { action: 'state' } });
  assert.equal(turnedOff.sync.enabled, false, 'sync stops at once on the computer that changed protection');
  assert.match(turnedOff.sync.notice, /you changed your cloud protection/);
  await a.ok({ type: 'SYNC', payload: { action: 'enable' } });
  const [records, readable] = tinker(`$all = App\\Models\\SyncRecord::where('user_id', ${user}->id)->get(); echo $all->count().' '.$all->filter(fn ($r) => str_contains((string) json_encode($r->toChange()), 'Synthetic'))->count();`)
    .split('\n').at(-1).split(' ').map(Number);
  assert.ok(records >= 200, `the server holds the new copy (${records})`);
  assert.equal(readable, 0, 'no private record contains readable text on the server');
  // Depending on when it notices, the other computer is either told that sync is off, or asked for the passphrase.
  const { sync: other } = await b.rpc({ type: 'SYNC', payload: { action: 'sync-now' } });
  if (other.enabled) assert.equal(other.unlocked, false);
  else assert.match(other.notice, /Turn it on again/);
  await b.page.reload();
  await openRow(b, 'cloud-protection');
  await shot(b, 'locked');
  await b.ok({ type: 'CLOUD_BACKUP', payload: { action: 'unlock', passphrase } });
  await b.ok({ type: 'SYNC', payload: { action: 'enable' } });
  await settleBoth('in Private mode');
  assert.equal((await raw(b)).links.length, 200);
  checks.push('Changing to Private re-syncs end-to-end encrypted: the server holds nothing readable, and the other computer needs the passphrase');

  // Premium ends: everything local keeps working and sync pauses politely.
  artisan('linkshelf:premium:revoke', email);
  await a.ok({ type: 'SET_LINK_TAGS', payload: { linkId: 'laptop-link-5', tags: ['after premium'] } });
  await a.rpc({ type: 'ACCOUNT_REFRESH' });
  const paused = await a.rpc({ type: 'SYNC', payload: { action: 'sync-now' } });
  assert.equal(paused.success, false);
  assert.equal((await raw(a)).links.length, 200);
  await a.page.reload();
  await a.page.getByTestId('account-plan').waitFor();
  await openRow(a, 'sync');
  await shot(a, 'premium-ended');
  checks.push('When Premium ends, sync stops and every link stays on the computer');

  // Disconnected on the website: the extension signs out and keeps the library.
  tinker(`${user}->tokens()->delete();`);
  await b.rpc({ type: 'ACCOUNT_REFRESH' });
  assert.equal((await b.ok({ type: 'ACCOUNT_GET' })).account.status, 'signed_out');
  assert.equal((await raw(b)).links.length, 200);
  const exported = JSON.stringify(await b.ok({ type: 'EXPORT_DATA' }));
  assert.ok(!/deviceCode|dataKey|Bearer|"token"/.test(exported), 'exports never carry account secrets');
  checks.push('Disconnecting a browser on the website signs it out and keeps its library; exports carry no account secrets');

  console.log(JSON.stringify({ checks, errors }, null, 2));
} catch (error) {
  for (const h of browsers) await h.page?.screenshot({ path: path.join(h.output, `failure-${h.name}.png`), fullPage: true }).catch(() => {});
  console.log(JSON.stringify({ checks, errors, output: browsers.map(h => h.output) }, null, 2));
  throw error;
} finally {
  artisan('up');
  for (const h of browsers) await h.close();
  tinker(`${user}?->delete();`);
}
