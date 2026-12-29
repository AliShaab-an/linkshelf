import { describe, expect, it } from 'vitest';
import { formatLinks } from './copy-links';

const links = [
  { title: 'Notes [draft]\n one', url: 'https://example.com/a_(b)' },
  { title: 'A <b> & "c"', url: 'https://example.com/?x=1&y=2' },
];

describe('formatLinks', () => {
  it('writes one link per line', () => {
    expect(formatLinks(links, 'url').text).toBe('https://example.com/a_(b)\nhttps://example.com/?x=1&y=2');
    expect(formatLinks(links, 'title-url').text.split('\n')[0]).toBe('Notes [draft] one | https://example.com/a_(b)');
  });

  it('escapes Markdown and lists several links', () => {
    expect(formatLinks(links, 'markdown').text.split('\n')[0]).toBe('- [Notes \\[draft\\] one](https://example.com/a_%28b%29)');
    expect(formatLinks([links[1]], 'markdown').text).toBe('[A <b> & "c"](https://example.com/?x=1&y=2)');
  });

  it('gives rich text as escaped links with a plain text copy', () => {
    const rich = formatLinks(links, 'rich');
    expect(rich.html).toContain('<a href="https://example.com/?x=1&amp;y=2">A &lt;b&gt; &amp; &quot;c&quot;</a>');
    expect(rich.text).toContain('A <b> & "c" | https://example.com/?x=1&y=2');
  });
});
