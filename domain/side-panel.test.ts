import { describe, expect, it } from 'vitest';
import { isSidebarSectionVisible, normalizeSidebarPreferences, sidebarOpeningSection, StoredHiddenSectionsSchema, StoredSidebarStartSchema } from './side-panel';

describe('sidebar preferences', () => {
  it('opens where it was left unless a tab is fixed', () => {
    expect(sidebarOpeningSection({ startSection: 'last', hiddenSections: [] }, 'park')).toBe('park');
    expect(sidebarOpeningSection({ startSection: 'today', hiddenSections: [] }, 'park')).toBe('today');
  });

  it('falls back to Saved when the last tab has since been hidden', () => {
    expect(sidebarOpeningSection({ startSection: 'last', hiddenSections: ['park'] }, 'park')).toBe('projects');
  });

  it('removes duplicates and never keeps a hidden tab as the start tab', () => {
    expect(normalizeSidebarPreferences({ startSection: 'park', hiddenSections: ['today', 'park', 'today'] }))
      .toEqual({ startSection: 'last', hiddenSections: ['park', 'today'] });
    expect(normalizeSidebarPreferences({ startSection: 'projects', hiddenSections: [] }).startSection).toBe('projects');
  });

  it('shows a hidden tab only while it is the active one', () => {
    expect(isSidebarSectionVisible(['park'], 'park', 'projects')).toBe(false);
    expect(isSidebarSectionVisible(['park'], 'park', 'park')).toBe(true);
    expect(isSidebarSectionVisible(['park'], 'projects', 'projects')).toBe(true);
  });

  it('reads choices saved while Search was still a tab', () => {
    expect(StoredSidebarStartSchema.parse('search')).toBe('projects');
    expect(StoredSidebarStartSchema.parse('today')).toBe('today');
    expect(StoredHiddenSectionsSchema.parse(['search', 'park'])).toEqual(['park']);
    expect(StoredHiddenSectionsSchema.safeParse(['unknown']).success).toBe(false);
  });
});
