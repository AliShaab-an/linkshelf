import type { LinkShelfDatabase } from './schemas';

/** What a shared collection contains, built from one project's saved links. */
export interface ShareContent {
  title: string;
  description?: string;
  items: Array<{ title: string; url: string; note?: string; tags?: string[] }>;
}

export const SHARE_EXPIRY_OPTIONS = [
  { value: '', label: 'No end date' },
  { value: '1', label: '1 day' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
] as const;

/** Only web links can be shared; the server refuses anything else. */
const isWebLink = (url: string) => /^https?:\/\//i.test(url);

/**
 * The project's saved (parked) links, oldest first, with notes, tags and the project
 * description only when the person chose to include them.
 */
export function buildShareContent(database: LinkShelfDatabase, projectId: string, includeNotes: boolean): ShareContent | null {
  const project = database.projects.find(item => item.id === projectId);
  if (!project) return null;
  const items = database.links
    .filter(link => link.projectId === projectId && link.status === 'parked' && isWebLink(link.url))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(link => ({
      title: link.title.slice(0, 500),
      url: link.url,
      ...(includeNotes && link.note?.trim() ? { note: link.note.trim().slice(0, 2000) } : {}),
      ...(includeNotes && link.tags?.length ? { tags: link.tags.slice(0, 20).map(tag => tag.slice(0, 40)) } : {}),
    }));
  return {
    title: project.name.slice(0, 200),
    ...(includeNotes && project.description?.trim() ? { description: project.description.trim().slice(0, 2000) } : {}),
    items,
  };
}

/** How many links a project would share. */
export function shareableLinkCount(database: LinkShelfDatabase, projectId: string): number {
  return database.links.filter(link => link.projectId === projectId && link.status === 'parked' && isWebLink(link.url)).length;
}
