import { describe, expect, it } from 'vitest';
import { buildJobDecisionBrief } from './job-decision-brief.js';
import { parseJobContent } from './job-content.js';

describe('job decision brief', () => {
  it('reuses the existing match score and confidence without recalculating either', () => {
    const brief = buildJobDecisionBrief({
      matchScore: 84,
      breakdownJson: JSON.stringify({ confidence: 71, 'signal:qualification': 92 }),
      requirementMatchesJson: JSON.stringify([
        { requirement: 'Two years of experience', category: 'experience', importance: 'must', status: 'matched', confidence: 0.92 },
        { requirement: 'CompTIA A+', category: 'certifications', importance: 'must', status: 'not_matched', confidence: 0.88 },
        { requirement: 'Weekend availability', category: 'schedule', importance: 'must', status: 'unknown', confidence: 0.76 }
      ]),
      parsed: parseJobContent('Requirements:\n- Two years of experience\nBenefits:\n- Health insurance')
    });

    expect(brief.matchScore).toBe(84);
    expect(brief.matchConfidence).toBe(71);
    expect(brief.qualificationSummary).toEqual({
      total: 3,
      matched: 1,
      notFound: 1,
      unknown: 1,
      requiredTotal: 3,
      requiredMatched: 1,
      requiredNotFound: 1,
      requiredUnknown: 1
    });
    expect(brief.strengths[0]?.requirement).toBe('Two years of experience');
    expect(brief.requirementsToReview.map((item) => item.requirement)).toEqual([
      'CompTIA A+',
      'Weekend availability'
    ]);
  });

  it('prioritizes explicit hard-knockout gaps and clamps malformed confidence values', () => {
    const brief = buildJobDecisionBrief({
      matchScore: 121,
      breakdownJson: JSON.stringify({ confidence: -8 }),
      requirementMatchesJson: JSON.stringify([
        { requirement: 'Must hold a valid license', importance: 'must', status: 'unknown', confidence: 2, hardKnockout: true },
        { requirement: 'Must know Excel', importance: 'must', status: 'not_matched', confidence: 0.7, hardKnockout: false }
      ]),
      parsed: parseJobContent(null)
    });

    expect(brief.matchScore).toBe(100);
    expect(brief.matchConfidence).toBe(0);
    expect(brief.requirementsToReview[0]).toMatchObject({
      requirement: 'Must hold a valid license',
      confidence: 1,
      hardKnockout: true
    });
  });

  it('treats missing or invalid saved match data as unavailable rather than as a failed fit', () => {
    const brief = buildJobDecisionBrief({
      matchScore: null,
      breakdownJson: '{invalid',
      requirementMatchesJson: 'not-json',
      parsed: parseJobContent(null)
    });

    expect(brief.matchScore).toBeNull();
    expect(brief.matchConfidence).toBeNull();
    expect(brief.qualificationSummary).toBeNull();
    expect(brief.requirementsToReview).toEqual([]);
    expect(brief.extractedSignalCount).toBe(0);
    expect(brief.extractionDiagnostics).toEqual([]);
  });
});
