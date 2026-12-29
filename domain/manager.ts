import { z } from 'zod';

/** Sections that live on the full-tab Manager page instead of the sidebar. */
export const ManagerSectionSchema = z.enum(['home', 'library', 'review', 'archive', 'bin', 'duplicates', 'search', 'settings']);
export type ManagerSection = z.infer<typeof ManagerSectionSchema>;

export const MANAGER_PAGE_PATH = '/manager.html';

/** The section named by a Manager URL hash such as `#archive` or `#settings/data`; Home when absent or unknown. */
export function managerSectionFromHash(hash: string): ManagerSection {
  const parsed = ManagerSectionSchema.safeParse(hash.replace(/^#/, '').split('/')[0]);
  return parsed.success ? parsed.data : 'home';
}

/** The Manager address that shows one project in the Library. */
export function managerProjectHash(projectId: string): string {
  return `#library/${encodeURIComponent(projectId)}`;
}

/** The project named after the slash in `#library/<id>`, if any. */
export function projectFromHash(hash: string): string | undefined {
  const [section, project] = hash.replace(/^#/, '').split('/');
  if (section !== 'library' || !project) return undefined;
  try {
    return decodeURIComponent(project);
  } catch {
    return undefined;
  }
}

/** The Manager address that shows results for a search, for example from the address bar. */
export function managerSearchHash(query: string): string {
  return `#search/${encodeURIComponent(query)}`;
}

/** The words named after the slash in `#search/<words>`, if any. */
export function searchFromHash(hash: string): string | undefined {
  const [section, query] = hash.replace(/^#/, '').split('/');
  if (section !== 'search' || !query) return undefined;
  try {
    return decodeURIComponent(query);
  } catch {
    return undefined;
  }
}

/** The pages inside Settings. */
export const SettingsPageSchema = z.enum(['general', 'toolbar', 'data', 'account', 'about']);
export type SettingsPage = z.infer<typeof SettingsPageSchema>;

/** The Settings page named after the slash in `#settings/data`; General when absent or unknown. */
export function settingsPageFromHash(hash: string): SettingsPage {
  const [section, page] = hash.replace(/^#/, '').split('/');
  const parsed = SettingsPageSchema.safeParse(page);
  return section === 'settings' && parsed.success ? parsed.data : 'general';
}
