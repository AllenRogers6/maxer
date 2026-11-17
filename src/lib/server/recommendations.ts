import { onetTitleSimilarity as legacyOnetTitleSimilarity } from './onet-title-taxonomy.js';
import { assessJobQuality, onetSimilarity } from './recommendation-platform.js';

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
  qualityScore?: number | null;
  riskLevel?: 'low' | 'elevated' | 'high' | 'critical' | null;
  semanticSimilarity?: number | null;
  occupationSimilarity?: number | null;
  candidateSources?: string | null;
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
  savedPayBaselineCents: number | null;
  positiveTerms: Record<string, number>;
  negativeTerms: Record<string, number>;
  feedback: RecommendationFeedback[];
  minimumPayCents: number | null;
  maxCommuteMinutes: number;
  focus: RecommendationFocus;
  includeStretchRoles: boolean;
  explorationPercent: number;
  lastExposureAt: string | null;
  featureWeights?: { relevance: number; qualification: number; freshness: number; pay: number; commute: number; company: number; quality: number };
  feedbackDecayDays?: number;
  maxPerCompany?: number;
  maxPerSource?: number;
  explorationStrategy?: 'balanced' | 'adjacent-careers' | 'new-employers' | 'skill-expansion';
  modelCoefficients?: Record<string, number>;
  qualityTolerance?: 'strict' | 'balanced' | 'inclusive';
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
  skillsMatch: boolean;
  exploration: boolean;
  featureVector?: Record<string, number>;
  qualityRisk?: 'low' | 'elevated' | 'high' | 'critical';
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

const SKILL_GRAPH: Record<string, string[]> = {
  python: ['sql', 'pandas', 'numpy', 'data analysis', 'automation'],
  sql: ['python', 'data analysis', 'excel', 'power bi', 'database administration'],
  javascript: ['typescript', 'react', 'nodejs', 'web development'],
  typescript: ['javascript', 'react', 'nodejs', 'web development'],
  'active directory': ['windows server', 'powershell', 'group policy', 'microsoft 365'],
  windows: ['active directory', 'powershell', 'windows server', 'microsoft 365'],
  'microsoft excel': ['data analysis', 'pivot tables', 'power bi', 'sql'],
  excel: ['data analysis', 'pivot tables', 'power bi', 'sql'],
  aws: ['cloud computing', 'terraform', 'docker', 'linux', 'iam'],
  azure: ['cloud computing', 'powershell', 'active directory', 'microsoft 365'],
  kubernetes: ['docker', 'helm', 'terraform', 'linux', 'ci cd'],
  docker: ['kubernetes', 'linux', 'ci cd', 'terraform'],
  linux: ['bash', 'docker', 'networking', 'cloud computing'],
  'customer service': ['customer support', 'crm', 'conflict resolution', 'communication'],
  'customer support': ['customer service', 'crm', 'technical support', 'troubleshooting'],
  'project management': ['agile', 'scrum', 'risk management', 'stakeholder management'],
  bookkeeping: ['accounting', 'accounts payable', 'accounts receivable', 'excel']
};

