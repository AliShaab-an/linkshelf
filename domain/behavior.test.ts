import { describe, expect, it } from 'vitest';
import { addressLine, DEFAULT_BEHAVIOR, parseBehavior } from './behavior';

describe('parseBehavior', () => {
  it('uses the defaults when nothing or something unreadable is stored', () => {
    expect(parseBehavior(undefined)).toEqual(DEFAULT_BEHAVIOR);
    expect(parseBehavior('broken')).toEqual(DEFAULT_BEHAVIOR);
    expect(DEFAULT_BEHAVIOR).toMatchObject({ toolbarAction: 'popup', duplicates: 'skip', startup: 'nothing', openLink: 'switch', openGroup: 'current' });
  });

  it('keeps valid choices when another one is unknown', () => {
    expect(parseBehavior({ toolbarAction: 'park-window', copyFormat: 'from-a-newer-version' }))
      .toEqual({ ...DEFAULT_BEHAVIOR, toolbarAction: 'park-window' });
  });
});

describe('addressLine', () => {
  const link = { url: 'https://www.example.com/a/b?c=1', domain: 'example.com' };

  it('shows nothing, the site, or the whole address', () => {
    expect(addressLine(link, 'none')).toBe('');
    expect(addressLine(link, 'domain')).toBe('example.com');
    expect(addressLine(link, 'full')).toBe('example.com/a/b?c=1');
  });
});
