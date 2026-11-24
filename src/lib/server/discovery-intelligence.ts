import { getDatabase } from './db/index.js';

export type HideFeedbackReason = 'not_interested' | 'pay_too_low' | 'too_far' | 'too_senior' | 'wrong_industry' | 'wrong_company' | 'low_quality';

export interface SourceQualityMetrics {
  duplicateRate: number;
  staleRate: number;
  descriptionRate: number;
  sampleSize: number;
  score: number;
  budgetMultiplier: number;
}

export function parseRemoteRegion(value: string | null | undefined): string | null {
  if (!value) return null;
  const text = value.normalize('NFKC').toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim();
  if (!/\bremote\b/.test(text)) return null;
  if (/\b(?:us|u\.s\.|usa|united states)(?:\s+only)?\b/.test(text)) return 'US';
  if (/\b(?:canada|canadian)\b/.test(text)) return 'CA';
  if (/\b(?:united kingdom|uk|great britain)\b/.test(text)) return 'GB';
  if (/\b(?:australia|australian)\b/.test(text)) return 'AU';
  if (/\b(?:europe|european union|eu countries)\b/.test(text)) return 'EU';
  if (/\b(?:worldwide|anywhere in the world|global)\b/.test(text)) return 'WORLD';
  return null;
}

export function isRemoteRegionAllowed(region: string | null | undefined, preference: 'any' | 'us-only'): boolean {
  if (preference === 'any' || !region) return true;
  return region === 'US';
}

export function isLikelyStale(input: {
  firstSeenAt?: string | null;
  postedAt?: string | null;
  repostCount?: number | null;
  status?: string | null;
}, now = Date.now()): boolean {
  if (input.status === 'closed') return false;
  const reposts = Math.max(0, Math.floor(input.repostCount ?? 0));
  const posted = input.postedAt ? Date.parse(input.postedAt) : NaN;
  const firstSeen = input.firstSeenAt ? Date.parse(input.firstSeenAt) : NaN;
  const reference = Number.isFinite(posted) ? posted : firstSeen;
  const ageDays = Number.isFinite(reference) ? (now - reference) / 86400000 : 0;
  return reposts >= 2 || ageDays >= 90;
}

const sourceQualityCache = new Map<string, { expiresAt: number; value: SourceQualityMetrics }>();

export function sourceQualityMetrics(sourceId: string, periodDays = 30): SourceQualityMetrics {
  const normalizedPeriod = Math.max(7, Math.min(180, periodDays));
  const cacheKey = sourceId + ':' + normalizedPeriod;
  const cached = sourceQualityCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;

  const client = getDatabase().sqlite;
  const since = new Date(Date.now() - normalizedPeriod * 86400000).toISOString();
  const funnel = client.prepare(`
    SELECT COALESCE(SUM(jobs_stored),0) AS stored,
      COALESCE(SUM(jobs_deduplicated),0) AS duplicates,
      COALESCE(SUM(jobs_parsed),0) AS parsed
    FROM source_health_events
    WHERE source_configuration_id = ? AND status = 'success' AND completed_at >= ?
  `).get(sourceId, since) as { stored: number; duplicates: number; parsed: number };
  const listings = client.prepare(`
    SELECT COUNT(DISTINCT r.job_posting_id) AS total,
      COUNT(DISTINCT CASE WHEN j.status IN ('stale','closed') OR j.likely_stale = 1 THEN r.job_posting_id END) AS stale,
      COUNT(DISTINCT CASE WHEN length(trim(COALESCE(j.description_text,''))) >= 500 THEN r.job_posting_id END) AS described
    FROM job_source_records r JOIN job_postings j ON j.id = r.job_posting_id
    WHERE r.source_configuration_id = ? AND r.retrieved_at >= ?
  `).get(sourceId, since) as { total: number; stale: number; described: number };
  const denominator = Math.max(0, funnel.stored + funnel.duplicates);
  const duplicateRate = denominator ? Math.min(1, funnel.duplicates / denominator) : 0;
  const staleRate = listings.total ? Math.min(1, listings.stale / listings.total) : 0;
  const descriptionRate = listings.total ? Math.min(1, listings.described / listings.total) : 0.5;
  const sampleSize = Math.max(denominator, listings.total);
  const confidence = Math.min(1, sampleSize / 40);
  const rawScore = (1 - duplicateRate) * 0.3 + (1 - staleRate) * 0.25 + descriptionRate * 0.45;
  const score = Math.max(0, Math.min(1, rawScore * confidence + 0.5 * (1 - confidence)));
  const value = {
    duplicateRate,
    staleRate,
    descriptionRate,
    sampleSize,
    score,
    budgetMultiplier: Math.max(0.5, Math.min(1.5, 0.5 + score))
  };
  if (sourceQualityCache.size >= 500 && !sourceQualityCache.has(cacheKey)) {
    const oldest = sourceQualityCache.keys().next().value;
    if (oldest) sourceQualityCache.delete(oldest);
  }
  sourceQualityCache.set(cacheKey, { expiresAt: Date.now() + 60_000, value });
  return value;
}

