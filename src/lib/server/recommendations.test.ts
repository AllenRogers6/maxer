import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { createBehaviorProfile } from './job-matching.js';
import { assessJobQuality, cosineSimilarity, getOnetOccupationSkillProfile, onetSimilarity } from './recommendation-platform.js';
import {
  diversifyRecommendations,
  rankRecommendations,
  type RecommendationJob,
  type RecommendationProfile,
  type RankedRecommendation
} from './recommendations.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-recommendations-test-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
}, 30000);

afterAll(() => {
  if (testDirectory) getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

const baselineRecommendationProfile: RecommendationProfile = {
  targetTitles: ['IT Support Specialist'],
  searchTerms: ['technical support'],
  skills: ['Windows', 'Active Directory', 'Troubleshooting'],
  preferredKeywords: ['training'],
  preferredCompanies: [],
  savedEmployers: ['Northstar Health'],
  savedJobs: [{ title: 'Help Desk Technician', employerName: 'Northstar Health', strength: 2, ageDays: 5 }],
  savedPayBaselineCents: 2200,
  positiveTerms: { help: 2, desk: 2, windows: 3, troubleshooting: 2 },
  negativeTerms: {},
  feedback: [],
  minimumPayCents: 2000,
  maxCommuteMinutes: 45,
  focus: 'balanced',
  includeStretchRoles: true,
  explorationPercent: 10,
  lastExposureAt: '2026-11-10T12:00:00.000Z'
};

function job(overrides: Partial<RecommendationJob> = {}): RecommendationJob {
  return {
    id: 'job-1',
    title: 'IT Support Specialist',
    employerName: 'Northstar Health',
    sourceNames: 'Greenhouse',
    locationText: 'Minneapolis, MN',
    distanceMiles: 5,
    descriptionText: 'Provide Windows, Active Directory, troubleshooting, and technical support. Training is provided.',
    payMinCents: 2400,
    payMaxCents: 3000,
    payPeriod: 'hour',
    currency: 'USD',
    postedAt: '2026-11-12T12:00:00.000Z',
    firstSeenAt: '2026-11-12T12:00:00.000Z',
    lastSeenAt: '2026-11-13T12:00:00.000Z',
    lastVerifiedAt: '2026-11-13T12:00:00.000Z',
    status: 'active',
    score: 82,
    breakdownJson: JSON.stringify({ targetRole: 12, resumeSkills: 12, pay: 9, location: 9, confidence: 90 }),
    requirementMatchesJson: JSON.stringify([
      { category: 'skills', importance: 'must', status: 'matched' },
      { category: 'skills', importance: 'should', status: 'matched' }
    ]),
    applyUrl: 'https://jobs.example.com/apply/1',
    sourceUrl: 'https://jobs.example.com/1',
    ...overrides
  };
}

describe('recommendation behavior signals', () => {
  it('preserves exact O*NET aliases through the current similarity lookup', () => {
    expect(onetSimilarity('Customer Service Rep', 'Customer Support Agent')).toBe(1);
    expect(onetSimilarity('Help Desk Analyst', 'Computer User Support Specialists')).toBe(1);
    expect(onetSimilarity('Warehouse Worker', 'Retail Salesperson')).toBe(0);
  });

  it('loads transferable and software skill signals for a title-matched O*NET occupation', () => {
    const client = getDatabase().sqlite;
    const code = '43-4051.00';
    client.prepare('INSERT OR IGNORE INTO onet_occupations(code,title,description) VALUES(?,?,?)')
      .run(code, 'Customer Service Representatives', 'Assist customers and resolve inquiries.');
    client.prepare('INSERT OR REPLACE INTO onet_occupation_transferable_skills(occupation_code,element_id,skill_name,importance_score,level_score) VALUES(?,?,?,?,?)')
      .run(code, '2.B.1.a', 'Active Listening', 4.5, 4.2);
    client.prepare('INSERT OR IGNORE INTO onet_occupation_software_skills(occupation_code,element_id,software_skill,hot_technology,in_demand) VALUES(?,?,?,?,?)')
      .run(code, '2.A.1', 'Microsoft Excel', 0, 1);

    const profile = getOnetOccupationSkillProfile('Customer Service Rep');
    expect(profile?.occupationTitle).toBe('Customer Service Representatives');
    expect(profile?.skills).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Active Listening', importanceScore: 4.5, kind: 'transferable' }),
      expect.objectContaining({ name: 'Microsoft Excel', importanceScore: 5, kind: 'software' })
    ]));
  });

  it('returns no occupational profile for an unrecognized job title', () => {
    expect(getOnetOccupationSkillProfile('Unmatched Role That Does Not Exist')).toBeNull();
  });
  it('weights positive application outcomes more strongly and decays older behavior', () => {
    const behaviorProfile = createBehaviorProfile([
      { title: 'Data Analyst', descriptionText: 'SQL and Python reporting', state: 'saved', ageDays: 0 },
      { title: 'Data Analyst', descriptionText: 'SQL and Python reporting', state: 'offer', ageDays: 0 },
      { title: 'Data Analyst', descriptionText: 'SQL and Python reporting', state: 'saved', ageDays: 120 },
      { title: 'Warehouse Associate', descriptionText: 'Inventory and shipping', state: 'hidden', ageDays: 0 }
    ]);
    expect(behaviorProfile.positive.analyst).toBeCloseTo(1.6 + 3.8 + 0.8);
    expect(behaviorProfile.negative.warehouse).toBeCloseTo(2);
    expect(behaviorProfile.positiveExamples).toBe(3);
    expect(behaviorProfile.negativeExamples).toBe(1);
  });
});

