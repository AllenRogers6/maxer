import { parseJobContent } from '#lib/job-content.js';
import { calculateAnnualizedBasePay, calculateOfferPriorityScore } from '#lib/offer-evaluation-math.js';
import { getDatabase } from './db/index.js';

export const OFFER_DECISION_FACTORS = [
  { key: 'compensation', label: 'Compensation' },
  { key: 'benefits', label: 'Health and other benefits' },
  { key: 'schedule', label: 'Schedule and work-life balance' },
  { key: 'growth', label: 'Learning and career growth' },
  { key: 'stability', label: 'Role and employer stability' },
  { key: 'flexibility', label: 'Remote and location flexibility' },
  { key: 'commute', label: 'Commute and travel' },
  { key: 'team', label: 'Manager and team' }
] as const;

export type OfferDecisionFactorKey = (typeof OFFER_DECISION_FACTORS)[number]['key'];
export type OfferPayPeriod = 'hour' | 'day' | 'week' | 'month' | 'year';
export type OfferWorkArrangement = 'unspecified' | 'onsite' | 'hybrid' | 'remote';
export type OfferDecision = 'undecided' | 'negotiating' | 'accepted' | 'declined';

export interface OfferPriorityRating {
  rating: number | null;
  importance: number;
  notes: string;
}

export type OfferDecisionRatings = Record<OfferDecisionFactorKey, OfferPriorityRating>;

export interface OfferNegotiationPlan {
  targetAnnualBasePay: number | null;
  minimumAnnualBasePay: number | null;
  targetSigningBonus: number | null;
  priorities: string[];
  supportingEvidence: string;
  fallbackOptions: string;
  privateNotes: string;
}

export interface OfferEvaluation {
  writtenOfferReceived: boolean;
  offerReceivedAt: string | null;
  responseDeadline: string | null;
  startDate: string | null;
  basePayAmount: number | null;
  basePayCurrency: string;
  basePayPeriod: OfferPayPeriod;
  hoursPerWeek: number;
  targetAnnualBonus: number | null;
  signingBonus: number | null;
  annualEquityEstimate: number | null;
  equityNotes: string;
  paidTimeOffDays: number | null;
  employeeHealthPremiumMonthly: number | null;
  retirementMatchPercent: number | null;
  benefitNotes: string;
  workArrangement: OfferWorkArrangement;
  workLocation: string;
  commuteDaysPerWeek: number | null;
  contingencyNotes: string;
  writtenTermsReviewed: boolean;
  compensationConfirmed: boolean;
  benefitEligibilityConfirmed: boolean;
  workArrangementConfirmed: boolean;
  contingenciesReviewed: boolean;
  timelineConfirmed: boolean;
  questionsToClarify: string[];
  ratings: OfferDecisionRatings;
  decision: OfferDecision;
  decisionNotes: string;
  negotiationPlan: OfferNegotiationPlan;
}

export interface OfferEvaluationMetrics {
  annualizedBasePay: number | null;
  targetAnnualCash: number | null;
  signingBonusOneTime: number | null;
  annualEquityEstimate: number | null;
  currency: string;
  priorityScore: number | null;
  ratedFactors: number;
}

export interface OfferComparisonItem {
  applicationId: string;
  title: string;
  employerName: string;
  status: string;
  updatedAt: string;
  isCurrent: boolean;
  evaluation: OfferEvaluation;
  metrics: OfferEvaluationMetrics;
}

export interface OfferEvaluationStudio {
  application: {
    id: string;
    status: string;
    title: string;
    employerName: string;
    locationText: string | null;
    descriptionText: string | null;
    postingUrl: string | null;
    updatedAt: string;
  };
  evaluation: OfferEvaluation;
  metrics: OfferEvaluationMetrics;
  factors: typeof OFFER_DECISION_FACTORS;
  comparisons: OfferComparisonItem[];
  postedCompensation: Array<{ raw: string; currency: string; period: string; confidence: number }>;
  postedBenefits: Array<{ text: string; confidence: number; tags: string[] }>;
  updatedAt: string;
}

export class OfferEvaluationError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
    this.name = 'OfferEvaluationError';
  }
}

