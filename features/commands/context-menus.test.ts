import { describe, expect, it } from 'vitest';
import { createMenuInstaller, menuAction, menuItems } from './context-menus';

describe('context menus', () => {
  it('keeps the toolbar menu within Chrome’s limit of six, whatever the page menu setting', () => {
    for (const pageMenu of [true, false]) {
      const toolbar = menuItems(pageMenu).filter(item => item.contexts.includes('action'));
      expect(toolbar.length).toBeGreaterThan(0);
      expect(toolbar.length).toBeLessThanOrEqual(6);
    }
  });

  it('leaves web pages alone when the page menu is off', () => {
    expect(menuItems(false).every(item => item.contexts.join() === 'action')).toBe(true);
  });

  it('knows what every item does and ignores unknown ones', () => {
    const items = menuItems(true);
    expect(new Set(items.map(item => item.id)).size).toBe(items.length);
    for (const item of items) expect(menuAction(item.id)).toEqual(item.action);
    expect(menuAction('from-an-older-version')).toBeUndefined();
  });

  it('never has the same item twice when settings change quickly', async () => {
    let present = new Set<string>();
    const install = createMenuInstaller({
      async removeAll() { await Promise.resolve(); present = new Set(); },
      create({ id }) {
        if (present.has(id)) throw new Error(`Duplicate id ${id}`);
        present.add(id);
      },
    });
    await Promise.all([install(true), install(false), install(true)]);
    expect(present.size).toBe(menuItems(true).length);
  });
});