describe('recommendation ranking', () => {
  it('generates separate recommendation sections with specific reasons and fit labels', () => {
    const recentCandidates = Array.from({ length: 5 }, (_, index) => job({
      id: 'new-' + index,
      title: 'IT Support Specialist',
      employerName: 'New Employer ' + index,
      score: 84 - index * 3,
      firstSeenAt: '2026-11-13T10:00:00.000Z'
    }));
    const savedCandidates = Array.from({ length: 5 }, (_, index) => job({
      id: 'saved-similar-' + index,
      title: 'Help Desk Technician',
      employerName: 'Saved Employer ' + index,
      score: 78 - index * 3,
      firstSeenAt: '2026-11-11T10:00:00.000Z'
    }));
    const stretch = job({
      id: 'stretch-role',
      title: 'Network Support Trainee',
      employerName: 'Lakeside Services',
      score: 35,
      firstSeenAt: '2026-11-10T10:00:00.000Z',
      breakdownJson: JSON.stringify({ targetRole: 5, resumeSkills: 7, pay: 7, location: 7, confidence: 65 }),
      requirementMatchesJson: JSON.stringify([
        { category: 'skills', importance: 'must', status: 'matched' },
        { category: 'skills', importance: 'must', status: 'not_matched' }
      ])
    });
    const candidates = [
      ...Array.from({ length: 5 }, (_, index) => job({
        id: 'top-' + index,
        title: 'IT Support Specialist',
        employerName: 'Established Employer ' + index,
        score: 96 - index * 2,
        firstSeenAt: '2026-11-10T10:00:00.000Z'
      })),
      ...recentCandidates,
      ...savedCandidates,
      stretch
    ];
    const sections = rankRecommendations(candidates, {
      ...baselineRecommendationProfile,
      lastExposureAt: '2026-11-12T12:00:00.000Z'
    }, Date.parse('2026-11-13T18:00:00.000Z'));

    expect(sections.map((section) => section.id)).toEqual(expect.arrayContaining([
      'top-picks', 'new-since-visit', 'because-saved', 'stretch-roles', 'skills-match'
    ]));
    const top = sections.find((section) => section.id === 'top-picks')?.jobs ?? [];
    expect(top[0]?.reason).toContain('Matches a target role');
    expect(top[0]?.fitLabel).toBe('Strong fit');
    expect(sections.find((section) => section.id === 'because-saved')?.jobs.length).toBeGreaterThan(0);
    expect(sections.find((section) => section.id === 'new-since-visit')?.jobs.length).toBeGreaterThan(0);
    expect(sections.find((section) => section.id === 'stretch-roles')?.jobs.length).toBeGreaterThan(0);
  });

  it('uses qualification coverage in recommendation fit independently of match-bar visibility', () => {
    const enabled = rankRecommendations([job({
      id: 'qualification-enabled',
      breakdownJson: JSON.stringify({
        qualification: 20,
        qualificationConfidence: 0,
        'signal:qualification': 20,
        'signal:role': 90,
        confidence: 40
      }),
      requirementMatchesJson: JSON.stringify([
        { category: 'experience', importance: 'must', status: 'unknown' }
      ])
    })], baselineRecommendationProfile, Date.parse('2026-11-13T18:00:00.000Z'));
    const disabled = rankRecommendations([job({
      id: 'qualification-disabled',
      breakdownJson: JSON.stringify({
        qualification: 20,
        'signal:role': 90,
        confidence: 40
      }),
      requirementMatchesJson: JSON.stringify([
        { category: 'experience', importance: 'must', status: 'unknown' }
      ])
    })], baselineRecommendationProfile, Date.parse('2026-11-13T18:00:00.000Z'));
    const find = (sections: ReturnType<typeof rankRecommendations>, id: string) =>
      sections.flatMap((section) => section.jobs).find((item) => item.job.id === id);
    expect(find(enabled, 'qualification-enabled')?.qualificationScore).toBe(20);
    expect(find(disabled, 'qualification-disabled')?.qualificationScore).toBe(20);
  });

  it('diversifies repeated employers while preserving score order when options are independent', () => {
    const make = (id: string, employerName: string, score: number): RankedRecommendation => ({
      job: job({ id, employerName }),
      recommendationScore: score,
      relevanceScore: score,
      qualificationScore: score,
      fitLabel: 'Strong fit',
      reason: 'Role match',
      reasons: ['Role match'],
      relatedSavedTitle: null,
      isNew: false,
      hasHigherPay: false,
      companyAffinity: false,
      skillsMatch: false,
      exploration: false,
      listingSignalCount: 0
    });
    const selected = diversifyRecommendations([
      make('a', 'Same Employer', 99),
      make('b', 'Same Employer', 98),
      make('c', 'Same Employer', 97),
      make('d', 'Different Employer', 75)
    ], 3, 1);
    expect(selected.map((item) => item.job.id)).toEqual(['a', 'd']);
  });

  it('uses the selected focus to prioritize available pay signals', () => {
    const lowRelevance = job({
      id: 'job-pay',
      title: 'Operations Coordinator',
      employerName: 'Pay Forward Inc',
      score: 62,
      payMinCents: 4200,
      payMaxCents: 5000,
      breakdownJson: JSON.stringify({ resumeSkills: 8, pay: 10, location: 5, confidence: 75 })
    });
    const fit = job({
      id: 'job-fit',
      title: 'IT Support Specialist',
      employerName: 'Northstar Health',
      score: 88,
      breakdownJson: JSON.stringify({ targetRole: 14, resumeSkills: 13, pay: 5, location: 9, confidence: 90 })
    });
    const balanced = rankRecommendations([lowRelevance, fit], baselineRecommendationProfile, Date.parse('2026-11-13T18:00:00.000Z'));
    const pay = rankRecommendations([lowRelevance, fit], { ...baselineRecommendationProfile, focus: 'pay' }, Date.parse('2026-11-13T18:00:00.000Z'));
    expect(balanced[0]?.jobs[0]?.job.id).toBe('job-fit');
    expect(pay[0]?.jobs[0]?.job.id).toBe('job-pay');
  });

  it('applies recent user feedback without treating unviewed jobs as negative', () => {
    const baseline = rankRecommendations([
      job({ id: 'same-company', employerName: 'Northstar Health', title: 'IT Support Specialist' }),
      job({ id: 'other-company', employerName: 'Another Employer', title: 'IT Support Specialist' })
    ], baselineRecommendationProfile, Date.parse('2026-11-13T18:00:00.000Z'));
    const adjusted = rankRecommendations([
      job({ id: 'same-company', employerName: 'Northstar Health', title: 'IT Support Specialist' }),
      job({ id: 'other-company', employerName: 'Another Employer', title: 'IT Support Specialist' })
    ], {
      ...baselineRecommendationProfile,
      feedback: [{
        reason: 'wrong_company',
        title: 'IT Support Specialist',
        employerName: 'Northstar Health',
        ageDays: 1
      }]
    }, Date.parse('2026-11-13T18:00:00.000Z'));

    const score = (sections: typeof baseline, id: string) =>
      sections.flatMap((section) => section.jobs).find((item) => item.job.id === id)?.recommendationScore ?? 0;
    expect(score(adjusted, 'same-company')).toBeLessThan(score(baseline, 'same-company'));
    expect(score(adjusted, 'other-company')).toBeGreaterThan(score(adjusted, 'same-company'));
  });
});


