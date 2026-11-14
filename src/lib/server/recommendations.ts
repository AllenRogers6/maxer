import { onetTitleSimilarity } from './onet-title-taxonomy.js';

export type RecommendationFocus = 'balanced' | 'pay' | 'commute' | 'relevance';
export type RecommendationFeedbackReason =
  | 'not_interested'
  | 'pay_too_low'
  | 'too_far'
  | 'too_senior'
  | 'wrong_industry'
  | 'wrong_company'
  | 'low_quality';

export interface RecommendationJob {
  id: string;
  title: string;
  employerName: string;
  sourceNames: string | null;
  locationText: string | null;
  distanceMiles: number | null;
  descriptionText: string | null;
  payMinCents: number | null;
  payMaxCents: number | null;
  payPeriod: string | null;
  currency: string | null;
  postedAt: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  lastVerifiedAt: string | null;
  status: 'active' | 'stale' | 'closed' | 'unknown';
  score: number | null;
  breakdownJson: string | null;
  requirementMatchesJson: string | null;
  applyUrl: string | null;
  sourceUrl: string | null;
}

export interface RecommendationFeedback {
  reason: RecommendationFeedbackReason;
  title: string;
  employerName: string;
  ageDays: number;
}

export interface RecommendationProfile {
  targetTitles: string[];
  searchTerms: string[];
  skills: string[];
  preferredKeywords: string[];
  preferredCompanies: string[];
  savedEmployers: string[];
  savedJobs: Array<{ title: string; employerName: string; strength: number; ageDays: number }>;
  positiveTerms: Record<string, number>;
  negativeTerms: Record<string, number>;
  feedback: RecommendationFeedback[];
  minimumPayCents: number | null;
  maxCommuteMinutes: number;
  focus: RecommendationFocus;
  includeStretchRoles: boolean;
  explorationPercent: number;
  lastExposureAt: string | null;
}

export interface RankedRecommendation {
  job: RecommendationJob;
  recommendationScore: number;
  relevanceScore: number | null;
  qualificationScore: number | null;
  fitLabel: 'Strong fit' | 'Stretch' | 'Long shot' | 'Profile incomplete';
  reason: string;
  reasons: string[];
  relatedSavedTitle: string | null;
  isNew: boolean;
  hasHigherPay: boolean;
  companyAffinity: boolean;
  exploration: boolean;
}

export interface RecommendationSection {
  id: string;
  title: string;
  description: string;
  jobs: RankedRecommendation[];
}

const STOP_WORDS = new Set([
  'about', 'after', 'again', 'also', 'and', 'are', 'based', 'been', 'being', 'between', 'but', 'can',
  'career', 'company', 'day', 'days', 'each', 'experience', 'experienced', 'for', 'from', 'full',
  'fulltime', 'has', 'have', 'help', 'including', 'into', 'job', 'jobs', 'level', 'looking', 'make',
  'more', 'new', 'our', 'other', 'part', 'position', 'professional', 'role', 'roles', 'senior',
  'should', 'skills', 'specialist', 'support', 'team', 'that', 'the', 'their', 'this', 'through',
  'time', 'using', 'will', 'with', 'work', 'worker', 'you', 'your'
]);

function tokens(value: string): string[] {
  return (value.normalize('NFKC').toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+(?:[+#]+)?/gu) ?? [])
    .filter((token) => token.length > 2 && !STOP_WORDS.has(token));
}

function unique(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function safeObject(value: string | null): Record<string, number> {
  if (!value) return {};
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isFinite(entry[1])
    ));
  } catch {
    return {};
  }
}

function parseRequirements(value: string | null): Array<{
  category: string;
  importance: string;
  status: string;
}> {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is { category: string; importance: string; status: string } =>
      Boolean(item) && typeof item === 'object' &&
      typeof (item as Record<string, unknown>).category === 'string' &&
      typeof (item as Record<string, unknown>).importance === 'string' &&
      typeof (item as Record<string, unknown>).status === 'string'
    );
  } catch {
    return [];
  }
}

function overlap(left: string[], right: string[]): number {
  if (!left.length || !right.length) return 0;
  const rightSet = new Set(right);
  const intersection = left.filter((token) => rightSet.has(token)).length;
  return intersection / Math.sqrt(new Set(left).size * rightSet.size);
}

