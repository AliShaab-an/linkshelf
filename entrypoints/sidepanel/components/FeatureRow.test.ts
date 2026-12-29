import { describe, expect, it } from 'vitest';
import { relativeTime } from './FeatureRow';

describe('relativeTime', () => {
  const now = new Date('2026-12-02T15:00:00').getTime();
  const at = (offsetMinutes: number) => new Date(now - offsetMinutes * 60000).toISOString();

  it('says just now, then minutes', () => {
    expect(relativeTime(at(0), now)).toBe('just now');
    expect(relativeTime(at(1), now)).toBe('1 minute ago');
    expect(relativeTime(at(42), now)).toBe('42 minutes ago');
  });

  it('names today and yesterday, then shows the date', () => {
    expect(relativeTime(at(120), now)).toMatch(/^today at /);
    expect(relativeTime(at(60 * 20), now)).toMatch(/^yesterday at /);
    expect(relativeTime(at(60 * 24 * 5), now)).toBe(new Date(now - 60 * 24 * 5 * 60000).toLocaleDateString());
  });
});
