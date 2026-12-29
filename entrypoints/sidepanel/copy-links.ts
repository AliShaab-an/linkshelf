import { BEHAVIOR_STORAGE_KEY, parseBehavior } from '@/domain/behavior';
import { formatLinks } from '@/domain/copy-links';

/** Copies links in the format chosen in Settings. Returns what to tell the person. */
export async function copyLinks(links: readonly { title: string; url: string }[]): Promise<string> {
  const stored = await browser.storage.local.get(BEHAVIOR_STORAGE_KEY);
  const { text, html } = formatLinks(links, parseBehavior(stored[BEHAVIOR_STORAGE_KEY]).copyFormat);
  try {
    if (html) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      })]);
    } else await navigator.clipboard.writeText(text);
  } catch {
    throw new Error('Chrome did not allow copying. Click inside LinkShelf and try again.');
  }
  return links.length === 1 ? 'Link copied.' : `${links.length} links copied.`;
}
