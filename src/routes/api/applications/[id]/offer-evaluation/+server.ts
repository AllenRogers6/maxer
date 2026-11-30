import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { saveOfferEvaluation } from '#lib/server/offer-evaluation.js';

const amountSchema = z.number().finite().min(0).max(100_000_000).nullable();
const ratingSchema = z.object({
  rating: z.number().int().min(1).max(5).nullable(),
  importance: z.number().int().min(1).max(5),
  notes: z.string().max(1000)
}).strict();

const inputSchema = z.object({
  writtenOfferReceived: z.boolean(),
  offerReceivedAt: z.string().datetime().nullable(),
  responseDeadline: z.string().datetime().nullable(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  basePayAmount: amountSchema,
  basePayCurrency: z.string().regex(/^[A-Z]{3}$/),
  basePayPeriod: z.enum(['hour', 'day', 'week', 'month', 'year']),
  hoursPerWeek: z.number().finite().min(1).max(100),
  targetAnnualBonus: amountSchema,
  signingBonus: amountSchema,
  annualEquityEstimate: amountSchema,
  equityNotes: z.string().max(2000),
  paidTimeOffDays: z.number().finite().min(0).max(366).nullable(),
  employeeHealthPremiumMonthly: z.number().finite().min(0).max(100_000).nullable(),
  retirementMatchPercent: z.number().finite().min(0).max(100).nullable(),
  benefitNotes: z.string().max(4000),
  workArrangement: z.enum(['unspecified', 'onsite', 'hybrid', 'remote']),
  workLocation: z.string().max(500),
  commuteDaysPerWeek: z.number().finite().min(0).max(7).nullable(),
  contingencyNotes: z.string().max(3000),
  writtenTermsReviewed: z.boolean(),
  compensationConfirmed: z.boolean(),
  benefitEligibilityConfirmed: z.boolean(),
  workArrangementConfirmed: z.boolean(),
  contingenciesReviewed: z.boolean(),
  timelineConfirmed: z.boolean(),
  questionsToClarify: z.array(z.string().trim().min(1).max(500)).max(12),
  ratings: z.object({
    compensation: ratingSchema,
    benefits: ratingSchema,
    schedule: ratingSchema,
    growth: ratingSchema,
    stability: ratingSchema,
    flexibility: ratingSchema,
    commute: ratingSchema,
    team: ratingSchema
  }).strict(),
  decision: z.enum(['undecided', 'negotiating', 'accepted', 'declined']),
  decisionNotes: z.string().max(5000),
  negotiationPlan: z.object({
    targetAnnualBasePay: amountSchema,
    minimumAnnualBasePay: amountSchema,
    targetSigningBonus: amountSchema,
    priorities: z.array(z.string().trim().min(1).max(400)).max(8),
    supportingEvidence: z.string().max(3000),
    fallbackOptions: z.string().max(2000),
    privateNotes: z.string().max(3000)
  }).strict()
}).strict().refine((value) =>
  value.negotiationPlan.minimumAnnualBasePay === null ||
  value.negotiationPlan.targetAnnualBasePay === null ||
  value.negotiationPlan.minimumAnnualBasePay <= value.negotiationPlan.targetAnnualBasePay,
{ path: ['negotiationPlan', 'minimumAnnualBasePay'], message: 'The minimum acceptable base pay cannot exceed the target base pay.' });

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Offer evaluation data is invalid.' }, { status: 400 });

  try {
    const evaluation = saveOfferEvaluation(params.id, parsed.data);
    return json({ evaluation }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    const status = error instanceof Error && 'status' in error ? Number(error.status) : 409;
    return json({
      error: error instanceof Error ? error.message : 'Offer evaluation could not be saved.'
    }, { status });
  }
};
