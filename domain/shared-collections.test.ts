import { describe, expect, it } from 'vitest';
import { createEmptyDatabase } from './defaults';
import type { LinkShelfDatabase, SavedLink } from './schemas';
import { buildShareContent, shareableLinkCount } from './shared-collections';

function database(): LinkShelfDatabase {
  const db = createEmptyDatabase();
  const project = { ...db.projects[0], id: 'p1', name: 'Research', description: 'Background reading' };
  const base: Omit<SavedLink, 'id' | 'title' | 'url' | 'status' | 'createdAt'> = {
    sessionId: 's1', projectId: 'p1', normalizedUrl: 'https://example.test/', domain: 'example.test',
    pinnedBeforeParking: false, updatedAt: '2026-11-30T10:00:00.000Z',
  };
  const link = (id: string, extra: Partial<SavedLink>): SavedLink => ({
    ...base, id, title: `Link ${id}`, url: `https://example.test/${id}`, status: 'parked', createdAt: `2026-11-30T10:0${id}:00.000Z`, ...extra,
  } as SavedLink);
  return {
    ...db,
    projects: [project],
    links: [
      link('3', { note: 'Third', tags: ['later'] }),
      link('1', {}),
      link('2', { status: 'archived' }),
      link('4', { status: 'removed' }),
      link('5', { projectId: 'other' }),
    ],
  };
}

describe('shared collections content', () => {
  it('shares only the project\'s saved links, oldest first, without notes by default', () => {
    const content = buildShareContent(database(), 'p1', false);

    expect(content).toEqual({
      title: 'Research',
      items: [
        { title: 'Link 1', url: 'https://example.test/1' },
        { title: 'Link 3', url: 'https://example.test/3' },
      ],
    });
    expect(shareableLinkCount(database(), 'p1')).toBe(2);
  });

  it('adds notes, tags and the description only when chosen', () => {
    const content = buildShareContent(database(), 'p1', true);

    expect(content?.description).toBe('Background reading');
    expect(content?.items[1]).toEqual({ title: 'Link 3', url: 'https://example.test/3', note: 'Third', tags: ['later'] });
    expect(content?.items[0]).toEqual({ title: 'Link 1', url: 'https://example.test/1' });
  });

  it('returns nothing for a missing project', () => {
    expect(buildShareContent(database(), 'missing', false)).toBeNull();
  });
});
