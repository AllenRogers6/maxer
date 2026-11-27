import { describe, expect, it } from 'vitest';
import { normalizeApplicationAnswerOption } from './application-value-normalization.js';

describe('application answer option normalization', () => {
  it.each([
    ['United States', 'unitedstates'],
    ['  Full-Time  ', 'fulltime'],
    ['Café & Résumé', 'caferesume'],
    ['Work-from-home / Remote', 'workfromhomeremote'],
    ['YES!!!', 'yes'],
    ['A_B.C-D', 'abcd']
  ])('normalizes %s to a stable option key', (input, expected) => {
    expect(normalizeApplicationAnswerOption(input)).toBe(expected);
  });

  it('does not mistake empty or punctuation-only values for meaningful answers', () => {
    expect(normalizeApplicationAnswerOption('')).toBe('');
    expect(normalizeApplicationAnswerOption('  — … !!!  ')).toBe('');
  });

  it('produces the same key for equivalent accented and unaccented options', () => {
    expect(normalizeApplicationAnswerOption('Montréal, Québec')).toBe(
      normalizeApplicationAnswerOption('Montreal Quebec')
    );
  });
});
