import { describe, expect, it } from 'vitest';
import { parseJobContent } from '../job-content.js';
import {
  createBehaviorProfile,
  scoreStructuredJobMatch,
  type BehaviorProfile,
  type CandidateEvidence,
  type MatchingJob,
  type MatchingPreferences
} from './job-matching.js';
import { onetTitleSimilarity } from './onet-title-taxonomy.js';

const candidate: CandidateEvidence = {
  skills: ['JavaScript', 'Node.js', 'SQL'],
  certifications: [],
  education: "Bachelor's degree",
  experience: '5 years of software development experience',
  languages: 'English'
};

const preferences: MatchingPreferences = {
  radiusMiles: 25,
  employmentTypes: ['fulltime'],
  includeRemote: false,
  preferredWorkArrangement: 'onsite',
  includeContract: false,
  minimumPayCents: null,
  searchQuery: '',
  targetTitles: [],
  requiredKeywords: [],
  preferredKeywords: [],
  excludedKeywords: [],
  maxPostingAgeDays: null
};

const job: MatchingJob = {
  title: 'Software Developer',
  employerName: 'Example Technology',
  locationText: 'Bloomington, MN',
  employmentType: 'fulltime',
  employmentRelationship: 'permanent',
  workArrangement: 'onsite',
  descriptionText: 'Software development role. Qualifications: JavaScript, Node.js, and SQL. Day shift.',
  postedAt: new Date().toISOString(),
  status: 'active'
};

const emptyBehavior: BehaviorProfile = {
  positive: {},
  negative: {},
  positiveExamples: 0,
  negativeExamples: 0
};

function score(
  jobOverrides: Partial<MatchingJob> = {},
  preferenceOverrides: Partial<MatchingPreferences> = {},
  options: { behavior?: BehaviorProfile; rates?: Record<string, number>; distanceMiles?: number } = {}
) {
  const currentJob = { ...job, ...jobOverrides };
  const parsed = parseJobContent(currentJob.descriptionText, { title: currentJob.title });
  return scoreStructuredJobMatch({
    job: currentJob,
    preferences: { ...preferences, ...preferenceOverrides },
    candidate,
    parsed,
    remote: currentJob.workArrangement === 'remote',
    distanceMiles: options.distanceMiles ?? 10,
    originAvailable: true,
    behaviorProfile: options.behavior ?? emptyBehavior,
    exchangeRatesToUsd: options.rates ?? { USD: 1 }
  });
}

describe('advanced job matching preferences', () => {
  it('keeps soft requirements and soft exclusions as ranking factors, not hard filters', () => {
    const soft = score({}, {
      softRequiredKeywords: ['active clearance'],
      softExcludedKeywords: ['weekend work']
    });
    expect(soft.excluded).toBe(false);
    expect(soft.breakdown.softPreferences).toBe(0);
    expect(soft.reasons).toContain('Soft requirements not found: active clearance');

    const hard = score({}, { requiredKeywords: ['active clearance'] });
    expect(hard.excluded).toBe(true);
    expect(hard.exclusionReason).toContain('Missing required keywords');
  });

  it('enforces company allow and block lists and boosts preferred employers', () => {
    const blocked = score({}, { blockedCompanies: ['Example Technology'] });
    expect(blocked.excluded).toBe(true);
    expect(blocked.exclusionReason).toBe('Employer is on your block list');

    const notAllowed = score({}, { allowedCompanies: ['Another Employer'] });
    expect(notAllowed.excluded).toBe(true);
    expect(notAllowed.exclusionReason).toBe('Employer is outside your allow list');

    const preferred = score({}, { preferredCompanies: ['Example Technology'] });
    expect(preferred.excluded).toBe(false);
    expect(preferred.breakdown.company).toBe(5);
  });

  it('scores preferred industries and schedule when the posting provides evidence', () => {
    const result = score(
      { title: 'Software Developer', descriptionText: 'Technology software engineering. Overnight third shift.' },
      { preferredIndustries: ['technology'], preferredShifts: ['overnight'] }
    );
    expect(result.breakdown.industry).toBe(5);
    expect(result.breakdown.schedule).toBe(5);
    expect(result.reasons).toContain('Schedule matches your shift preferences');
  });

  it('uses saved/applied examples as positive signals and hidden examples as negative signals', () => {
    const behavior = createBehaviorProfile([
      { title: 'Software Engineer', descriptionText: 'Skills: JavaScript and Node.js.', state: 'applied' },
      { title: 'Software Developer', descriptionText: 'Skills: SQL and TypeScript.', state: 'saved' },
      { title: 'Retail Sales Associate', descriptionText: 'Retail merchandising and point of sale.', state: 'hidden' }
    ]);
    const software = score({
      title: 'Software Developer',
      descriptionText: 'Software development. JavaScript, Node.js, and SQL.'
    }, {}, { behavior });
    const retail = score({
      title: 'Retail Sales Associate',
      descriptionText: 'Retail merchandising and point of sale.'
    }, {}, { behavior });
    expect(software.breakdown.behavior).toBeGreaterThan(retail.breakdown.behavior ?? 3);
    expect(software.reasons).toContain('Similar to roles you have saved or applied to');
    expect(retail.reasons).toContain('Similar to roles you have hidden');
  });

  it('converts international annual compensation using the cached USD reference rate', () => {
    const result = score({
      payMinCents: 10_000_000,
      payMaxCents: 12_000_000,
      payPeriod: 'year',
      currency: 'CAD'
    }, { minimumPayCents: 3_000 }, { rates: { USD: 1, CAD: 0.75 } });
    expect(result.breakdown.pay).toBe(10);
    expect(result.excluded).toBe(false);
  });

  it('decays location fit as estimated commute time increases', () => {
    const short = score({}, { maxCommuteMinutes: 15 }, { distanceMiles: 20 });
    const long = score({}, { maxCommuteMinutes: 90 }, { distanceMiles: 20 });
    expect(short.breakdown.location).toBeLessThan(long.breakdown.location ?? 0);
  });

  it('uses O*NET-aligned occupation aliases and reduces cross-seniority title matches', () => {
    expect(onetTitleSimilarity('Customer Support Agent', 'Customer Service Representative')).toBe(1);
    const aligned = score({ title: 'Customer Support Agent' }, { targetTitles: ['Customer Service Representative'] });
    const seniorityMismatch = score(
      { title: 'Senior Customer Support Agent' },
      { targetTitles: ['Junior Customer Service Representative'] }
    );
    expect(aligned.breakdown.targetRole).toBe(14);
    expect(seniorityMismatch.breakdown.targetRole).toBeLessThan(aligned.breakdown.targetRole ?? 0);
  });
});