function emptyRatings(): OfferDecisionRatings {
  return Object.fromEntries(OFFER_DECISION_FACTORS.map(({ key }) => [
    key,
    { rating: null, importance: 3, notes: '' }
  ])) as OfferDecisionRatings;
}

export function createEmptyOfferEvaluation(): OfferEvaluation {
  return {
    writtenOfferReceived: false,
    offerReceivedAt: null,
    responseDeadline: null,
    startDate: null,
    basePayAmount: null,
    basePayCurrency: 'USD',
    basePayPeriod: 'year',
    hoursPerWeek: 40,
    targetAnnualBonus: null,
    signingBonus: null,
    annualEquityEstimate: null,
    equityNotes: '',
    paidTimeOffDays: null,
    employeeHealthPremiumMonthly: null,
    retirementMatchPercent: null,
    benefitNotes: '',
    workArrangement: 'unspecified',
    workLocation: '',
    commuteDaysPerWeek: null,
    contingencyNotes: '',
    writtenTermsReviewed: false,
    compensationConfirmed: false,
    benefitEligibilityConfirmed: false,
    workArrangementConfirmed: false,
    contingenciesReviewed: false,
    timelineConfirmed: false,
    questionsToClarify: [],
    ratings: emptyRatings(),
    decision: 'undecided',
    decisionNotes: '',
    negotiationPlan: {
      targetAnnualBasePay: null,
      minimumAnnualBasePay: null,
      targetSigningBonus: null,
      priorities: [],
      supportingEvidence: '',
      fallbackOptions: '',
      privateNotes: ''
    }
  };
}

function boundedText(value: unknown, limit: number): string {
  return typeof value === 'string' ? value.trim().slice(0, limit) : '';
}

function boundedAmount(value: unknown, maximum = 100_000_000): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= maximum
    ? Math.round(value * 100) / 100
    : null;
}

function parseDateTime(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
}

function parseDate(value: unknown): string | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value + 'T00:00:00.000Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null;
}

function parseQuestions(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const question = boundedText(item, 500);
    if (!question || result.some((entry) => entry.toLocaleLowerCase('en-US') === question.toLocaleLowerCase('en-US'))) continue;
    result.push(question);
    if (result.length >= 12) break;
  }
  return result;
}

function parseNegotiationPriorities(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const result: string[] = [];
  for (const item of value) {
    const priority = boundedText(item, 400);
    if (!priority || result.some((entry) => entry.toLocaleLowerCase('en-US') === priority.toLocaleLowerCase('en-US'))) continue;
    result.push(priority);
    if (result.length >= 8) break;
  }
  return result;
}

function parseNegotiationPlan(value: unknown): OfferNegotiationPlan {
  const source = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  return {
    targetAnnualBasePay: boundedAmount(source.targetAnnualBasePay),
    minimumAnnualBasePay: boundedAmount(source.minimumAnnualBasePay),
    targetSigningBonus: boundedAmount(source.targetSigningBonus),
    priorities: parseNegotiationPriorities(source.priorities),
    supportingEvidence: boundedText(source.supportingEvidence, 3000),
    fallbackOptions: boundedText(source.fallbackOptions, 2000),
    privateNotes: boundedText(source.privateNotes, 3000)
  };
}

function parseRatings(value: unknown): OfferDecisionRatings {
  const defaults = emptyRatings();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults;
  const source = value as Record<string, unknown>;
  for (const { key } of OFFER_DECISION_FACTORS) {
    const item = source[key];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const input = item as Record<string, unknown>;
    const rating = input.rating;
    defaults[key] = {
      rating: typeof rating === 'number' && Number.isInteger(rating) && rating >= 1 && rating <= 5 ? rating : null,
      importance: typeof input.importance === 'number' && Number.isInteger(input.importance) && input.importance >= 1 && input.importance <= 5
        ? input.importance
        : 3,
      notes: boundedText(input.notes, 1000)
    };
  }
  return defaults;
}