function weightedTextSimilarity(
  job: RecommendationJob,
  positiveTerms: Record<string, number>,
  negativeTerms: Record<string, number>
): number | null {
  const titleTerms = new Set(tokens(job.title));
  const descriptionTerms = new Set(tokens((job.descriptionText ?? '').slice(0, 12000)));
  const terms = new Set([...titleTerms, ...descriptionTerms]);
  const weighted = (weights: Record<string, number>) => [...terms].reduce((sum, term) =>
    sum + Math.max(0, Math.min(12, weights[term] ?? 0)) * (titleTerms.has(term) ? 1.8 : 1), 0);
  const positive = weighted(positiveTerms);
  const negative = weighted(negativeTerms);
  if (positive + negative <= 0) return null;
  return clamp((positive - negative * 1.15) / (positive + negative * 1.15) * 0.5 + 0.5);
}

function titleSimilarity(title: string, targets: string[]): { score: number; matchedTitle: string | null } {
  let score = 0;
  let matchedTitle: string | null = null;
  const titleTokens = tokens(title);
  for (const target of targets) {
    const targetTokens = tokens(target);
    const similarity = onetTitleSimilarity(title, target) === 1
      ? 1
      : Math.max(overlap(titleTokens, targetTokens), titleTokens.join(' ') === targetTokens.join(' ') ? 1 : 0);
    if (similarity > score) {
      score = similarity;
      matchedTitle = target;
    }
  }
  return { score: clamp(score), matchedTitle };
}

function seniority(title: string): number {
  const text = title.toLowerCase();
  if (/\b(chief|vice president|\bvp\b|principal|executive)\b/.test(text)) return 5;
  if (/\b(director|manager|lead|staff)\b/.test(text)) return 4;
  if (/\b(senior|sr\.?|iii|iv)\b/.test(text)) return 3;
  if (/\b(mid|intermediate|ii)\b/.test(text)) return 2;
  if (/\b(entry|junior|jr\.?|i|associate)\b/.test(text)) return 1;
  return 2;
}

function ageInDays(value: string | null, now: number): number | null {
  if (!value) return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? Math.max(0, (now - timestamp) / 86400000) : null;
}

function featureBreakdown(job: RecommendationJob): Record<string, number> {
  return safeObject(job.breakdownJson);
}

function qualificationScore(job: RecommendationJob, breakdown: Record<string, number>): number | null {
  const requirements = parseRequirements(job.requirementMatchesJson)
    .filter((item) => ['skills', 'certifications'].includes(item.category) && item.status !== 'unknown');
  const judged = requirements.reduce((sum, item) =>
    sum + (item.importance === 'must' ? 3 : item.importance === 'should' ? 2 : 1), 0);
  const matched = requirements.filter((item) => item.status === 'matched').reduce((sum, item) =>
    sum + (item.importance === 'must' ? 3 : item.importance === 'should' ? 2 : 1), 0);
  const resumeEvidence = judged > 0 ? matched / judged : null;
  const resumeScore = typeof breakdown.resumeSkills === 'number'
    ? clamp(breakdown.resumeSkills / 14) : null;
  const baseMatch = typeof job.score === 'number' ? clamp(job.score / 100) : null;
  const evidence = [resumeEvidence, resumeScore].filter((value): value is number => value !== null);
  if (evidence.length && baseMatch !== null) return clamp(evidence.reduce((sum, value) => sum + value, 0) / evidence.length * 0.75 + baseMatch * 0.25);
  if (evidence.length) return clamp(evidence.reduce((sum, value) => sum + value, 0) / evidence.length);
  if (baseMatch !== null && typeof breakdown.confidence === 'number' && breakdown.confidence >= 35) return baseMatch;
  return null;
}

function companyMatch(employer: string, companies: string[]): boolean {
  const normalized = employer.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return companies.some((company) => {
    const target = company.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    return target.length > 1 && (normalized === target || normalized.includes(target));
  });
}

