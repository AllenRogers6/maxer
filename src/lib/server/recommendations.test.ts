import { describe, expect, it } from 'vitest';
import {
  diversifyRecommendations,
  rankRecommendations,
  type RecommendationJob,
  type RecommendationProfile,
  type RankedRecommendation
} from './recommendations.js';

const profile: RecommendationProfile = {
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

describe('recommendation ranking', () => {
  it('generates separate recommendation sections with specific reasons and fit labels', () => {
    const candidates = [
      job(),
      ...Array.from({ length: 7 }, (_, index) => job({
        id: 'related-' + index,
        title: index % 2 === 0 ? 'Help Desk Technician' : 'IT Support Associate',
        employerName: 'Employer ' + index,
        score: 88 - index * 5,
        firstSeenAt: '2026-11-13T10:00:00.000Z',
        breakdownJson: JSON.stringify({ targetRole: 11, resumeSkills: 11, pay: 9, location: 8, confidence: 85 })
      })),
      job({
        id: 'stretch-role',
        title: 'IT Support Associate',
        employerName: 'Lakeside Services',
        score: 48,
        breakdownJson: JSON.stringify({ targetRole: 8, resumeSkills: 4, pay: 8, location: 8, confidence: 70 }),
        requirementMatchesJson: JSON.stringify([
          { category: 'skills', importance: 'must', status: 'matched' },
          { category: 'skills', importance: 'must', status: 'not_matched' },
          { category: 'skills', importance: 'should', status: 'not_matched' }
        ])
      })
    ];
    const sections = rankRecommendations(candidates, profile, Date.parse('2026-11-13T18:00:00.000Z'));

    expect(sections.map((section) => section.id)).toEqual(expect.arrayContaining([
      'top-picks', 'new-since-visit', 'because-saved', 'stretch-roles'
    ]));
    const top = sections.find((section) => section.id === 'top-picks')?.jobs ?? [];
    expect(top[0]?.reason).toContain('Matches a target role');
    expect(top[0]?.fitLabel).toBe('Strong fit');
    expect(sections.find((section) => section.id === 'because-saved')?.jobs.length).toBeGreaterThan(0);
    expect(sections.find((section) => section.id === 'new-since-visit')?.jobs.length).toBeGreaterThan(0);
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
      exploration: false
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
    const balanced = rankRecommendations([lowRelevance, fit], profile, Date.parse('2026-11-13T18:00:00.000Z'));
    const pay = rankRecommendations([lowRelevance, fit], { ...profile, focus: 'pay' }, Date.parse('2026-11-13T18:00:00.000Z'));
    expect(balanced[0]?.jobs[0]?.job.id).toBe('job-fit');
    expect(pay[0]?.jobs[0]?.job.id).toBe('job-pay');
  });

  it('applies recent user feedback without treating unviewed jobs as negative', () => {
    const baseline = rankRecommendations([
      job({ id: 'same-company', employerName: 'Northstar Health', title: 'IT Support Specialist' }),
      job({ id: 'other-company', employerName: 'Another Employer', title: 'IT Support Specialist' })
    ], profile, Date.parse('2026-11-13T18:00:00.000Z'));
    const adjusted = rankRecommendations([
      job({ id: 'same-company', employerName: 'Northstar Health', title: 'IT Support Specialist' }),
      job({ id: 'other-company', employerName: 'Another Employer', title: 'IT Support Specialist' })
    ], {
      ...profile,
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
