import { describe, expect, it } from 'vitest';
import { buildBrowserApplicationQuestions } from './browser-assistance-questions.js';
describe('browser application question identity and answer formats', () => {
  it('marks duplicate semantic questions ambiguous and withholds reusable profile keys', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'text', id: 'experience-primary', name: 'experience_primary', label: 'Have you previously worked here?', labels: ['Have you previously worked here?'], required: true, controlIndex: 0 },
      { tagName: 'input', type: 'text', id: 'experience-secondary', name: 'experience_secondary', label: 'Have you previously worked here?', labels: ['Have you previously worked here?'], required: true, controlIndex: 1 }
    ], 'Acme Inc.');
    expect(questions).toHaveLength(2);
    expect(questions[0]?.semanticKey).toBe(questions[1]?.semanticKey);
    expect(questions.every((question) => question.identityTrust === 'ambiguous')).toBe(true);
    expect(questions.every((question) => question.structuralIdentityTrust === 'stable')).toBe(true);
    expect(questions.every((question) => question.profileKey === undefined)).toBe(true);
  });
  it('preserves native date, month, week, time, and datetime-local formats', () => {
    const cases = [
      { type: 'date', format: 'date' },
      { type: 'month', format: 'date-month' },
      { type: 'week', format: 'date-week' },
      { type: 'time', format: 'time' },
      { type: 'datetime-local', format: 'datetime-local' }
    ] as const;
    for (const [index, item] of cases.entries()) {
      const question = buildBrowserApplicationQuestions([{
        tagName: 'input',
        type: item.type,
        id: 'temporal-' + item.type,
        name: 'temporal_' + item.type,
        label: 'Availability ' + item.type,
        labels: ['Availability ' + item.type],
        required: true,
        min: item.type === 'time' ? '09:00' : undefined,
        max: item.type === 'time' ? '17:00' : undefined,
        step: item.type === 'time' ? 900 : undefined,
        controlIndex: index
      }])[0];
      expect(question?.kind).toBe('date');
      expect(question?.answerFormat).toBe(item.format);
      if (item.type === 'time') {
        expect(question?.min).toBe('09:00');
        expect(question?.max).toBe('17:00');
        expect(question?.step).toBe(900);
      }
    }
  });

  it('uses distinct semantic identities for different temporal answer formats', () => {
    const date = buildBrowserApplicationQuestions([{
      tagName: 'input', type: 'date', id: 'date-field', name: 'availability', label: 'Availability',
      labels: ['Availability'], required: true
    }])[0];
    const month = buildBrowserApplicationQuestions([{
      tagName: 'input', type: 'month', id: 'month-field', name: 'availability', label: 'Availability',
      labels: ['Availability'], required: true
    }])[0];
    expect(date?.semanticKey).not.toBe(month?.semanticKey);
  });

  it('does not reuse questions with generated-only structural identifiers', () => {
    const questions = buildBrowserApplicationQuestions([{
      tagName: 'input', type: 'text', id: 'react-aria-14', name: 'field-12',
      label: 'Describe your experience', labels: ['Describe your experience'], required: true, controlIndex: 0
    }]);
    expect(questions[0]?.identityTrust).toBe('weak');
    expect(questions[0]?.structuralIdentityTrust).toBe('weak');
    expect(questions[0]?.profileKey).toBeUndefined();
  });
});