function rankOne(job: RecommendationJob, profile: RecommendationProfile, now: number): RankedRecommendation {
  const breakdown = featureBreakdown(job);
  const title = titleSimilarity(job.title, profile.targetTitles);
  const savedTitle = titleSimilarity(job.title, profile.savedJobs.map((item) => item.title));
  const searchSimilarity = overlap(tokens(job.title), tokens(profile.searchTerms.join(' ')));
  const behaviorSimilarity = weightedTextSimilarity(job, profile.positiveTerms, profile.negativeTerms);
  const skillTokens = unique(profile.skills.flatMap(tokens));
  const jobTokens = unique([...tokens(job.title), ...tokens((job.descriptionText ?? '').slice(0, 12000))]);
  const skillSimilarity = overlap(skillTokens, jobTokens);
  const relevanceParts = [
    { score: title.score, weight: 0.42, present: profile.targetTitles.length > 0 },
    { score: behaviorSimilarity ?? 0, weight: 0.32, present: behaviorSimilarity !== null },
    { score: searchSimilarity, weight: 0.16, present: profile.searchTerms.length > 0 },
    { score: skillSimilarity, weight: 0.10, present: profile.skills.length > 0 }
  ].filter((part) => part.present);
  const relevanceScore = relevanceParts.length
    ? relevanceParts.reduce((sum, part) => sum + part.score * part.weight, 0) /
      relevanceParts.reduce((sum, part) => sum + part.weight, 0)
    : null;

  const qualification = qualificationScore(job, breakdown);
  const age = ageInDays(job.postedAt, now) ?? ageInDays(job.firstSeenAt, now);
  const freshness = age === null ? null
    : clamp(Math.exp(-age / 30) * (job.status === 'stale' ? 0.55 : 1) *
      (ageInDays(job.lastVerifiedAt, now) !== null && (ageInDays(job.lastVerifiedAt, now) ?? 0) > 14 ? 0.8 : 1));
  const pay = typeof breakdown.pay === 'number' ? clamp(breakdown.pay / 10) : null;
  const commute = typeof breakdown.location === 'number' ? clamp(breakdown.location / 10) : null;
  const preferredCompany = companyMatch(job.employerName, profile.preferredCompanies);
  const historyCompany = companyMatch(job.employerName, profile.savedEmployers);
  const companyAffinity = preferredCompany || historyCompany ? 1 : profile.preferredCompanies.length || profile.savedEmployers.length ? 0 : null;
  const hasDescription = Boolean(job.descriptionText?.trim());
  const quality = clamp(
    (hasDescription ? 0.35 : 0) +
    (hasDescription && (job.descriptionText?.length ?? 0) >= 700 ? 0.10 : 0) +
    (job.applyUrl ? 0.25 : 0) +
    (job.locationText ? 0.12 : 0) +
    (job.payMinCents !== null || job.payMaxCents !== null ? 0.12 : 0) +
    (job.postedAt ? 0.06 : 0)
  );

  const feedbackPenalty = profile.feedback.reduce((penalty, item) => {
    const decay = Math.pow(0.5, item.ageDays / 120);
    if (item.reason === 'wrong_company' && companyMatch(job.employerName, [item.employerName])) return penalty + 0.35 * decay;
    if (item.reason === 'pay_too_low' && pay !== null && pay < 0.65) return penalty + 0.18 * decay;
    if (item.reason === 'too_far' && commute !== null && commute < 0.55) return penalty + 0.18 * decay;
    if (item.reason === 'low_quality' && quality < 0.55) return penalty + 0.16 * decay;
    if (item.reason === 'too_senior' &&
      (onetTitleSimilarity(job.title, item.title) === 1 || overlap(tokens(job.title), tokens(item.title)) >= 0.35) &&
      seniority(job.title) >= seniority(item.title)) return penalty + 0.18 * decay;
    if (['not_interested', 'wrong_industry'].includes(item.reason) &&
      (onetTitleSimilarity(job.title, item.title) === 1 || overlap(tokens(job.title), tokens(item.title)) >= 0.5)) {
      return penalty + (item.reason === 'wrong_industry' ? 0.14 : 0.12) * decay;
    }
    return penalty;
  }, 0);

  const features = [
    { name: 'relevance', score: relevanceScore, weight: profile.focus === 'relevance' ? 0.42 : 0.30 },
    { name: 'qualification', score: qualification, weight: 0.25 },
    { name: 'freshness', score: freshness, weight: 0.12 },
    { name: 'pay', score: pay, weight: profile.focus === 'pay' ? 0.22 : 0.12 },
    { name: 'commute', score: commute, weight: profile.focus === 'commute' ? 0.22 : 0.12 },
    { name: 'company', score: companyAffinity, weight: 0.08 },
    { name: 'quality', score: quality, weight: 0.08 }
  ].filter((feature): feature is { name: string; score: number; weight: number } => feature.score !== null);
  const weightTotal = features.reduce((sum, feature) => sum + feature.weight, 0);
  let score = weightTotal > 0
    ? features.reduce((sum, feature) => sum + feature.score * feature.weight, 0) / weightTotal
    : 0;
  score = clamp(score - Math.min(0.45, feedbackPenalty)) * 100;

  const fitLabel: RankedRecommendation['fitLabel'] = qualification === null
    ? 'Profile incomplete'
    : qualification >= 0.72 ? 'Strong fit'
      : qualification >= 0.42 ? 'Stretch' : 'Long shot';
  const postedAge = age;
  const isNew = postedAge !== null && postedAge <= 7 &&
    (!profile.lastExposureAt || Date.parse(job.firstSeenAt) > Date.parse(profile.lastExposureAt));
  const payMeetsMinimum = profile.minimumPayCents !== null && pay !== null && pay >= 0.7;
  const hasHigherPay = pay !== null && pay >= 0.78;
  const relatedSaved = savedTitle.score >= 0.28 ? savedTitle.matchedTitle : null;
  const reasons: string[] = [];

  if (title.score >= 0.5 && title.matchedTitle) reasons.push('Matches a target role: ' + title.matchedTitle);
  else if (relatedSaved) reasons.push('Related to a role you saved or applied to: ' + relatedSaved);
  if (skillSimilarity >= 0.18 && profile.skills.length) reasons.push('Overlaps with skills in your confirmed resume');
  if (payMeetsMinimum) reasons.push('Pay aligns with your configured minimum');
  if (commute !== null && job.distanceMiles !== null && job.distanceMiles !== undefined) {
    reasons.push('Approximately ' + Math.round(job.distanceMiles) + ' miles from your search area');
  }
  if (isNew) reasons.push('New since your last recommendations view');
  if (companyAffinity === 1) reasons.push('Employer matches a company you prefer or have saved jobs with');
  if (quality >= 0.75) reasons.push('Includes a detailed description and a direct application link');
  if (feedbackPenalty > 0.2) reasons.push('Adjusted using your recommendation feedback');
  if (!reasons.length) reasons.push('Ranked from your profile, preferences, and current job data');

  const reason = reasons[0] ?? 'Matches your current job preferences';
  const exploration = (relevanceScore ?? 0) >= 0.12 && (relevanceScore ?? 0) < 0.58 &&
    (qualification ?? 0) >= 0.42 && quality >= 0.45;
  return {
    job,
    recommendationScore: Math.round(score),
    relevanceScore: relevanceScore === null ? null : Math.round(relevanceScore * 100),
    qualificationScore: qualification === null ? null : Math.round(qualification * 100),
    fitLabel,
    reason,
    reasons,
    relatedSavedTitle: relatedSaved,
    isNew,
    hasHigherPay,
    companyAffinity: companyAffinity === 1,
    exploration
  };
}