export function sourceRequestBudgetLimit(sourceId: string, policyLimit: number, adapterLimit: number): number {
  const safePolicyLimit = Math.max(1, Math.min(120, Math.floor(policyLimit)));
  const safeAdapterLimit = Math.max(1, Math.min(120, Math.floor(adapterLimit)));
  const quality = sourceQualityMetrics(sourceId);
  return Math.max(1, Math.min(safeAdapterLimit, Math.floor(safePolicyLimit * quality.budgetMultiplier)));
}

export interface HidePreferenceSuggestion {
  kind: 'blocked-company' | 'excluded-keyword' | 'minimum-pay' | 'location-review';
  title: string;
  explanation: string;
  value?: string | number;
}

export function hidePreferenceSuggestion(jobId: string, reason: HideFeedbackReason): HidePreferenceSuggestion | null {
  const job = getDatabase().sqlite.prepare(`
    SELECT title, employer_name AS employerName, location_text AS locationText,
      pay_min_cents AS payMinCents, pay_period AS payPeriod, currency
    FROM job_postings WHERE id = ?
  `).get(jobId) as {
    title: string; employerName: string; locationText: string | null;
    payMinCents: number | null; payPeriod: string | null; currency: string | null;
  } | undefined;
  if (!job) return null;
  if (reason === 'wrong_company') return {
    kind: 'blocked-company',
    title: 'Consider excluding this employer',
    explanation: 'Add ' + job.employerName + ' to blocked companies. This suggestion has not changed your preferences.',
    value: job.employerName
  };
  if (reason === 'too_senior') return {
    kind: 'excluded-keyword',
    title: 'Consider excluding senior-level roles',
    explanation: 'Add a seniority term to excluded keywords only if it accurately reflects the roles you want to avoid.',
    value: 'senior'
  };
  if (reason === 'pay_too_low' && job.payMinCents !== null && job.payPeriod === 'hour' && job.currency === 'USD') return {
    kind: 'minimum-pay',
    title: 'Review your minimum hourly pay',
    explanation: 'This listing starts at $' + (job.payMinCents / 100).toFixed(2) + '/hour. Consider adjusting your minimum in Preferences.',
    value: job.payMinCents
  };
  if (reason === 'wrong_industry') return {
    kind: 'excluded-keyword',
    title: 'Review industry-related exclusions',
    explanation: 'Consider adding a specific industry term to excluded keywords only if you want to avoid similar roles. No filter has been applied.'
  };
  if (reason === 'too_far') return {
    kind: 'location-review',
    title: 'Review your search radius',
    explanation: 'Consider narrowing your radius or reviewing your preferred work locations. Your saved location filters remain unchanged.',
    ...(job.locationText ? { value: job.locationText } : {})
  };
  return null;
}

export function employerSourcePriority(kind: string | null | undefined): number {
  if (!kind) return 100;
  if (['greenhouse','lever','ashby','workday','smartrecruiters','workable','bamboohr','recruitee','teamtailor','personio','icims','successfactors'].includes(kind)) return 0;
  if (['adzuna','usajobs','careeronestop','jooble'].includes(kind)) return 20;
  if (['jobicy','remoteok'].includes(kind)) return 30;
  return 50;
}
