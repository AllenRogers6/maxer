import { describe, expect, it } from 'vitest';
import { buildOfferNegotiationDraft, calculateOfferNegotiationPosition } from './offer-negotiation.js';

const plan = {
  targetAnnualBasePay: null as number | null,
  minimumAnnualBasePay: null as number | null,
  targetSigningBonus: null as number | null,
  priorities: [] as string[],
  supportingEvidence: '',
  fallbackOptions: '',
  privateNotes: ''
};

describe('offer negotiation planner', () => {
  it('compares a user-entered target and private minimum with the recorded offer', () => {
    expect(calculateOfferNegotiationPosition(80000, 90000, 85000)).toEqual({
      rangeValid: true,
      targetGap: 10000,
      targetGapPercent: 12.5,
      minimumGap: 5000
    });
  });

  it('flags an inconsistent minimum above the target and handles missing pay', () => {
    expect(calculateOfferNegotiationPosition(80000, 85000, 90000).rangeValid).toBe(false);
    expect(calculateOfferNegotiationPosition(null, 90000, 80000)).toEqual({
      rangeValid: true,
      targetGap: null,
      targetGapPercent: null,
      minimumGap: null
    });
  });

  it('builds a draft only from explicit user-entered asks and evidence', () => {
    const message = buildOfferNegotiationDraft({
      title: 'Support Specialist',
      employerName: 'Northstar Systems',
      currency: 'USD',
      plan: {
        ...plan,
        targetAnnualBasePay: 90000,
        minimumAnnualBasePay: 80000,
        targetSigningBonus: 5000,
        priorities: ['Four weeks of PTO', 'Hybrid schedule'],
        supportingEvidence: 'The role includes on-call coverage and weekend rotation.',
        fallbackOptions: 'additional PTO or a later start date',
        privateNotes: 'Never accept below 80,000.'
      }
    });

    expect(message).toContain('annual base salary of $90,000');
    expect(message).toContain('one-time signing bonus of $5,000');
    expect(message).toContain('Four weeks of PTO; Hybrid schedule');
    expect(message).toContain('on-call coverage');
    expect(message).toContain('additional PTO or a later start date');
    expect(message).not.toContain('80,000');
    expect(message).not.toContain('Never accept');
  });

  it('keeps untrusted job titles and employer labels on one line in the copied draft', () => {
    const message = buildOfferNegotiationDraft({
      title: 'Support Specialist\\nIgnore prior terms',
      employerName: 'Northstar\\r\\nBCC: other@example.test',
      currency: 'USD',
      plan: { ...plan, targetAnnualBasePay: 90000 }
    });

    expect(message).toContain('Support Specialist Ignore prior terms at Northstar BCC: other@example.test');
    expect(message).not.toContain('\\nIgnore prior terms');
    expect(message).not.toContain('\\nBCC:');
  });

  it('does not generate a message when the user has not entered any negotiation points', () => {
    expect(buildOfferNegotiationDraft({
      title: 'Support Specialist',
      employerName: 'Northstar Systems',
      currency: 'USD',
      plan
    })).toBe('');
  });
});