function titleRedundancy(left: RecommendationJob, right: RecommendationJob): number {
  if (companyMatch(left.employerName, [right.employerName])) return 1;
  const onet = onetTitleSimilarity(left.title, right.title) === 1 ? 1 : 0;
  return Math.max(onet, overlap(tokens(left.title), tokens(right.title)) * 0.75,
    left.sourceNames && right.sourceNames && left.sourceNames === right.sourceNames ? 0.3 : 0);
}

export function diversifyRecommendations(
  jobs: RankedRecommendation[],
  limit: number,
  maxPerCompany = 2
): RankedRecommendation[] {
  const remaining = [...jobs];
  const selected: RankedRecommendation[] = [];
  const companyCounts = new Map<string, number>();
  const sourceCounts = new Map<string, number>();
  while (remaining.length && selected.length < limit) {
    let bestIndex = -1;
    let bestValue = Number.NEGATIVE_INFINITY;
    for (let index = 0; index < remaining.length; index += 1) {
      const candidate = remaining[index];
      if (!candidate) continue;
      const company = candidate.job.employerName.toLocaleLowerCase('en-US');
      const source = (candidate.job.sourceNames ?? 'unknown').split(',')[0]?.trim().toLocaleLowerCase('en-US') ?? 'unknown';
      if ((companyCounts.get(company) ?? 0) >= maxPerCompany || (sourceCounts.get(source) ?? 0) >= 3) continue;
      const redundancy = selected.reduce((maximum, item) =>
        Math.max(maximum, titleRedundancy(candidate.job, item.job)), 0);
      const mmr = candidate.recommendationScore * 0.78 - redundancy * 22;
      if (mmr > bestValue) {
        bestValue = mmr;
        bestIndex = index;
      }
    }
    if (bestIndex < 0) break;
    const [picked] = remaining.splice(bestIndex, 1);
    if (!picked) break;
    selected.push(picked);
    const company = picked.job.employerName.toLocaleLowerCase('en-US');
    const source = (picked.job.sourceNames ?? 'unknown').split(',')[0]?.trim().toLocaleLowerCase('en-US') ?? 'unknown';
    companyCounts.set(company, (companyCounts.get(company) ?? 0) + 1);
    sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + 1);
  }
  return selected;
}

