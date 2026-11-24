import { describe, expect, it } from 'vitest';
import { buildBrowserApplicationQuestions } from './browser-assistance-questions.js';
describe('browser application question identity', () => {
  it('marks duplicate semantic questions ambiguous and withholds reusable profile keys', () => {
    const questions = buildBrowserApplicationQuestions([
      { tagName: 'input', type: 'text', id: 'experience-primary', name: 'experience_primary', label: 'Have you previously worked here?', labels: ['Have you previously worked here?'], required: true, controlIndex: 0 },
      { tagName: 'input', type: 'text', id: 'experience-secondary', name: 'experience_secondary', label: 'Have you previously worked here?', labels: ['Have you previously worked here?'], required: true, controlIndex: 1 }
    ], 'Acme Inc.');
    expect(questions).toHaveLength(2);
    expect(questions[0]?.semanticKey).toBe(questions[1]?.semanticKey);
    expect(questions.every((question) => question.identityTrust === 'ambiguous')).toBe(true);
    expect(questions.every((question) => question.profileKey === undefined)).toBe(true);
  });
  it('does not reuse questions with generated-only structural identifiers', () => {
    const questions = buildBrowserApplicationQuestions([{
      tagName: 'input', type: 'text', id: 'react-aria-14', name: 'field-12',
      label: 'Describe your experience', labels: ['Describe your experience'], required: true, controlIndex: 0
    }]);
    expect(questions[0]?.identityTrust).toBe('weak');
    expect(questions[0]?.profileKey).toBeUndefined();
  });
});
