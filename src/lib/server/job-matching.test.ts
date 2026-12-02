import { describe, expect, it } from 'vitest';
import { parseJobContent } from '../job-content.js';
import {
  createBehaviorProfile,
  DEFAULT_MATCH_SCORING_SIGNALS,
  scoreStructuredJobMatch,
  sanitizeMatchScoringSignals,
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
  options: { behavior?: BehaviorProfile; rates?: Record<string, number>; distanceMiles?: number | null; candidate?: CandidateEvidence; roleSkillProfile?: { occupationTitle: string; skills: Array<{ name: string; importanceScore: number }> } } = {}
) {
  const currentJob = { ...job, ...jobOverrides };
  const parsed = parseJobContent(currentJob.descriptionText, { title: currentJob.title });
  return scoreStructuredJobMatch({
    job: currentJob,
    preferences: { ...preferences, ...preferenceOverrides },
    candidate: options.candidate ?? candidate,
    parsed,
    remote: currentJob.workArrangement === 'remote',
    distanceMiles: options.distanceMiles ?? 10,
    originAvailable: true,
    behaviorProfile: options.behavior ?? emptyBehavior,
    ...(options.roleSkillProfile ? { roleSkillProfile: options.roleSkillProfile } : {}),
    exchangeRatesToUsd: options.rates ?? { USD: 1 }
  });
}

