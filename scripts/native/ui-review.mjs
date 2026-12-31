// Captures the popup, sidebar and Manager with a realistic synthetic library, for UI review.
// Usage: node scripts/native/ui-review.mjs [outputDirectory] [light|dark|both]
import fs from 'node:fs/promises';
import path from 'node:path';
import { choose, createHarness, navigateSidebar } from './harness.mjs';

const h = await createHarness();
const { page } = h;
const out = path.resolve(process.argv[2] ?? '.output/ui-review');
const themes = !process.argv[3] || process.argv[3] === 'both' ? ['light', 'dark'] : [process.argv[3]];
await fs.mkdir(out, { recursive: true });
const HOUR = 3_600_000;
const ago = hours => new Date(Date.now() - hours * HOUR).toISOString();

const projects = [
  ['inbox', 'Inbox'], ['thesis', 'Thesis research'], ['kitchen', 'Kitchen renovation'], ['laravel', 'Laravel reading'], ['trip', 'Lisbon trip'],
].map(([id, name]) => ({ id, name, isInbox: id === 'inbox', createdAt: ago(900), updatedAt: ago(900) }));

const sessions = [
  ['s1', 'thesis', 3, 'Chapter 3 sources'], ['s2', 'thesis', 27], ['s3', 'inbox', 1], ['s4', 'kitchen', 50, 'Tile options'],
  ['s5', 'laravel', 75], ['s6', 'trip', 120, 'Places to stay'],
].map(([id, projectId, hours, name]) => ({ id, projectId, ...(name ? { name } : {}), createdAt: ago(hours), updatedAt: ago(hours) }));

const rows = [
  ['s1', 'Tidal wetlands and carbon storage: a review of 120 field studies', 'journals.example.org', { tags: ['methods', 'chapter 3'], note: 'Table 4 has the numbers for the comparison.' }],
  ['s1', 'How to sample estuary sediment cores', 'fieldguide.example.com', { tags: ['methods'] }],
  ['s1', 'Coastal habitat map viewer', 'maps.example.gov', {}],
  ['s1', 'Statistics for small samples', 'stats.example.edu', { reminderAt: ago(2) }],
  ['s2', 'Reference manager: importing a shared library', 'help.example.com', {}],
  ['s2', 'Writing a discussion section that says something', 'writing.example.edu', { tags: ['writing'] }],
  ['s3', 'Invoice #2041', 'billing.example.com', { reminderAt: ago(20) }],
  ['s3', 'The case for smaller kitchens', 'homes.example.com', {}],
  ['s4', 'Zellige tile, 10 × 10 cm, sea green', 'tiles.example.com', { tags: ['splashback'], note: 'Ask about lead time.' }],
  ['s4', 'Grout colours compared', 'diy.example.com', {}],
  ['s5', 'Queues: retries, backoff and failed jobs', 'laravel.example.com', { tags: ['reference'] }],
  ['s5', 'Postgres locking explained', 'databases.example.com', { tags: ['reference'] }],
  ['s6', 'Apartment near Graça viewpoint', 'stay.example.com', {}],
  ['s6', 'مرحبا بالعالم: دليل لشبونة', 'travel.example.com', {}],
  ['s6', 'Tram 28 timetable', 'transit.example.com', { status: 'archived' }],
  ['s2', 'Old draft outline', 'docs.example.com', { status: 'archived' }],
];
const links = rows.map(([sessionId, title, domain, extra], index) => {
  const session = sessions.find(item => item.id === sessionId);
  const url = `https://${domain}/page-${index}`;
  return {
    id: `l${index}`, sessionId, projectId: session.projectId, title, url, normalizedUrl: url, domain, status: 'parked', pinnedBeforeParking: false,
    originalIndex: index, createdAt: session.createdAt, updatedAt: session.createdAt, ...extra,
    ...(extra.status === 'archived' ? { archivedAt: ago(5) } : {}),
  };
});

const shot = (target, name) => target.screenshot({ path: path.join(out, `${name}.png`) });

try {
  await h.seed({
    projects, sessions, links,
    settings: {
      schemaVersion: 3, defaultProjectId: 'inbox', includePinnedTabsByDefault: false, confirmBeforeBulkClose: true, notificationsEnabled: false,
      defaultRestoreBehavior: 'restore-and-remove', displayDensity: 'comfortable', defaultRestoreMode: 'normal', trackingParamsToRemove: ['utm_source'],
    },
  });
  const tabs = [];
  for (const label of ['sediment-core-methods', 'grant-deadlines', 'recipe-for-friday', 'release-notes']) tabs.push(await h.tab(label));

  for (const theme of themes) {
    await page.evaluate(value => localStorage.setItem('linkshelf-interface-theme', value), theme);

    // Popup, for an ordinary page and for one Chrome does not allow.
    for (const [name, tab] of [['popup', tabs[0]], ['popup-blocked', undefined]]) {
      const popup = await h.context.newPage();
      if (tab) {
        await popup.addInitScript(tab => {
          const query = chrome.tabs.query.bind(chrome.tabs);
          chrome.tabs.query = options => options.active && options.currentWindow ? Promise.resolve([tab]) : query(options);
        }, tab);
      }
      await popup.setViewportSize({ width: 360, height: 460 });
      await popup.goto(`chrome-extension://${h.id}/popup.html`);
      await popup.getByRole('button', { name: 'Open sidebar' }).waitFor();
      await popup.waitForTimeout(200);
      await shot(popup, `${theme}-${name}`);
      if (tab) {
        await popup.locator('summary').click();
        await shot(popup, `${theme}-${name}-details`);
      }
      await popup.close();
    }

    // A page in the background pauses its transitions, which would show half-finished states.
    await page.bringToFront();
    await page.goto(`chrome-extension://${h.id}/sidepanel.html`);
    for (const width of [320, 380]) {
      await page.setViewportSize({ width, height: 860 });
      await page.reload();
      for (const section of ['Park', 'Saved', 'Saved search', 'Today']) {
        await navigateSidebar(page, section === 'Saved search' ? 'Saved' : section);
        if (section === 'Saved') await choose(page.getByLabel('Project', { exact: true }), 'thesis').catch(() => undefined);
        if (section === 'Saved search') await page.getByLabel('Search saved links').fill('example');
        if (section === 'Park') await page.getByRole('checkbox').first().check();
        await page.waitForTimeout(350);
        await shot(page, `${theme}-side-${width}-${section.toLowerCase().replace(' ', '-')}`);
        if (section === 'Saved search') await page.getByLabel('Search saved links').fill('');
      }
    }

    for (const [width, height] of [[1360, 860], [820, 860]]) {
      await page.setViewportSize({ width, height });
      for (const section of ['Home', 'Library', 'Review', 'Archive', 'Bin', 'Duplicates', 'Settings', 'Your data', 'Toolbar and shortcuts']) {
        await navigateSidebar(page, section);
        await page.waitForTimeout(350);
        await shot(page, `${theme}-manager-${width}-${section.toLowerCase().replace(' ', '-')}`);
      }
    }
  }
  console.log(JSON.stringify({ output: out }));
} finally {
  await h.close();
}