export function parseOfferEvaluation(value: string | null | undefined): OfferEvaluation {
  let source: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(value ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) source = parsed as Record<string, unknown>;
  } catch {
    // Keep malformed historical data from making an application unavailable.
  }

  const base = createEmptyOfferEvaluation();
  const periods: OfferPayPeriod[] = ['hour', 'day', 'week', 'month', 'year'];
  const arrangements: OfferWorkArrangement[] = ['unspecified', 'onsite', 'hybrid', 'remote'];
  const decisions: OfferDecision[] = ['undecided', 'negotiating', 'accepted', 'declined'];
  const rawCurrency = source.basePayCurrency;
  const currency = typeof rawCurrency === 'string' && rawCurrency.trim().length === 3
    ? rawCurrency.trim().toUpperCase()
    : '';

  return {
    writtenOfferReceived: source.writtenOfferReceived === true,
    offerReceivedAt: parseDateTime(source.offerReceivedAt),
    responseDeadline: parseDateTime(source.responseDeadline),
    startDate: parseDate(source.startDate),
    basePayAmount: boundedAmount(source.basePayAmount),
    basePayCurrency: /^[A-Z]{3}$/.test(currency) ? currency : base.basePayCurrency,
    basePayPeriod: periods.includes(source.basePayPeriod as OfferPayPeriod) ? source.basePayPeriod as OfferPayPeriod : base.basePayPeriod,
    hoursPerWeek: typeof source.hoursPerWeek === 'number' && Number.isFinite(source.hoursPerWeek)
      ? Math.max(1, Math.min(100, Math.round(source.hoursPerWeek * 10) / 10))
      : base.hoursPerWeek,
    targetAnnualBonus: boundedAmount(source.targetAnnualBonus),
    signingBonus: boundedAmount(source.signingBonus),
    annualEquityEstimate: boundedAmount(source.annualEquityEstimate),
    equityNotes: boundedText(source.equityNotes, 2000),
    paidTimeOffDays: boundedAmount(source.paidTimeOffDays, 366),
    employeeHealthPremiumMonthly: boundedAmount(source.employeeHealthPremiumMonthly, 100_000),
    retirementMatchPercent: boundedAmount(source.retirementMatchPercent, 100),
    benefitNotes: boundedText(source.benefitNotes, 4000),
    workArrangement: arrangements.includes(source.workArrangement as OfferWorkArrangement)
      ? source.workArrangement as OfferWorkArrangement
      : base.workArrangement,
    workLocation: boundedText(source.workLocation, 500),
    commuteDaysPerWeek: boundedAmount(source.commuteDaysPerWeek, 7),
    contingencyNotes: boundedText(source.contingencyNotes, 3000),
    writtenTermsReviewed: source.writtenTermsReviewed === true,
    compensationConfirmed: source.compensationConfirmed === true,
    benefitEligibilityConfirmed: source.benefitEligibilityConfirmed === true,
    workArrangementConfirmed: source.workArrangementConfirmed === true,
    contingenciesReviewed: source.contingenciesReviewed === true,
    timelineConfirmed: source.timelineConfirmed === true,
    questionsToClarify: parseQuestions(source.questionsToClarify),
    ratings: parseRatings(source.ratings),
    decision: decisions.includes(source.decision as OfferDecision) ? source.decision as OfferDecision : base.decision,
    decisionNotes: boundedText(source.decisionNotes, 5000),
    negotiationPlan: parseNegotiationPlan(source.negotiationPlan)
  };
}

export function calculateOfferEvaluationMetrics(evaluation: OfferEvaluation): OfferEvaluationMetrics {
  const annualizedBasePay = calculateAnnualizedBasePay(
    evaluation.basePayAmount,
    evaluation.basePayPeriod,
    evaluation.hoursPerWeek
  );
  const targetAnnualCash = annualizedBasePay === null
    ? null
    : Math.round((annualizedBasePay + (evaluation.targetAnnualBonus ?? 0)) * 100) / 100;
  const priority = calculateOfferPriorityScore(evaluation.ratings);

  return {
    annualizedBasePay,
    targetAnnualCash,
    signingBonusOneTime: evaluation.signingBonus,
    annualEquityEstimate: evaluation.annualEquityEstimate,
    currency: evaluation.basePayCurrency,
    priorityScore: priority.score,
    ratedFactors: priority.ratedFactors
  };
}

function comparisonItem(row: {
  applicationId: string;
  title: string;
  employerName: string;
  status: string;
  updatedAt: string;
  evaluationJson: string | null;
}, currentId: string): OfferComparisonItem {
  const evaluation = parseOfferEvaluation(row.evaluationJson);
  return {
    applicationId: row.applicationId,
    title: row.title,
    employerName: row.employerName,
    status: row.status,
    updatedAt: row.updatedAt,
    isCurrent: row.applicationId === currentId,
    evaluation,
    metrics: calculateOfferEvaluationMetrics(evaluation)
  };
}