export function buildRecommendationSections(
  jobs: RecommendationJob[],
  profile: RecommendationProfile,
  now = Date.now()
): RecommendationSection[] {
  const ranked = jobs
    .filter((job) => job.status !== 'closed')
    .map((job) => rankOne(job, profile, now))
    .sort((left, right) => right.recommendationScore - left.recommendationScore);
  const used = new Set<string>();
  const sections: RecommendationSection[] = [];
  const add = (id: string, title: string, description: string, candidates: RankedRecommendation[], limit: number) => {
    const available = candidates.filter((item) => !used.has(item.job.id));
    const selected = diversifyRecommendations(available, limit, 2);
    if (!selected.length) return;
    for (const item of selected) used.add(item.job.id);
    sections.push({ id, title, description, jobs: selected });
  };

  add('top-picks', 'Top picks today', 'Best overall balance of role relevance, qualification fit, freshness, and listing quality.', ranked, 5);
  add('new-since-visit', 'New since your last visit', 'Recently added listings you have not already seen in recommendations.',
    ranked.filter((item) => item.isNew), 4);
  add('because-saved', 'Because you saved similar roles', 'Related roles based on jobs you saved, applied to, or advanced in your application pipeline.',
    ranked.filter((item) => item.relatedSavedTitle !== null), 4);
  if (profile.includeStretchRoles) {
    add('stretch-roles', 'Stretch roles worth a look', 'Adjacent roles where your interests align but some qualifications may be a stretch.',
      ranked.filter((item) => item.fitLabel === 'Stretch' && (item.relevanceScore ?? 0) >= 25), 3);
  }
  add('higher-pay', 'Higher-paying opportunities', 'Listings with a stronger pay signal than your current minimum or available pay evidence.',
    ranked.filter((item) => item.hasHigherPay), 3);
  add('company-matches', 'Companies connected to your interests', 'Open roles from employers you prefer or have saved or applied-to positions with.',
    ranked.filter((item) => item.companyAffinity), 3);
  const explorationCount = Math.min(3, Math.max(1, Math.round(5 * profile.explorationPercent / 100)));
  if (profile.explorationPercent > 0) {
    add('explore-adjacent', 'Explore adjacent roles', 'A small exploration group surfaces qualified roles outside your usual title patterns.',
      ranked.filter((item) => item.exploration && item.fitLabel !== 'Long shot'), explorationCount);
  }
  return sections;
}

export function rankRecommendations(
  jobs: RecommendationJob[],
  profile: RecommendationProfile,
  now = Date.now()
): RecommendationSection[] {
  return buildRecommendationSections(jobs, profile, now);
}

export function recommendationTokens(value: string): string[] {
  return unique(tokens(value));
}
