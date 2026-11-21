import { describe, expect, it } from 'vitest';
import {
  classifyApplicationQuestionIntent,
  isEmployerScopedApplicationQuestion
} from './application-question-intents.js';

describe('application question intents', () => {
  it('separates work authorization from future sponsorship requirements', () => {
    expect(classifyApplicationQuestionIntent('Are you legally authorized to work in the United States?')).toBe('work_authorized');
    expect(classifyApplicationQuestionIntent('Will you require sponsorship now or in the future?')).toBe('needs_sponsorship');
    expect(classifyApplicationQuestionIntent('Are you not authorized to work in this location?')).toBe('work_authorization_negated');
    expect(classifyApplicationQuestionIntent('Will you not require sponsorship now or in the future?')).toBe('does_not_need_sponsorship');
  });

  it('classifies prior-employment questions as employer scoped', () => {
    for (const prompt of [
      'Have you ever been employed by Stripe?',
      'Have you previously worked for this company?',
      'Are you a former employee of this organization?'
    ]) {
      expect(classifyApplicationQuestionIntent(prompt)).toBe('prior_employee');
      expect(isEmployerScopedApplicationQuestion(prompt)).toBe(true);
    }
  });

  it('abstains on compound, ambiguous, or unrelated screening questions', () => {
    expect(classifyApplicationQuestionIntent('Are you authorized to work and will you require sponsorship?')).toBe('unknown');
    expect(classifyApplicationQuestionIntent('Do you have a valid driver license?')).toBe('unknown');
    expect(classifyApplicationQuestionIntent('')).toBe('unknown');
  });
});