export function getOfferEvaluationStudio(applicationId: string): OfferEvaluationStudio {
  const client = getDatabase().sqlite;
  const row = client.prepare([
    'SELECT a.id, a.status, a.updated_at AS updatedAt,',
    'a.offer_evaluation_json AS evaluationJson, j.title,',
    'j.employer_name AS employerName, j.location_text AS locationText,',
    'j.description_text AS descriptionText,',
    "COALESCE(NULLIF(j.manual_url, ''),",
    "(SELECT NULLIF(r.source_url, '') FROM job_source_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC, r.id DESC LIMIT 1),",
    "(SELECT NULLIF(r.source_url, '') FROM custom_feed_job_records r WHERE r.job_posting_id = j.id ORDER BY r.retrieved_at DESC, r.id DESC LIMIT 1)) AS postingUrl",
    'FROM applications a JOIN job_postings j ON j.id = a.job_posting_id',
    'WHERE a.id = ?'
  ].join('\n')).get(applicationId) as {
    id: string; status: string; updatedAt: string; evaluationJson: string | null;
    title: string; employerName: string; locationText: string | null;
    descriptionText: string | null; postingUrl: string | null;
  } | undefined;

  if (!row) throw new OfferEvaluationError('Application not found.', 404);

  const comparisonRows = client.prepare([
    'SELECT a.id AS applicationId, a.status, a.updated_at AS updatedAt,',
    'a.offer_evaluation_json AS evaluationJson, j.title, j.employer_name AS employerName',
    'FROM applications a JOIN job_postings j ON j.id = a.job_posting_id',
    "WHERE a.status = 'offer' OR a.id = ?",
    'ORDER BY CASE WHEN a.id = ? THEN 0 ELSE 1 END, a.updated_at DESC LIMIT 8'
  ].join('\n')).all(applicationId, applicationId) as Array<{
    applicationId: string; status: string; updatedAt: string;
    evaluationJson: string | null; title: string; employerName: string;
  }>;

  const evaluation = parseOfferEvaluation(row.evaluationJson);
  const parsedPosting = parseJobContent(row.descriptionText, { title: row.title });

  return {
    application: {
      id: row.id,
      status: row.status,
      title: row.title,
      employerName: row.employerName,
      locationText: row.locationText,
      descriptionText: row.descriptionText,
      postingUrl: row.postingUrl,
      updatedAt: row.updatedAt
    },
    evaluation,
    metrics: calculateOfferEvaluationMetrics(evaluation),
    factors: OFFER_DECISION_FACTORS,
    comparisons: comparisonRows.map((item) => comparisonItem(item, applicationId)),
    postedCompensation: parsedPosting.salaries.map((salary) => ({
      raw: salary.raw,
      currency: salary.currency,
      period: salary.period,
      confidence: salary.confidence
    })).slice(0, 5),
    postedBenefits: parsedPosting.benefitDetails.map((benefit) => ({
      text: benefit.text,
      confidence: benefit.confidence,
      tags: benefit.tags
    })).slice(0, 10),
    updatedAt: row.updatedAt
  };
}

export function saveOfferEvaluation(applicationId: string, input: OfferEvaluation): OfferEvaluation {
  const normalized = parseOfferEvaluation(JSON.stringify(input));
  if (normalized.negotiationPlan.minimumAnnualBasePay !== null &&
      normalized.negotiationPlan.targetAnnualBasePay !== null &&
      normalized.negotiationPlan.minimumAnnualBasePay > normalized.negotiationPlan.targetAnnualBasePay) {
    throw new OfferEvaluationError('The minimum acceptable base pay cannot exceed the target base pay.', 400);
  }
  const changed = getDatabase().sqlite.prepare(
    'UPDATE applications SET offer_evaluation_json = ?, updated_at = ? WHERE id = ?'
  ).run(JSON.stringify(normalized), new Date().toISOString(), applicationId).changes;
  if (!changed) throw new OfferEvaluationError('Application not found.', 404);
  return normalized;
}
