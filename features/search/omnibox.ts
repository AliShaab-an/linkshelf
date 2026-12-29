import { readableUrl } from '@/domain/behavior';

export const OMNIBOX_SUGGESTION_LIMIT = 6;
/** Chrome shows one line, so longer titles only cost time to draw. */
const TITLE_LIMIT = 120;

const XML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };
/** Chrome rejects every suggestion when one is not valid XML, so control characters go too. */
// eslint-disable-next-line no-control-regex
const xml = (value: string) => value.replace(/[\u0000-\u001f\u007f￾￿]/g, ' ').replace(/[&<>"']/g, character => XML_ENTITIES[character]);

/** Address-bar suggestions for saved links: title, project and address, each address once. */
export function omniboxSuggestions(results: readonly { link: { title: string; url: string }; projectName: string }[]): { content: string; description: string }[] {
  const seen = new Set<string>();
  const suggestions: { content: string; description: string }[] = [];
  for (const { link, projectName } of results) {
    if (seen.has(link.url)) continue;
    seen.add(link.url);
    const title = [...link.title].slice(0, TITLE_LIMIT).join('');
    suggestions.push({
      content: link.url,
      description: `${xml(title)} <dim>${xml(projectName)}</dim> <url>${xml([...readableUrl(link.url)].slice(0, TITLE_LIMIT).join(''))}</url>`,
    });
    if (suggestions.length === OMNIBOX_SUGGESTION_LIMIT) break;
  }
  return suggestions;
}
