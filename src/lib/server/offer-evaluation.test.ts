import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { addManualJob, createApplication, updateApplication } from './jobs.js';
import {
  calculateOfferEvaluationMetrics,
  createEmptyOfferEvaluation,
  getOfferEvaluationStudio,
  OfferEvaluationError,
  parseOfferEvaluation,
  saveOfferEvaluation
} from './offer-evaluation.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-offer-eval-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function createOfferApplication(title = 'Support Specialist') {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 10);
  const job = addManualJob({
    title,
    employerName: 'Northstar ' + suffix,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix
  });
  getDatabase().sqlite.prepare('UPDATE job_postings SET description_text = ? WHERE id = ?').run(
    'Responsibilities:\n- Help customers resolve service issues.\nCompensation: USD 20 to USD 24 per hour\nBenefits:\n- Health insurance\n- Paid time off\n- 401(k) retirement match',
    job.id
  );
  const application = createApplication(job.id);
  updateApplication(application.id, { status: 'offer' });
  return application;
}

describe('offer evaluation', () => {
  it('annualizes base pay using explicit period assumptions without folding in one-time or equity values', () => {
    const offer = createEmptyOfferEvaluation();
    offer.basePayAmount = 25;
    offer.basePayPeriod = 'hour';
    offer.hoursPerWeek = 40;
    offer.targetAnnualBonus = 3000;
    offer.signingBonus = 5000;
    offer.annualEquityEstimate = 2000;

    expect(calculateOfferEvaluationMetrics(offer)).toMatchObject({
      annualizedBasePay: 52000,
      targetAnnualCash: 55000,
      signingBonusOneTime: 5000,
      annualEquityEstimate: 2000,
      currency: 'USD'
    });
  });

  it('calculates the user priority-weighted score only from factors the user rated', () => {
    const offer = createEmptyOfferEvaluation();
    offer.ratings.compensation.rating = 5;
    offer.ratings.compensation.importance = 5;
    offer.ratings.commute.rating = 2;
    offer.ratings.commute.importance = 1;

    expect(calculateOfferEvaluationMetrics(offer)).toMatchObject({
      priorityScore: 90,
      ratedFactors: 2
    });
  });

  it('normalizes malformed saved values without inventing missing offer terms', () => {
    const offer = parseOfferEvaluation(JSON.stringify({
      basePayAmount: -10,
      basePayCurrency: 'invalid',
      basePayPeriod: 'fortnight',
      responseDeadline: 'not-a-date',
      annualEquityEstimate: 25000,
      decision: 'guaranteed',
      ratings: {
        compensation: { rating: 9, importance: 0, notes: 'Needs review' }
      }
    }));

    expect(offer.basePayAmount).toBeNull();
    expect(offer.basePayCurrency).toBe('USD');
    expect(offer.basePayPeriod).toBe('year');
    expect(offer.responseDeadline).toBeNull();
    expect(offer.annualEquityEstimate).toBe(25000);
    expect(offer.decision).toBe('undecided');
    expect(offer.ratings.compensation).toMatchObject({
      rating: null,
      importance: 3,
      notes: 'Needs review'
    });
    expect(offer.negotiationPlan).toMatchObject({
      targetAnnualBasePay: null,
      minimumAnnualBasePay: null,
      priorities: [],
      supportingEvidence: ''
    });
  });

  it('saves offer terms with an application and compares other tracked offer-stage applications', () => {
    const first = createOfferApplication('Support Specialist');
    const second = createOfferApplication('IT Help Desk Technician');
    const input = createEmptyOfferEvaluation();
    input.basePayAmount = 52000;
    input.targetAnnualBonus = 2000;
    input.responseDeadline = '2026-12-05T23:00:00.000Z';
    input.writtenOfferReceived = true;
    input.decision = 'negotiating';
    input.questionsToClarify = ['Is the bonus guaranteed or discretionary?'];
    input.negotiationPlan = {
      targetAnnualBasePay: 90000,
      minimumAnnualBasePay: 82000,
      targetSigningBonus: 5000,
      priorities: ['Hybrid schedule', 'Four weeks of PTO'],
      supportingEvidence: 'The role includes an on-call rotation.',
      fallbackOptions: 'additional PTO or a later start date',
      privateNotes: 'Do not disclose the minimum.'
    };

    saveOfferEvaluation(first.id, input);
    const studio = getOfferEvaluationStudio(first.id);

    expect(studio.application).toMatchObject({ id: first.id, status: 'offer', title: 'Support Specialist' });
    expect(studio.evaluation).toMatchObject({
      basePayAmount: 52000,
      writtenOfferReceived: true,
      decision: 'negotiating',
      negotiationPlan: {
        targetAnnualBasePay: 90000,
        minimumAnnualBasePay: 82000,
        targetSigningBonus: 5000,
        priorities: ['Hybrid schedule', 'Four weeks of PTO'],
        supportingEvidence: 'The role includes an on-call rotation.',
        fallbackOptions: 'additional PTO or a later start date',
        privateNotes: 'Do not disclose the minimum.'
      }
    });
    expect(studio.metrics).toMatchObject({ annualizedBasePay: 52000, targetAnnualCash: 54000 });
    expect(studio.comparisons.map((item) => item.applicationId)).toEqual([first.id, second.id]);
    expect(studio.comparisons[0]?.isCurrent).toBe(true);
    expect(studio.factors.length).toBe(8);
  });

  it('rejects a negotiation minimum above the target without saving invalid terms', () => {
    const application = createOfferApplication();
    const input = createEmptyOfferEvaluation();
    input.negotiationPlan.targetAnnualBasePay = 80000;
    input.negotiationPlan.minimumAnnualBasePay = 85000;

    expect(() => saveOfferEvaluation(application.id, input)).toThrow(/minimum acceptable base pay cannot exceed/i);
    expect(getOfferEvaluationStudio(application.id).evaluation.negotiationPlan).toMatchObject({
      targetAnnualBasePay: null,
      minimumAnnualBasePay: null
    });
  });

  it('returns not found for an unknown application and does not create orphan terms', () => {
    expect(() => getOfferEvaluationStudio(randomUUID())).toThrow(OfferEvaluationError);
    expect(() => saveOfferEvaluation(randomUUID(), createEmptyOfferEvaluation())).toThrow(/not found/i);
  });
});