export function adjacentSkillTerms(skills: string[]): string[] {
  const output = new Set<string>();
  for (const skill of skills) {
    const normalized = skill.normalize('NFKC').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim();
    for (const related of SKILL_GRAPH[normalized] ?? []) output.add(related);
  }
  return [...output];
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
    const baseSimilarity = legacyOnetTitleSimilarity(title, target) === 1
      ? 1
      : Math.max(overlap(titleTokens, targetTokens), titleTokens.join(' ') === targetTokens.join(' ') ? 1 : 0);
    const levelDifference = Math.abs(seniority(title) - seniority(target));
    const similarity = baseSimilarity * Math.max(0.55, 1 - levelDifference * 0.16);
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
  const evidence: Array<{ score: number; weight: number }> = [];
  if (judged > 0) evidence.push({ score: matched / judged, weight: 0.60 });
  if (typeof breakdown.resumeSkills === 'number') evidence.push({ score: clamp(breakdown.resumeSkills / 14), weight: 0.60 });
  if (typeof breakdown.entryLevel === 'number') evidence.push({ score: clamp(breakdown.entryLevel / 14), weight: 0.25 });
  if (typeof breakdown.education === 'number') evidence.push({ score: clamp(breakdown.education / 8), weight: 0.15 });
  if (!evidence.length) return null;
  const weightTotal = evidence.reduce((sum, item) => sum + item.weight, 0);
  return clamp(evidence.reduce((sum, item) => sum + item.score * item.weight, 0) / weightTotal);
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
  const savedTitle = profile.savedJobs.reduce((best, saved) => {
    const matched = titleSimilarity(job.title, [saved.title]);
    const decay = Math.pow(0.5, Math.max(0, saved.ageDays) / 120);
    const weighted = matched.score * Math.min(1, saved.strength / 3.8) * decay;
    return weighted > best.score ? { score: weighted, matchedTitle: matched.matchedTitle } : best;
  }, { score: 0, matchedTitle: null as string | null });
  const searchTerms = tokens(profile.searchTerms.join(' '));
  const searchSimilarity = Math.max(overlap(tokens(job.title), searchTerms),
    overlap(tokens((job.descriptionText ?? '').slice(0, 12000)), searchTerms));
  const searchableTokens = new Set(tokens(job.title + ' ' + (job.descriptionText ?? '').slice(0, 12000)));
  const preferredKeywordSimilarity = profile.preferredKeywords.length
    ? profile.preferredKeywords.filter((keyword) => {
      const phraseTokens = tokens(keyword);
      return phraseTokens.length > 0 && phraseTokens.every((token) => searchableTokens.has(token));
    }).length / profile.preferredKeywords.length
    : null;
  const behaviorSimilarity = weightedTextSimilarity(job, profile.positiveTerms, profile.negativeTerms);
  const skillTokens = unique(profile.skills.flatMap(tokens));
  const adjacentTokens = unique(adjacentSkillTerms(profile.skills).flatMap(tokens));
  const jobTokens = unique([...tokens(job.title), ...tokens((job.descriptionText ?? '').slice(0, 12000))]);
  const skillSimilarity = clamp(overlap(skillTokens, jobTokens) + overlap(adjacentTokens, jobTokens) * 0.35);
  const relevanceParts = [
    { score: title.score, weight: 0.42, present: profile.targetTitles.length > 0 },
    { score: behaviorSimilarity ?? 0, weight: 0.32, present: behaviorSimilarity !== null },
    { score: searchSimilarity, weight: 0.14, present: profile.searchTerms.length > 0 },
    { score: skillSimilarity, weight: 0.10, present: profile.skills.length > 0 },
    { score: preferredKeywordSimilarity ?? 0, weight: 0.12, present: preferredKeywordSimilarity !== null }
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
  const estimatedCommute = job.distanceMiles !== null ? 5 + job.distanceMiles * 2.6 : null;
  const commute = typeof breakdown.location === 'number' ? clamp(breakdown.location / 10)
    : estimatedCommute !== null
      ? clamp(1 - estimatedCommute / Math.max(15, profile.maxCommuteMinutes * 1.5))
      : null;
  const pay = typeof breakdown.pay === 'number' ? clamp(breakdown.pay / 10) : null;
  const hourlyPay = job.currency?.toUpperCase() === 'USD' && job.payMinCents !== null && job.payMinCents >= 0
    ? job.payPeriod === 'hour' ? job.payMinCents
      : job.payPeriod === 'day' ? Math.round(job.payMinCents / 8)
        : job.payPeriod === 'week' ? Math.round(job.payMinCents / 40)
          : job.payPeriod === 'month' ? Math.round(job.payMinCents * 12 / 2080)
            : job.payPeriod === 'year' ? Math.round(job.payMinCents / 2080) : null
    : null;
  const payMeetsMinimum = profile.minimumPayCents !== null && hourlyPay !== null &&
    hourlyPay >= profile.minimumPayCents;
  const hasHigherPay = hourlyPay !== null && profile.savedPayBaselineCents !== null
    ? hourlyPay >= profile.savedPayBaselineCents * 1.1
    : pay !== null && pay >= 0.78;
  const preferredCompany = companyMatch(job.employerName, profile.preferredCompanies);
  const historyCompany = companyMatch(job.employerName, profile.savedEmployers);
  const companyAffinity = preferredCompany || historyCompany ? 1 : profile.preferredCompanies.length || profile.savedEmployers.length ? 0 : null;
  const qualityAssessment = assessJobQuality(job);
  const suspiciousCount = qualityAssessment.signals.filter((signal) => ['candidate_fee','money_transfer','fake_check','equipment_purchase'].includes(signal.code)).length;
  const verifiedAge = ageInDays(job.lastVerifiedAt, now);
  const quality = typeof job.qualityScore === 'number' ? clamp(job.qualityScore / 100) : clamp(qualityAssessment.score / 100);
  const riskLevel = job.riskLevel ?? qualityAssessment.riskLevel;
  const riskPenalty = riskLevel === 'critical' ? 0.45 : riskLevel === 'high' ? 0.22 : riskLevel === 'elevated' ? 0.06 : 0;

  const feedbackPenalty = profile.feedback.reduce((penalty, item) => {
    const decay = Math.pow(0.5, item.ageDays / Math.max(7, profile.feedbackDecayDays ?? 120));
    if (item.reason === 'wrong_company' && companyMatch(job.employerName, [item.employerName])) return penalty + 0.35 * decay;
    if (item.reason === 'pay_too_low' && pay !== null && pay < 0.65) return penalty + 0.18 * decay;
    if (item.reason === 'too_far' && commute !== null && commute < 0.55) return penalty + 0.18 * decay;
    if (item.reason === 'low_quality' && quality < 0.55) return penalty + 0.16 * decay;
    if (item.reason === 'too_senior' &&
      (legacyOnetTitleSimilarity(job.title, item.title) === 1 || overlap(tokens(job.title), tokens(item.title)) >= 0.35) &&
      seniority(job.title) >= seniority(item.title)) return penalty + 0.18 * decay;
    if (['not_interested', 'wrong_industry'].includes(item.reason) &&
      (legacyOnetTitleSimilarity(job.title, item.title) === 1 || overlap(tokens(job.title), tokens(item.title)) >= 0.5)) {
      return penalty + (item.reason === 'wrong_industry' ? 0.14 : 0.12) * decay;
    }
    return penalty;
  }, 0);

  const focusScale = profile.focus === 'pay'
    ? { relevance: 0.65, qualification: 0.85, freshness: 0.9, pay: 1.8, commute: 0.7, company: 0.9, quality: 1 }
    : profile.focus === 'commute'
      ? { relevance: 0.75, qualification: 0.85, freshness: 0.9, pay: 0.7, commute: 1.8, company: 0.9, quality: 1 }
      : profile.focus === 'relevance'
        ? { relevance: 1.5, qualification: 1.2, freshness: 0.9, pay: 0.8, commute: 0.8, company: 0.8, quality: 1 }
        : { relevance: 1, qualification: 1, freshness: 1, pay: 1, commute: 1, company: 1, quality: 1 };
  const defaults = profile.focus === 'pay'
    ? { relevance: 0.14, qualification: 0.13, freshness: 0.05, pay: 0.5, commute: 0.05, company: 0.04, quality: 0.09 }
    : profile.focus === 'commute'
      ? { relevance: 0.14, qualification: 0.13, freshness: 0.05, pay: 0.05, commute: 0.5, company: 0.04, quality: 0.09 }
      : { relevance: profile.focus === 'relevance' ? 0.42 : 0.30, qualification: 0.25, freshness: 0.12, pay: 0.12, commute: 0.12, company: 0.08, quality: 0.08 };
  const selectedWeights = profile.featureWeights ?? defaults;
  const base = Object.values(selectedWeights).some((weight) => weight > 0) ? selectedWeights : defaults;
  const semanticSimilarity = clamp(job.semanticSimilarity ?? 0);
  const occupationSimilarity = Math.max(job.occupationSimilarity ?? 0,
    ...profile.targetTitles.map((target) => Math.max(legacyOnetTitleSimilarity(job.title, target), onetSimilarity(job.title, target))));
  const features = [
    { name: 'relevance', score: relevanceScore, weight: base.relevance * focusScale.relevance },
    { name: 'qualification', score: qualification, weight: base.qualification * focusScale.qualification },
    { name: 'freshness', score: freshness, weight: base.freshness * focusScale.freshness },
    { name: 'pay', score: pay, weight: base.pay * focusScale.pay },
    { name: 'commute', score: commute, weight: base.commute * focusScale.commute },
    { name: 'company', score: companyAffinity, weight: base.company * focusScale.company },
    { name: 'quality', score: quality, weight: base.quality * focusScale.quality },
    { name: 'semantic', score: semanticSimilarity || null, weight: 0.14 },
    { name: 'occupation', score: occupationSimilarity || null, weight: 0.12 }
  ].filter((feature): feature is { name: string; score: number; weight: number } => feature.score !== null);
  const weightTotal = features.reduce((sum, feature) => sum + feature.weight, 0);
  let score = weightTotal > 0 ? features.reduce((sum, feature) => sum + feature.score * feature.weight, 0) / weightTotal : 0;
  const featureVector = Object.fromEntries(features.map((feature) => [feature.name, feature.score]));
  if (profile.modelCoefficients && Object.keys(profile.modelCoefficients).length) {
    const linear = (profile.modelCoefficients.intercept ?? 0) +
      Object.entries(featureVector).reduce((sum, [name, value]) => sum + value * (profile.modelCoefficients?.[name] ?? 0), 0);
    const probability = 1 / (1 + Math.exp(-Math.max(-35, Math.min(35, linear))));
    score = score * 0.7 + probability * 0.3;
  }
  const tolerance = profile.qualityTolerance ?? 'balanced';
  const adjustedRiskPenalty = tolerance === 'strict' ? riskPenalty * 1.5 : tolerance === 'inclusive' ? riskPenalty * 0.5 : riskPenalty;
  score = clamp(score - Math.min(0.45, feedbackPenalty) - adjustedRiskPenalty) * 100;

  const fitLabel: RankedRecommendation['fitLabel'] = qualification === null
    ? 'Profile incomplete'
    : qualification >= 0.72 ? 'Strong fit'
      : qualification >= 0.42 ? 'Stretch' : 'Long shot';
  const postedAge = age;
  const isNew = postedAge !== null && postedAge <= 7 &&
    (!profile.lastExposureAt || Date.parse(job.firstSeenAt) > Date.parse(profile.lastExposureAt));
  const relatedSaved = savedTitle.score >= 0.28 ? savedTitle.matchedTitle : null;
  const reasons: string[] = [];

  if (title.score >= 0.5 && title.matchedTitle) reasons.push('Matches a target role: ' + title.matchedTitle);
  else if (relatedSaved) reasons.push('Related to a role you saved or applied to: ' + relatedSaved);
  if (skillSimilarity >= 0.18 && profile.skills.length) reasons.push('Overlaps with skills in your confirmed resume');
  if (payMeetsMinimum) reasons.push('Pay aligns with your configured minimum');
  if (commute !== null && job.distanceMiles !== null && job.distanceMiles !== undefined) {
    reasons.push('Approximately ' + Math.round(job.distanceMiles) + ' miles from your search area');
    if (estimatedCommute !== null) reasons.push('Estimated one-way commute: about ' + Math.round(estimatedCommute) + ' minutes');
  }
  if (isNew) reasons.push('New since your last recommendations view');
  if (companyAffinity === 1) reasons.push('Employer matches a company you prefer or have saved jobs with');
  if (quality >= 0.75) reasons.push('Includes a detailed description and a direct application link');
  if (suspiciousCount > 0) reasons.push('Listing contains an unusual payment or application-fee signal; verify the employer before proceeding');
  if (verifiedAge !== null && verifiedAge > 30) reasons.push('Listing has not been verified recently');
  if (feedbackPenalty > 0.2) reasons.push('Adjusted using your recommendation feedback');
  if (!reasons.length) reasons.push('Ranked from your profile, preferences, and current job data');

  if (semanticSimilarity >= 0.62) reasons.push('Semantically similar to your target roles and experience');
  if (occupationSimilarity >= 0.65 && occupationSimilarity < 1) reasons.push('Related occupation identified using O*NET career relationships');
  if (riskLevel === 'critical' || riskLevel === 'high') reasons.push('High-risk listing signals detected; verify the employer and application destination before sharing information');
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
    skillsMatch: skillSimilarity >= 0.18 && profile.skills.length > 0,
    exploration,
    featureVector,
    qualityRisk: riskLevel
  };
}