describe('recommendation quality and learning safeguards', () => {
  it('does not interpret employer rejection or withdrawal as evidence of preferred role keywords', () => {
    const behaviorProfile = createBehaviorProfile([
      { title: 'Data Analyst', descriptionText: 'SQL and Python reporting', state: 'rejected', ageDays: 0 },
      { title: 'Data Analyst', descriptionText: 'SQL and Python reporting', state: 'withdrawn', ageDays: 0 },
      { title: 'Data Analyst', descriptionText: 'SQL and Python reporting', state: 'saved', ageDays: 180 }
    ], 180);
    expect(behaviorProfile.positiveExamples).toBe(1);
    expect(behaviorProfile.negativeExamples).toBe(0);
    expect(behaviorProfile.positive.analyst).toBeCloseTo(0.8);
    expect(behaviorProfile.negative.analyst).toBeUndefined();
  });

  it('detects high-severity payment and fake-check patterns without claiming certainty', () => {
    const result = assessJobQuality({
      id: 'quality-job',
      title: 'Remote Assistant',
      employerName: 'Unknown Recruiter',
      descriptionText: 'Pay to apply. Application fee required. After the interview, cash this check and refund the difference.',
      locationText: null,
      payMinCents: null,
      payMaxCents: null,
      sourceUrl: 'https://jobs.example.com/posting',
      applyUrl: 'https://apply.example.net/job'
    });
    expect(result.riskLevel).toBe('critical');
    expect(result.signals.map((item) => item.code)).toEqual(expect.arrayContaining(['candidate_fee', 'fake_check', 'source_apply_domain_mismatch']));
    expect(result.score).toBeLessThan(30);
  });

  it('flags screening fees and requests for sensitive data before an interview', () => {
    const result = assessJobQuality({
      id: 'premature-data-job',
      title: 'Remote Office Assistant',
      employerName: 'Unverified Hiring Group',
      descriptionText: 'Before an interview, applicants must provide their Social Security number and bank account details. A background check fee is required to continue. Responsibilities include scheduling appointments and maintaining records.',
      locationText: 'Remote, US',
      payMinCents: null,
      payMaxCents: null,
      sourceUrl: 'https://jobs.example.com/posting',
      applyUrl: 'https://jobs.example.com/apply'
    });
    expect(result.riskLevel).toBe('critical');
    expect(result.signals.map((item) => item.code)).toEqual(expect.arrayContaining(['candidate_fee', 'premature_sensitive_data']));
  });

  it('does not flag ordinary job duties involving gift cards or wire transfers', () => {
    const result = assessJobQuality({
      id: 'legitimate-retail-job',
      title: 'Retail Banking Associate',
      employerName: 'Community Bank',
      descriptionText: 'Assist customers with deposits, withdrawals, wire transfers, and gift card purchases. Follow the bank procedures for identity verification, transaction records, and customer service. Previous retail or banking experience is preferred.',
      locationText: 'Minneapolis, MN',
      payMinCents: 2200,
      payMaxCents: 2800,
      sourceUrl: 'https://jobs.example.com/posting',
      applyUrl: 'https://jobs.example.com/apply'
    });
    expect(result.signals.map((item) => item.code)).not.toContain('money_transfer');
  });

  it('calculates cosine similarity and rejects vectors with incompatible dimensions', () => {
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1);
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([0, 1]))).toBeCloseTo(0);
    expect(cosineSimilarity(new Float32Array([1]), new Float32Array([1, 0]))).toBe(0);
  });
});