describe('match scoring signal preferences', () => {
  it('sanitizes built-in and custom signals and rejects duplicate names', () => {
    const signals = sanitizeMatchScoringSignals([
      { id: 'qualification', enabled: false, weight: 0 },
      { id: 'custom-12345678', label: 'Portfolio work', type: 'custom', enabled: true, weight: 150, terms: ['portfolio', 'case study'] },
      { id: 'custom-abcdefgh', label: 'portfolio WORK', type: 'custom', enabled: true, weight: 20, terms: ['projects'] },
      { id: 'custom-invalid', label: 'Invalid', type: 'custom', enabled: true, weight: 10, terms: ['term'] }
    ]);
    expect(signals.find((signal) => signal.id === 'qualification')).toMatchObject({
      enabled: false, weight: 0
    });
    expect(signals.filter((signal) => signal.type === 'custom')).toEqual([
      expect.objectContaining({
        id: 'custom-12345678',
        label: 'Portfolio work',
        enabled: true,
        weight: 100,
        terms: ['portfolio', 'case study']
      })
    ]);
  });
});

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
  it('allows pay and posting-age preferences to be softened independently', () => {
    const lowPayJob = { payMinCents: 1_000_000, payMaxCents: 1_500_000, payPeriod: 'year', currency: 'USD' };
    const hardPay = score(lowPayJob, { minimumPayCents: 3_000, minimumPayHard: true });
    const softPay = score(lowPayJob, { minimumPayCents: 3_000, minimumPayHard: false });
    expect(hardPay.excluded).toBe(true);
    expect(softPay.excluded).toBe(false);
    expect(softPay.breakdown.pay).toBeGreaterThan(0);
    const oldPosting = { postedAt: new Date(Date.now() - 60 * 86400000).toISOString() };
    expect(score(oldPosting, { maxPostingAgeDays: 7, maxPostingAgeHard: true }).excluded).toBe(true);
    const softAge = score(oldPosting, { maxPostingAgeDays: 7, maxPostingAgeHard: false });
    expect(softAge.excluded).toBe(false);
    expect(softAge.reasons).toContain('Posting is older than your preferred age (soft ranking penalty)');
  });

  it('can make commute and work arrangement hard requirements', () => {
    const commute = score({}, { maxCommuteMinutes: 15, maxCommuteHard: true }, { distanceMiles: 20 });
    expect(commute.excluded).toBe(true);
    expect(commute.exclusionReason).toBe('Estimated commute exceeds your hard limit');

    const arrangement = score(
      { workArrangement: 'remote', locationText: 'Remote' },
      { includeRemote: true, preferredWorkArrangement: 'onsite', workArrangementHard: true },
      { distanceMiles: null }
    );
    expect(arrangement.excluded).toBe(true);
    expect(arrangement.exclusionReason).toBe('Work arrangement does not match your required preference');
  });

  it('calculates relevant experience from dated roles without double-counting overlap', () => {
    const result = score({
      title: 'Visual Designer',
      descriptionText: 'Required qualifications:\n- 5+ years of visual design experience shipping consumer product work.'
    }, {}, {
      candidate: {
        skills: ['Figma', 'Typography'],
        certifications: [],
        education: "Bachelor's degree",
        experience: '',
        languages: 'English',
        experienceEntries: [
          { title: 'Visual Designer', organization: 'Studio A', startDate: 'Jan 2020', endDate: 'Dec 2022', text: 'Visual design for consumer products and typography.' },
          { title: 'Senior Visual Designer', organization: 'Studio B', startDate: 'Jan 2022', endDate: 'Present', text: 'Led visual design across product surfaces.' }
        ]
      }
    });
    expect(result.requirementMatches.some((item) => item.category === 'experience' && item.status === 'matched')).toBe(true);
  });

  it('penalizes a confirmed shortfall in a required experience threshold', () => {
    const result = score({
      title: 'Visual Designer',
      descriptionText: 'Required qualifications:\n- 5+ years of visual design experience.'
    }, {}, {
      candidate: {
        skills: ['Figma'],
        certifications: [],
        education: '',
        experience: '',
        languages: '',
        experienceEntries: [
          { title: 'Visual Designer', organization: 'Studio A', startDate: 'Jan 2024', endDate: 'Present', text: 'Created visual design and product layouts.' }
        ]
      }
    });
    expect(result.requirementMatches.some((item) => item.category === 'experience' && item.status === 'not_matched')).toBe(true);
    expect(result.score).toBeLessThanOrEqual(49);
    expect(result.reasons.some((reason) => reason.includes('Score limited because confirmed evidence'))).toBe(true);
  });

  it('does not count unrelated dated experience toward a domain-specific requirement', () => {
    const result = score({
      title: 'Visual Designer',
      descriptionText: 'Required qualifications:\n- 5+ years of visual design experience.'
    }, {}, {
      candidate: {
        skills: ['JavaScript'],
        certifications: [],
        education: '',
        experience: '',
        languages: '',
        experienceEntries: [
          { title: 'Software Engineer', organization: 'Studio A', startDate: 'Jan 2015', endDate: 'Present', text: 'Software engineering and backend development.' }
        ]
      }
    });
    expect(result.requirementMatches.some((item) => item.category === 'experience' && item.status === 'not_matched' && item.hardKnockout)).toBe(true);
    expect(result.score).toBeLessThanOrEqual(49);
  });

  it('caps a match when confirmed education is below an explicit required level', () => {
    const result = score({
      title: 'Accounting Manager',
      descriptionText: 'Required Qualifications\n- Bachelor\'s degree in accounting is required.'
    }, {}, {
      candidate: {
        skills: ['Excel'],
        certifications: [],
        education: 'High School Diploma',
        experience: '',
        languages: ''
      }
    });
    expect(result.requirementMatches.some((item) =>
      item.category === 'education' && item.status === 'not_matched' && item.hardKnockout
    )).toBe(true);
    expect(result.score).toBeLessThanOrEqual(49);
  });

  it('keeps relevant but undated work history unknown instead of assuming an experience gap', () => {
    const result = score({
      title: 'Visual Designer',
      descriptionText: 'Required qualifications:\n- 5+ years of visual design experience.'
    }, {}, {
      candidate: {
        skills: [],
        certifications: [],
        education: '',
        experience: '',
        languages: '',
        experienceEntries: [
          { title: 'Software Engineer', organization: 'Studio A', startDate: 'Jan 2015', endDate: 'Present', text: 'Software engineering.' },
          { title: 'Visual Designer', organization: 'Studio B', startDate: null, endDate: null, text: 'Visual design for consumer products.' }
        ]
      }
    });
    expect(result.requirementMatches.some((item) =>
      item.category === 'experience' && item.status === 'unknown' && !item.hardKnockout
    )).toBe(true);
    expect(result.reasons.some((reason) => reason.startsWith('Score limited because'))).toBe(false);
  });

  it('extracts role-specific experience and creative qualifications from full job descriptions', () => {
    const parsed = parseJobContent([
      'About the role',
      'Required Qualifications',
      '- 5+ years of visual design experience shipping consumer product work, with a portfolio spanning multiple product surfaces.',
      '- Deep command of typography, layout, color, and composition, evidenced by shipped work at scale.',
      '- Track record of directing motion design or illustration work from concept to delivery.',
      '- Fluency in Figma, Adobe Creative Suite, and prototyping tools.',
      '- Experience presenting creative strategy to senior leaders and building support across functions.',
      '- Utilizes generative AI responsibly, maintaining human oversight to deliver business-ready outputs.',
      '- Job ID: P79277',
      'About Coinbase',
      'Coinbase is a remote-first, but not remote-only company.'
    ].join('\n'), { title: 'Senior Visual Designer' });
    expect(parsed.experienceRequirements.some((item) =>
      item.min === 5 && /visual design/i.test(item.subject ?? '')
    )).toBe(true);
    expect(parsed.extractedSkills.map((skill) => skill.name)).toEqual(expect.arrayContaining([
      'Visual design', 'Typography', 'Color theory', 'Motion design', 'Illustration',
      'Figma', 'Adobe Creative Suite', 'Prototyping', 'Creative strategy', 'Generative AI'
    ]));
    expect(parsed.items.some((item) => /P79277|remote-first/i.test(item.text))).toBe(false);
    const scored = score({
      title: 'Senior Visual Designer',
      descriptionText: [
        'Required Qualifications',
        '- 5+ years of visual design experience shipping consumer product work, with a portfolio spanning multiple product surfaces.',
        '- Fluency in Figma, Adobe Creative Suite, and prototyping tools.',
        '- Job ID: P79277',
        'About Coinbase',
        'Coinbase is a remote-first, but not remote-only company.'
      ].join('\n')
    }, {}, {
      candidate: {
        skills: ['Figma', 'Adobe Creative Suite'],
        certifications: [],
        education: '',
        experience: '',
        languages: '',
        portfolioUrl: 'https://portfolio.example',
        experienceEntries: [
          { title: 'Visual Designer', organization: 'Studio A', startDate: 'Jan 2020', endDate: 'Dec 2021', text: 'Visual design for consumer product surfaces.' }
        ]
      }
    });
    expect(scored.requirementMatches.some((item) => item.category === 'experience' && item.status === 'not_matched')).toBe(true);
    expect(scored.requirementMatches.some((item) => item.requirement.includes('P79277'))).toBe(false);
    expect(scored.requirementMatches.some((item) => item.category === 'workArrangement')).toBe(false);
    expect(scored.score).toBeLessThanOrEqual(49);
  });

  it('penalizes unlisted required skills without assuming the candidate is unqualified', () => {
    const result = score({
      title: 'Product Designer',
      descriptionText: 'Required Qualifications\n- Figma experience is required.'
    }, {}, {
      candidate: {
        skills: ['JavaScript'],
        certifications: [],
        education: '',
        experience: '',
        languages: ''
      }
    });
    const figma = result.requirementMatches.find((item) => item.category === 'skills' &&
      item.requirement === 'Figma');
    expect(figma?.status).toBe('not_matched');
    expect(figma?.hardKnockout).toBe(false);
    expect(result.reasons.some((reason) => reason.startsWith('Score limited because'))).toBe(false);
  });

  it('does not treat preferred skills as hard qualification failures', () => {
    const result = score({
      title: 'Product Designer',
      descriptionText: 'Preferred Qualifications\n- Familiarity with Figma and Adobe Creative Suite.'
    }, {}, {
      candidate: {
        skills: ['JavaScript'],
        certifications: [],
        education: '',
        experience: '',
        languages: ''
      }
    });
    const preferredFigma = result.requirementMatches.find((item) => item.category === 'skills' &&
      item.requirement === 'Figma');
    expect(preferredFigma?.importance).toBe('should');
    expect(preferredFigma?.hardKnockout).toBe(false);
    expect(result.reasons.some((reason) => reason.startsWith('Score limited because'))).toBe(false);
  });

  it('keeps missing resume evidence distinct from a confirmed qualification failure', () => {
    const result = score({
      title: 'Visual Designer',
      descriptionText: 'Required qualifications:\n- 5+ years of visual design experience.'
    }, {}, {
      candidate: { skills: [], certifications: [], education: '', experience: '', languages: '' }
    });
    expect(result.requirementMatches.some((item) => item.category === 'experience' && item.status === 'unknown')).toBe(true);
    expect(result.requirementMatches.some((item) => item.category === 'experience' && item.hardKnockout && item.status === 'not_matched')).toBe(false);
    expect(result.breakdown.qualification).toBe(20);
    expect(result.breakdown.qualificationConfidence).toBe(0);
    expect(result.breakdown.confidence).toBeLessThan(100);
    expect(result.score).toBeLessThan(75);
  });

  it('lets users disable qualification scoring and give a custom signal priority', () => {
    const signals = DEFAULT_MATCH_SCORING_SIGNALS.map((signal) => ({
      ...signal,
      enabled: signal.id === 'role',
      weight: signal.id === 'role' ? 100 : 0
    }));
    const result = score({
      title: 'Visual Designer',
      descriptionText: 'Required qualifications:\n- 5+ years of visual design experience.'
    }, { targetTitles: ['Visual Designer'], matchScoringSignals: signals }, {
      candidate: { skills: [], certifications: [], education: '', experience: '', languages: '' }
    });
    expect(result.score).toBe(100);
    const custom = score({
      title: 'Portfolio Operations Specialist',
      descriptionText: 'Required qualifications: portfolio review and case studies.'
    }, {
      matchScoringSignals: [
        ...DEFAULT_MATCH_SCORING_SIGNALS.map((signal) => ({ ...signal, enabled: false, weight: 0 })),
        { id: 'custom-12345678', label: 'Portfolio work', type: 'custom', enabled: true, weight: 100, terms: ['portfolio', 'case studies'] }
      ]
    }, {
      candidate: { ...candidate, projects: 'Portfolio case studies and shipped work.' }
    });
    expect(custom.score).toBeGreaterThan(0);
    expect(custom.breakdown['custom:Portfolio work']).toBeDefined();
  });

  it('removes job identifiers and contextual remote posture from qualification alignment', () => {
    const result = score({
      title: 'Visual Designer',
      descriptionText: 'Required qualifications:\n- 5+ years of visual design experience.\n- Job ID: P79277\nAbout the company:\nCoinbase is a remote-first, but not remote-only company.'
    });
    expect(result.requirementMatches.some((item) => item.requirement.includes('P79277'))).toBe(false);
    expect(result.requirementMatches.some((item) => item.category === 'workArrangement')).toBe(false);
  });

  it('can require a preferred industry or disclosed shift', () => {
    const industry = score({}, {
      preferredIndustries: ['healthcare'],
      preferredIndustriesHard: true
    });
    expect(industry.excluded).toBe(true);
    expect(industry.exclusionReason).toBe('Industry does not match your hard filter');

    const shift = score(
      { descriptionText: 'Software development role. Day shift.' },
      { preferredShifts: ['overnight'], preferredShiftsHard: true }
    );
    expect(shift.excluded).toBe(true);
    expect(shift.exclusionReason).toBe('Schedule does not match your hard filter');
  });

  it('uses O*NET occupational skills as a lower-confidence estimate for title-only postings', () => {
    const candidateWithTransferableSkills: CandidateEvidence = {
      skills: ['Customer Service', 'Teamwork & Collaboration', 'Communication', 'Time Management'],
      certifications: [], education: '', experience: '', languages: ''
    };
    const result = score(
      { title: 'Customer Service Representative', descriptionText: null },
      { targetTitles: ['Customer Service Representative'] },
      {
        candidate: candidateWithTransferableSkills,
        roleSkillProfile: {
          occupationTitle: 'Customer Service Representatives',
          skills: [
            { name: 'Service Orientation', importanceScore: 4.5 },
            { name: 'Active Listening', importanceScore: 4 },
            { name: 'Speaking', importanceScore: 3.5 },
            { name: 'Coordination', importanceScore: 3 },
            { name: 'Time Management', importanceScore: 3 }
          ]
        }
      }
    );

    expect(result.breakdown.occupationalSkills).toBeGreaterThan(0);
    expect(result.reasons.some((reason) => reason.includes('O*NET-based estimate'))).toBe(true);
    expect(result.requirementMatches).toHaveLength(0);
  });

  it('does not apply occupational estimates when an employer description exists', () => {
    const result = score(
      { title: 'Customer Service Representative', descriptionText: 'Respond to customer inquiries and resolve billing questions.' },
      { targetTitles: ['Customer Service Representative'] },
      { roleSkillProfile: {
        occupationTitle: 'Customer Service Representatives',
        skills: [{ name: 'Service Orientation', importanceScore: 4.5 }]
      } }
    );

    expect(result.breakdown).not.toHaveProperty('occupationalSkills');
    expect(result.reasons.some((reason) => reason.includes('O*NET-based estimate'))).toBe(false);
  });

});