function titleRedundancy(left: RecommendationJob, right: RecommendationJob): number {
  if (companyMatch(left.employerName, [right.employerName])) return 1;
  const onet = Math.max(legacyOnetTitleSimilarity(left.title, right.title), onetSimilarity(left.title, right.title));
  return Math.max(onet, overlap(tokens(left.title), tokens(right.title)) * 0.75,
    left.sourceNames && right.sourceNames && left.sourceNames === right.sourceNames ? 0.3 : 0);
}

export function diversifyRecommendations(
  jobs: RankedRecommendation[],
  limit: number,
  maxPerCompany = 2,
  maxPerSource = 3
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
      if ((companyCounts.get(company) ?? 0) >= maxPerCompany || (sourceCounts.get(source) ?? 0) >= maxPerSource) continue;
      const redundancy = selected.reduce((maximum, item) =>
        Math.max(maximum, titleRedundancy(candidate.job, item.job)), 0);
      const occupationRedundancy = selected.reduce((maximum, item) => Math.max(maximum, onetSimilarity(candidate.job.title, item.job.title) * 0.6), 0);
      const sourcePenalty = Math.max(0, (sourceCounts.get(source) ?? 0) - 1) * 4;
      const mmr = candidate.recommendationScore * 0.74 - Math.max(redundancy, occupationRedundancy) * 24 - sourcePenalty;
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
  const sections: RecommendationSection[] = [];
  const add = (id: string, title: string, description: string, candidates: RankedRecommendation[], limit: number) => {
    const selected = diversifyRecommendations(candidates, limit, profile.maxPerCompany ?? 2, profile.maxPerSource ?? 3);
    if (selected.length) sections.push({ id, title, description, jobs: selected });
  };

  add('top-picks', 'Top picks today', 'Best overall balance of role relevance, qualification fit, freshness, and listing quality.', ranked, 5);
  add('new-since-visit', 'New since your last visit', 'Recently added listings you have not already seen in recommendations.',
    ranked.filter((item) => item.isNew || item.job.candidateSources?.includes('recent')), 4);
  add('because-saved', 'Because you saved similar roles', 'Related roles based on jobs you saved, applied to, or advanced in your application pipeline.',
    ranked.filter((item) => item.relatedSavedTitle !== null || item.job.candidateSources?.includes('saved-company') || item.job.candidateSources?.includes('saved-category')), 4);
  if (profile.includeStretchRoles) {
    add('stretch-roles', 'Stretch roles worth a look', 'Adjacent roles where your interests align but some qualifications may be a stretch.',
      ranked.filter((item) => item.fitLabel === 'Stretch' && (item.relevanceScore ?? 0) >= 25), 3);
  }
  add('higher-pay', 'Higher-paying opportunities', 'Listings with a stronger pay signal than your current minimum or available pay evidence.',
    ranked.filter((item) => item.hasHigherPay), 3);
  add('company-matches', 'Companies connected to your interests', 'Open roles from employers you prefer or have saved or applied-to positions with.',
    ranked.filter((item) => item.companyAffinity), 3);
  add('skills-match', 'Companies hiring for your skills', 'Employers with active listings that overlap with skills in your confirmed resume and adjacent skill paths.',
    ranked.filter((item) => item.skillsMatch || item.job.candidateSources?.includes('skills-match')), 4);
  add('new-employers', 'New employers to explore', 'Recent listings from employers not present in your saved or applied job history.',
    ranked.filter((item) => !item.companyAffinity && item.qualityRisk !== 'critical' && item.qualityRisk !== 'high'), 3);
  add('high-quality', 'Higher-confidence listings', 'Listings with fewer completeness and risk signals. A known job platform is not proof of employer identity.',
    ranked.filter((item) => item.qualityRisk === 'low' && (item.featureVector?.quality ?? 0) >= 0.75), 3);
  add('adjacent-careers', 'Related career paths', 'Roles connected to your target occupations through O*NET related-occupation data.',
    ranked.filter((item) => (item.featureVector?.occupation ?? 0) >= 0.35 && (item.featureVector?.occupation ?? 0) < 1), 4);
  add('semantic-matches', 'Similar work, different titles', 'Opportunities found through local semantic similarity, not only title keywords.',
    ranked.filter((item) => (item.featureVector?.semantic ?? 0) >= 0.55 || item.job.candidateSources?.includes('semantic')), 4);
  const explorationCount = Math.min(5, Math.max(1, Math.round(5 * profile.explorationPercent / 100)));
  if (profile.explorationPercent > 0) {
    const explore = profile.explorationStrategy === 'new-employers'
      ? ranked.filter((item) => !item.companyAffinity && item.exploration)
      : profile.explorationStrategy === 'skill-expansion'
        ? ranked.filter((item) => item.skillsMatch && item.exploration)
        : profile.explorationStrategy === 'adjacent-careers'
          ? ranked.filter((item) => (item.featureVector?.occupation ?? 0) >= 0.35 && (item.featureVector?.occupation ?? 0) < 1)
          : ranked.filter((item) => item.exploration && item.fitLabel !== 'Long shot');
    add('explore-adjacent', 'Explore adjacent roles', 'A configurable exploration group surfaces qualified roles beyond your usual title patterns.', explore, explorationCount);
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
