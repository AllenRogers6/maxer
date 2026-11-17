import { describe, expect, it } from 'vitest';
import { diffText } from './text-diff.js';

describe('word-level document diffs', () => {
  it('preserves common wording and marks only changed words', () => {
    const result = diffText('Handled customer requests using Excel.', 'Resolved customer requests using Excel daily.');
    expect(result.before).toEqual([
      { text: 'Handled', changed: true },
      { text: ' customer requests using Excel.', changed: false }
    ]);
    expect(result.after).toEqual([
      { text: 'Resolved', changed: true },
      { text: ' customer requests using Excel', changed: false },
      { text: ' daily.', changed: true }
    ]);
  });

  it('preserves whitespace and line breaks', () => {
    const result = diffText('First line\\nSecond line', 'First line\\nUpdated line');
    expect(result.before.map((part) => part.text).join('')).toBe('First line\\nSecond line');
    expect(result.after.map((part) => part.text).join('')).toBe('First line\\nUpdated line');
  });

  it('bounds work for very long documents', () => {
    const before = 'unchanged '.repeat(1200) + 'old ending';
    const after = 'unchanged '.repeat(1200) + 'new ending';
    const result = diffText(before, after);
    expect(result.before.map((part) => part.text).join('')).toBe(before);
    expect(result.after.map((part) => part.text).join('')).toBe(after);
  });
});
