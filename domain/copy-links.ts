import type { CopyFormat } from './behavior';

export interface CopiedLinks {
  text: string;
  /** Present for rich text: documents and email then receive clickable titles. */
  html?: string;
}

type CopyableLink = { title: string; url: string };

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
const escapeHtml = (value: string) => value.replace(/[&<>"]/g, character => HTML_ENTITIES[character]);
const singleLine = (value: string) => value.replace(/\s+/g, ' ').trim();
/** Titles may hold brackets and addresses may hold parentheses; both would end a Markdown link early. */
const markdownTitle = (value: string) => singleLine(value).replace(/[\\[\]]/g, '\\$&');
const markdownUrl = (value: string) => value.replace(/\(/g, '%28').replace(/\)/g, '%29');

export function formatLinks(links: readonly CopyableLink[], format: CopyFormat): CopiedLinks {
  const lines = (render: (link: CopyableLink) => string) => links.map(render).join('\n');
  const titleAndUrl = () => lines(link => `${singleLine(link.title)} | ${link.url}`);
  switch (format) {
    case 'url': return { text: lines(link => link.url) };
    case 'markdown': return { text: lines(link => `${links.length > 1 ? '- ' : ''}[${markdownTitle(link.title)}](${markdownUrl(link.url)})`) };
    case 'title-url': return { text: titleAndUrl() };
    case 'rich': return {
      text: titleAndUrl(),
      html: links.map(link => `<a href="${escapeHtml(link.url)}">${escapeHtml(singleLine(link.title))}</a>`).join('<br>'),
    };
  }
}
