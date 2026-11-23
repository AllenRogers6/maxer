import { describe, expect, it } from 'vitest';
import {
  classifyApplicationQuestionIntent,
  classifyReusableApplicationQuestionCategory,
  getReusableApplicationQuestionKey,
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

  it('recognizes reusable profile questions across employers and ATS wording', () => {
    expect(classifyReusableApplicationQuestionCategory(
      'Are you authorized to work in the location selected above?'
    )).toBe('work_authorization');
    expect(classifyReusableApplicationQuestionCategory(
      'Will you require sponsorship now or in the future?'
    )).toBe('sponsorship');
    expect(classifyReusableApplicationQuestionCategory(
      'If this role offers remote work, do you plan to work remotely?'
    )).toBe('remote_work');
    expect(classifyReusableApplicationQuestionCategory(
      'Select the country or countries you anticipate working in for this role.'
    )).toBe('anticipated_work_countries');

    const authorizationKey = getReusableApplicationQuestionKey('Are you authorized to work in the United States?');
    expect(authorizationKey).toMatch(/^question-[a-f0-9]{20}$/);
    expect(getReusableApplicationQuestionKey('Are you legally authorized to work in this position?'))
      .toBe(authorizationKey);
    expect(getReusableApplicationQuestionKey('Will you need visa sponsorship now or later?'))
      .not.toBe(authorizationKey);
  });

  it('keeps current employer and job title answers scoped to the same employer', () => {
    for (const [prompt, category] of [
      ['Who is your current or previous employer?', 'current_employer'],
      ['What is your current job title?', 'current_job_title'],
      ['What was your most recent position title?', 'current_job_title']
    ] as const) {
      expect(classifyApplicationQuestionIntent(prompt)).toBe(category);
      expect(isEmployerScopedApplicationQuestion(prompt)).toBe(true);
      const employerKey = getReusableApplicationQuestionKey(prompt, 'Example Corp');
      expect(employerKey).toMatch(/^question-[a-f0-9]{20}$/);
      expect(getReusableApplicationQuestionKey(prompt, 'Other Corp')).not.toBe(employerKey);
      expect(getReusableApplicationQuestionKey(prompt)).toBeNull();
    }
  });

  it('does not assign global reusable keys to unclassified employer answers', () => {
    expect(classifyReusableApplicationQuestionCategory('What school did you attend?')).toBeNull();
    expect(getReusableApplicationQuestionKey('What school did you attend?')).toBeNull();
    expect(classifyReusableApplicationQuestionCategory('What is your highest degree?')).toBeNull();
    expect(getReusableApplicationQuestionKey('What is your highest degree?')).toBeNull();
  });

  it('reuses prior-employment answers only for the same employer', () => {
    const prompt = 'Have you ever been employed by this company or an affiliate?';
    const stripeKey = getReusableApplicationQuestionKey(prompt, 'Stripe');
    expect(stripeKey).toMatch(/^question-[a-f0-9]{20}$/);
    expect(getReusableApplicationQuestionKey(prompt, 'Stripe')).toBe(stripeKey);
    expect(getReusableApplicationQuestionKey(prompt, 'Example Corp')).not.toBe(stripeKey);
    expect(getReusableApplicationQuestionKey(prompt)).toBeNull();
  });
});
