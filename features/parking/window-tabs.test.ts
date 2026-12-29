import { describe, expect, it } from 'vitest';
import { classifyWindowTabs } from './window-tabs';

describe('classifyWindowTabs', () => {
  it('classifies normal, pinned, and restricted tabs', () => {
    const tabs = classifyWindowTabs([
      {
        id: 3,
        title: 'Settings',
        url: 'chrome://settings',
        index: 2,
        active: false,
        pinned: false,
      },
      {
        id: 1,
        title: 'React',
        url: 'https://react.dev/learn',
        index: 0,
        active: true,
        pinned: false,
      },
      {
        id: 2,
        title: 'Email',
        url: 'https://mail.example.com',
        index: 1,
        active: false,
        pinned: true,
      },
    ]);

    expect(tabs.map((tab) => tab.status)).toEqual([
      'eligible',
      'pinned',
      'restricted',
    ]);
    expect(tabs[0].domain).toBe('react.dev');
    expect(tabs[2].domain).toBe('Restricted page');
  });

  it('lets pinned tabs be chosen when the person allows it', () => {
    const pinned = { id: 1, title: 'Mail', url: 'https://mail.example.com', index: 0, active: false, pinned: true };
    expect(classifyWindowTabs([pinned], true)[0]).toMatchObject({ status: 'eligible', pinned: true });
    expect(classifyWindowTabs([{ ...pinned, url: 'chrome://settings' }], true)[0].status).toBe('restricted');
  });

  it('omits browser records without a tab id', () => {
    expect(
      classifyWindowTabs([
        { index: 0, active: true, pinned: false, url: 'https://example.com' },
      ]),
    ).toEqual([]);
  });

  it('passes on web favicons only', () => {
    const tab = { id: 1, title: 'Page', url: 'https://example.com', index: 0, active: false, pinned: false };
    expect(classifyWindowTabs([{ ...tab, favIconUrl: 'https://example.com/icon.png' }])[0].faviconUrl).toBe('https://example.com/icon.png');
    expect(classifyWindowTabs([{ ...tab, favIconUrl: 'chrome://favicon/x' }])[0]).not.toHaveProperty('faviconUrl');
    expect(classifyWindowTabs([tab])[0]).not.toHaveProperty('faviconUrl');
  });
});
