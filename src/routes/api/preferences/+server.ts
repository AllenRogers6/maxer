import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getSearchPreferences, updateSearchPreferences } from '#lib/server/jobs.js';
import { sanitizeMatchScoringSignals } from '#lib/server/job-matching.js';
import { refreshVaultAutoLock } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  locationLabel: z.string().trim().min(2).max(120),
  postalCode: z.string().trim().regex(/^\d{5}$/).nullable(),
  radiusMiles: z.number().int().min(1).max(150),
  employmentTypes: z.array(z.enum(['fulltime', 'parttime', 'internship', 'contract', 'temporary'])).min(1).max(5),
  includeRemote: z.boolean(),
  preferredWorkArrangement: z.enum(['any', 'remote', 'hybrid', 'onsite']).default('any'),
  includeContract: z.boolean(),
  includeGovernmentJobs: z.boolean().default(true),
  minimumPayCents: z.number().int().min(0).max(20000000).nullable(),
  searchQuery: z.string().trim().max(120).default(''),
  targetTitles: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  requiredKeywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  preferredKeywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  excludedKeywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  maxPostingAgeDays: z.number().int().min(1).max(365).nullable().default(null),
  softRequiredKeywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  softExcludedKeywords: z.array(z.string().trim().min(1).max(60)).max(30).default([]),
  allowedCompanies: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  preferredCompanies: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  blockedCompanies: z.array(z.string().trim().min(1).max(100)).max(30).default([]),
  preferredIndustries: z.array(z.enum(['healthcare','technology','finance','education','retail','logistics','manufacturing','hospitality','construction','government','professional_services','cleaning_facilities'])).max(12).default([]),
  preferredShifts: z.array(z.enum(['day','evening','overnight','weekend','flexible'])).max(5).default([]),
  matchScoringSignals: z.array(z.object({
    id: z.string().trim().min(1).max(80),
    label: z.string().trim().min(1).max(60),
    type: z.enum(['builtin', 'custom']),
    enabled: z.boolean(),
    weight: z.number().int().min(0).max(100),
    terms: z.array(z.string().trim().min(2).max(60)).max(20).optional()
  }).superRefine((signal, context) => {
    if (signal.type === 'custom' && !/^custom-[a-z0-9-]{8,56}$/i.test(signal.id)) {
      context.addIssue({ code: 'custom', message: 'Custom signal identifiers are invalid.' });
    }
    if (signal.type === 'custom' && !signal.terms?.length) {
      context.addIssue({ code: 'custom', message: 'Custom signals need at least one term.' });
    }
  })).max(28)
    .refine((signals) => signals.some((signal) => signal.enabled && signal.weight > 0),
      'Enable at least one match signal with a positive weight.')
    .refine((signals) => new Set(signals.map((signal) => signal.id)).size === signals.length,
      'Match signal identifiers must be unique.')
    .refine((signals) => new Set(signals.map((signal) => signal.label.toLocaleLowerCase())).size === signals.length,
      'Match signal names must be unique.')
    .optional(),
  maxCommuteMinutes: z.number().int().min(5).max(180).default(45),
  minimumPayHard: z.boolean().default(true),
  maxPostingAgeHard: z.boolean().default(true),
  maxCommuteHard: z.boolean().default(false),
  workArrangementHard: z.boolean().default(false),
  preferredIndustriesHard: z.boolean().default(false),
  preferredShiftsHard: z.boolean().default(false),
  recommendationFocus: z.enum(['balanced', 'pay', 'commute', 'relevance']).default('balanced'),
  includeStretchRoles: z.boolean().default(true),
  recommendationExplorationPercent: z.number().int().min(0).max(30).default(10),
  recommendationRelevanceWeight: z.number().int().min(0).max(100).default(34),
  recommendationQualificationWeight: z.number().int().min(0).max(100).default(22),
  recommendationPayWeight: z.number().int().min(0).max(100).default(14),
  recommendationCommuteWeight: z.number().int().min(0).max(100).default(8),
  recommendationFreshnessWeight: z.number().int().min(0).max(100).default(8),
  recommendationCompanyWeight: z.number().int().min(0).max(100).default(6),
  recommendationQualityWeight: z.number().int().min(0).max(100).default(8),
  recommendationBehaviorDecayDays: z.number().int().min(30).max(730).default(180),
  recommendationFeedbackDecayDays: z.number().int().min(7).max(730).default(120),
  recommendationMaxPerCompany: z.number().int().min(1).max(5).default(2),
  recommendationMaxPerSource: z.number().int().min(1).max(10).default(3),
  recommendationExplorationStrategy: z.enum(['balanced','adjacent-careers','new-employers','skill-expansion']).default('balanced'),
  recommendationSemanticEnabled: z.boolean().default(true),
  recommendationQualityTolerance: z.enum(['strict','balanced','inclusive']).default('balanced'),
  autoTailorApplications: z.boolean().optional(),
  browserHeadless: z.boolean().optional(),
  autoUseReviewedApplicationAnswers: z.boolean().optional(),
  sessionIdleTimeoutMinutes: z.union([z.literal(0),z.literal(5),z.literal(10),z.literal(15),z.literal(30),z.literal(60),z.literal(120)]).optional(),
  vaultIdleTimeoutMinutes: z.union([z.literal(0),z.literal(5),z.literal(10),z.literal(15),z.literal(30),z.literal(60),z.literal(120)]).optional(),
  marketDataRefreshHours: z.union([z.literal(6),z.literal(12),z.literal(24),z.literal(168),z.literal(720)]).default(24),
  marketDataProvider: z.enum(['bls','world-bank']).default('bls'),
  marketDataScope: z.enum(['world','country']).default('world'),
  marketDataCountryCode: z.string().regex(/^[A-Za-z]{3}$/).transform((value) => value.toUpperCase()).default('USA')
});

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ preferences: getSearchPreferences() });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Check the location, radius, employment types, and minimum pay values.' }, { status: 400 });
  try {
    const {
      autoTailorApplications,
      browserHeadless,
      autoUseReviewedApplicationAnswers,
      sessionIdleTimeoutMinutes,
      vaultIdleTimeoutMinutes,
      ...preferences
    } = parsed.data;
    updateSearchPreferences({
      ...preferences,
      matchScoringSignals: sanitizeMatchScoringSignals(preferences.matchScoringSignals ?? getSearchPreferences().matchScoringSignals),
      ...(autoTailorApplications === undefined ? {} : { autoTailorApplications }),
      ...(browserHeadless === undefined ? {} : { browserHeadless }),
      ...(autoUseReviewedApplicationAnswers === undefined ? {} : { autoUseReviewedApplicationAnswers }),
      ...(sessionIdleTimeoutMinutes === undefined ? {} : { sessionIdleTimeoutMinutes }),
      ...(vaultIdleTimeoutMinutes === undefined ? {} : { vaultIdleTimeoutMinutes })
    });
    refreshVaultAutoLock();
    return json({ ok: true, preferences: getSearchPreferences() });
  } catch {
    return json({ error: 'Preferences could not be saved.' }, { status: 500 });
  }
};
