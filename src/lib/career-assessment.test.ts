import { describe, expect, it } from 'vitest';
import {
  CAREER_INTERESTS,
  CAREER_QUESTION_COUNT,
  CAREER_QUESTION_GROUPS,
  CAREER_TOTAL_QUESTION_COUNT,
  CAREER_WORK_VALUES,
  calculateCareerRoi,
  calculateWorkValueFit,
  normalizeCareerAssessmentAnswers,
  calculateInterestProfile,
  educationRequirementLevel,
  pearsonInterestMatch,
  validateCareerAssessmentAnswers,
  type CareerAssessmentAnswers,
  type CareerInterestProfile
} from './career-assessment.js';

function completeAnswers(): CareerAssessmentAnswers {
  return {
    ratings: Object.fromEntries(CAREER_QUESTION_GROUPS.flatMap((group) => group.questions.map((question) => [question.id, group.code === 'I' || group.code === 'R' ? 5 : 2]))),
    educationLevel: 'high-school',
    trainingCommitment: 'one-two-years',
    minimumAnnualPay: 60000,
    priority: 'interest'
  };
}

describe('Find My Career assessment', () => {
  it('contains a balanced set of behavior questions across all six interest areas', () => {
    expect(CAREER_QUESTION_GROUPS).toHaveLength(6);
    expect(CAREER_QUESTION_GROUPS.every((group) => group.questions.length === 6)).toBe(true);
    expect(CAREER_QUESTION_COUNT).toBe(36);
    expect(CAREER_INTERESTS.map((interest) => interest.code)).toEqual(['R', 'I', 'A', 'S', 'E', 'C']);
    expect(CAREER_WORK_VALUES).toHaveLength(6);
    expect(CAREER_TOTAL_QUESTION_COUNT).toBe(42);
  });

  it('validates all ratings and contextual answers', () => {
    const answers = completeAnswers();
    expect(validateCareerAssessmentAnswers(answers)).toBe(true);
    expect(validateCareerAssessmentAnswers({ ...answers, ratings: { ...answers.ratings, unknown: 5 } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, ratings: { ...answers.ratings, i1: 6 } })).toBe(false);
    expect(validateCareerAssessmentAnswers({ ...answers, minimumAnnualPay: 500000 })).toBe(false);
  });

  it('normalizes legacy assessments and compares stated work values with occupation data', () => {
    const legacy = completeAnswers();
    const normalized = normalizeCareerAssessmentAnswers(legacy);
    expect(CAREER_WORK_VALUES.every((value) => normalized.workValues?.[value.code] === 3)).toBe(true);
    expect(calculateWorkValueFit(
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 5])),
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 7]))
    )).toBe(100);
    expect(calculateWorkValueFit(
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 1])),
      Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 7]))
    )).toBe(0);
    expect(calculateWorkValueFit(undefined, {})).toBeNull();
  });

  it('calculates the mean interest profile for each category', () => {
    const profile = calculateInterestProfile(completeAnswers().ratings);
    expect(profile.I).toBe(5);
    expect(profile.R).toBe(5);
    expect(profile.A).toBe(2);
  });

  it('compares interest patterns and returns a bounded score', () => {
    const person: CareerInterestProfile = { R: 5, I: 4, A: 2, S: 1, E: 2, C: 4 };
    expect(pearsonInterestMatch(person, person)).toBe(100);
    expect(pearsonInterestMatch(person, { R: 1, I: 2, A: 4, S: 5, E: 4, C: 2 })).toBe(0);
    expect(pearsonInterestMatch(person, { R: 1, I: 2, A: 4, S: 5, E: 4 })).toBe(0);
    expect(pearsonInterestMatch({ R: 3, I: 3, A: 3, S: 3, E: 3, C: 3 }, person)).toBe(50);
  });

  it('maps common education-entry terms to an explainable training level', () => {
    expect(educationRequirementLevel('Bachelor\'s degree')).toBe(4);
    expect(educationRequirementLevel('Postsecondary nondegree award')).toBe(2);
    expect(educationRequirementLevel('No formal educational credential')).toBe(0);
    expect(educationRequirementLevel('Unknown')).toBeNull();
  });

  it('calculates payback and multi-year gross pay difference without assuming a school cost', () => {
    expect(calculateCareerRoi(80000, 50000, 15000)).toEqual({
      annualPayDifference: 30000,
      paybackYears: 0.5,
      fiveYearNetDifference: 135000,
      tenYearNetDifference: 285000
    });
    expect(calculateCareerRoi(40000, 50000, 12000).paybackYears).toBeNull();
    expect(calculateCareerRoi(80000, 50000, 0).paybackYears).toBe(0);
  });
});
