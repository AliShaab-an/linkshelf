import { describe, expect, it } from 'vitest';
import { OMNIBOX_SUGGESTION_LIMIT, omniboxSuggestions } from './omnibox';

const result = (title: string, url: string, projectName = 'Inbox') => ({ link: { title, url }, projectName });

describe('omniboxSuggestions', () => {
  it('escapes titles and addresses for Chrome', () => {
    expect(omniboxSuggestions([result('Tom & "Jerry" <b>\u0007', 'https://www.example.com/?a=1&b=2', 'R&D')])).toEqual([{
      content: 'https://www.example.com/?a=1&b=2',
      description: 'Tom &amp; &quot;Jerry&quot; &lt;b&gt;  <dim>R&amp;D</dim> <url>example.com/?a=1&amp;b=2</url>',
    }]);
  });

  it('lists each address once and stays within the limit', () => {
    const many = Array.from({ length: 20 }, (_, index) => result(`Page ${index}`, `https://example.com/${Math.floor(index / 2)}`));
    const suggestions = omniboxSuggestions(many);
    expect(suggestions).toHaveLength(OMNIBOX_SUGGESTION_LIMIT);
    expect(new Set(suggestions.map(item => item.content)).size).toBe(OMNIBOX_SUGGESTION_LIMIT);
  });
});
