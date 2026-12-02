import { parseJobContent, type ParsedJobContent, type RequirementImportance } from '../job-content.js';
import { onetTitleSimilarity } from './onet-title-taxonomy.js';
import { matchesRequirementPhrase } from './resume-matching.js';

interface CandidateExperienceEntry {
  title: string | null;
  organization: string | null;
  startDate: string | null;
  endDate: string | null;
  text: string;
}

export interface CandidateEvidence {
  skills: string[];
  certifications: string[];
  education: string;
  experience: string;
  languages: string;
  summary?: string;
  portfolioUrl?: string;
  projects?: string;
  volunteerExperience?: string;
  awards?: string;
  experienceEntries?: CandidateExperienceEntry[];
}

export interface MatchingPreferences {
  radiusMiles: number;
  employmentTypes: string[];
  includeRemote: boolean;
  preferredWorkArrangement?: 'any' | 'remote' | 'hybrid' | 'onsite';
  includeContract: boolean;
  minimumPayCents: number | null;
  searchQuery: string;
  targetTitles: string[];
  requiredKeywords: string[];
  preferredKeywords: string[];
  excludedKeywords: string[];
  maxPostingAgeDays: number | null;
  softRequiredKeywords?: string[];
  softExcludedKeywords?: string[];
  allowedCompanies?: string[];
  preferredCompanies?: string[];
  blockedCompanies?: string[];
  preferredIndustries?: string[];
  preferredShifts?: string[];
  maxCommuteMinutes?: number;
  minimumPayHard?: boolean;
  maxPostingAgeHard?: boolean;
  maxCommuteHard?: boolean;
  workArrangementHard?: boolean;
  preferredIndustriesHard?: boolean;
  preferredShiftsHard?: boolean;
  matchScoringSignals?: MatchScoringSignal[];
}

export interface MatchingJob {
  title: string;
  employerName: string;
  locationText: string | null;
  employmentType: string | null;
  employmentRelationship: string | null;
  workArrangement: string | null;
  descriptionText: string | null;
  postedAt: string | null;
  status?: 'active' | 'stale' | 'closed' | 'unknown';
  hourlyPayRange?: { minCents: number; maxCents: number } | null;
  payMinCents?: number | null;
  payMaxCents?: number | null;
  payPeriod?: string | null;
  currency?: string | null;
  currencyRatesToUsd?: Record<string, number>;
}

export interface RequirementMatch {
  requirement: string;
  category: string;
  importance: RequirementImportance;
  status: 'matched' | 'not_matched' | 'unknown';
  confidence: number;
  hardKnockout?: boolean;
}

export interface MatchScore {
  score: number;
  breakdown: Record<string, number>;
  reasons: string[];
  excluded: boolean;
  exclusionReason: string | null;
  requirementMatches: RequirementMatch[];
}

export interface MatchScoringSignal {
  id: string;
  label: string;
  type: 'builtin' | 'custom';
  enabled: boolean;
  weight: number;
  terms?: string[];
}

export const DEFAULT_MATCH_SCORING_SIGNALS: MatchScoringSignal[] = [
  { id: 'qualification', label: 'Qualification fit', type: 'builtin', enabled: true, weight: 40 },
  { id: 'experience', label: 'Relevant work experience', type: 'builtin', enabled: false, weight: 0 },
  { id: 'education', label: 'Education requirements', type: 'builtin', enabled: false, weight: 0 },
  { id: 'skills', label: 'Required skills', type: 'builtin', enabled: false, weight: 0 },
  { id: 'certifications', label: 'Certifications and licenses', type: 'builtin', enabled: false, weight: 0 },
  { id: 'role', label: 'Role relevance', type: 'builtin', enabled: true, weight: 20 },
  { id: 'location', label: 'Location fit', type: 'builtin', enabled: true, weight: 12 },
  { id: 'compensation', label: 'Compensation', type: 'builtin', enabled: true, weight: 8 },
  { id: 'employment', label: 'Employment fit', type: 'builtin', enabled: true, weight: 5 },
  { id: 'freshness', label: 'Posting freshness', type: 'builtin', enabled: true, weight: 4 },
  { id: 'keywords', label: 'Keywords', type: 'builtin', enabled: true, weight: 4 },
  { id: 'employer', label: 'Employer preference', type: 'builtin', enabled: true, weight: 2 },
  { id: 'industry', label: 'Industry preference', type: 'builtin', enabled: true, weight: 2 },
  { id: 'schedule', label: 'Schedule preference', type: 'builtin', enabled: true, weight: 1 },
  { id: 'behavior', label: 'Your job-search history', type: 'builtin', enabled: true, weight: 2 },
  { id: 'plugins', label: 'Plugin adjustments', type: 'builtin', enabled: false, weight: 0 }
];

export function sanitizeMatchScoringSignals(value: unknown): MatchScoringSignal[] {
  const requested = Array.isArray(value) ? value.filter((item): item is Record<string, unknown> =>
    Boolean(item) && typeof item === 'object' && !Array.isArray(item)
  ) : [];
  const byId = new Map(requested.map((item) => [String(item.id ?? ''), item]));
  const builtins = DEFAULT_MATCH_SCORING_SIGNALS.map((defaults) => {
    const item = byId.get(defaults.id);
    return {
      ...defaults,
      enabled: typeof item?.enabled === 'boolean' ? item.enabled : defaults.enabled,
      weight: typeof item?.weight === 'number' && Number.isFinite(item.weight)
        ? Math.max(0, Math.min(100, Math.round(item.weight)))
        : defaults.weight
    };
  });
  const seenCustomLabels = new Set<string>();
  const custom = requested.flatMap((item): MatchScoringSignal[] => {
    const id = typeof item.id === 'string' ? item.id : '';
    const label = typeof item.label === 'string' ? item.label.trim().slice(0, 60) : '';
    if (item.type !== 'custom' || !/^custom-[a-z0-9-]{8,56}$/i.test(id) ||
      !label || byId.get(id) !== item) return [];
    const rawTerms = Array.isArray(item.terms) ? item.terms : [];
    const terms = [...new Set(rawTerms.filter((term): term is string =>
      typeof term === 'string' && term.trim().length >= 2 && term.trim().length <= 60
    ).map((term) => term.trim()))].slice(0, 20);
    const labelKey = label.toLocaleLowerCase('en-US');
    if (!terms.length || seenCustomLabels.has(labelKey)) return [];
    seenCustomLabels.add(labelKey);
    return [{
      id,
      label,
      type: 'custom',
      enabled: item.enabled === true,
      weight: typeof item.weight === 'number' && Number.isFinite(item.weight)
        ? Math.max(0, Math.min(100, Math.round(item.weight)))
        : 5,
      terms
    }];
  }).filter((item, index, all) => all.findIndex((candidate) => candidate.id === item.id) === index).slice(0, 12);
  return [...builtins, ...custom];
}

const MAX_POINTS = {
  stability: 10,
  location: 10,
  employmentType: 8,
  pay: 10,
  freshness: 6,
  targetRole: 14,
  occupationalSkills: 8,
  resumeSkills: 14,
  preferredKeywords: 6,
  softPreferences: 10,
  company: 5,
  industry: 5,
  schedule: 5,
  behavior: 6
} as const;

type BehaviorState =
  | 'saved' | 'applied' | 'hidden' | 'assessment' | 'interview_requested'
  | 'interview_scheduled' | 'offer' | 'rejected' | 'withdrawn';

export interface BehaviorExample {
  title: string;
  descriptionText: string | null;
  state: BehaviorState;
  ageDays?: number;
}

export interface BehaviorProfile {
  positive: Record<string, number>;
  negative: Record<string, number>;
  positiveExamples: number;
  negativeExamples: number;
}

export function createBehaviorProfile(examples: BehaviorExample[], decayDays = 120): BehaviorProfile {
  const positive: Record<string, number> = {};
  const negative: Record<string, number> = {};
  let positiveExamples = 0;
  let negativeExamples = 0;
  const stopWords = new Set(['about', 'after', 'against', 'assistant', 'associate', 'based', 'career', 'company',
    'experience', 'experienced', 'full', 'fulltime', 'general', 'including', 'level', 'looking', 'manager',
    'new', 'position', 'professional', 'role', 'senior', 'specialist', 'support', 'team', 'the', 'with', 'worker']);
  const weights: Record<BehaviorState, number> = {
    saved: 1.6,
    applied: 2.2,
    hidden: 2,
    assessment: 2.5,
    interview_requested: 3,
    interview_scheduled: 3.2,
    offer: 3.8,
    rejected: 0,
    withdrawn: 0
  };

  for (const example of examples.slice(0, 400)) {
    const negativeSignal = example.state === 'hidden';
    const positiveSignal = !negativeSignal && !['rejected', 'withdrawn'].includes(example.state);
    if (!negativeSignal && !positiveSignal) continue;
    if (negativeSignal) negativeExamples += 1;
    else positiveExamples += 1;
    const decay = Math.pow(0.5, Math.max(0, example.ageDays ?? 0) / Math.max(7, Math.min(730, decayDays)));
    const weight = weights[example.state] * decay;
    const target = negativeSignal ? negative : positive;
    const terms = new Set(tokens(example.title).filter((token) => token.length > 2 && !stopWords.has(token)));
    if (example.descriptionText) {
      const parsed = parseJobContent(example.descriptionText, { title: example.title });
      for (const skill of parsed.extractedSkills) {
        for (const token of tokens(skill.name)) if (token.length > 2 && !stopWords.has(token)) terms.add(token);
      }
    }
    for (const term of terms) target[term] = Math.min(24, (target[term] ?? 0) + weight);
  }

  return { positive, negative, positiveExamples, negativeExamples };
}

const INDUSTRY_TERMS: Record<string, string[]> = {
  healthcare: ['healthcare', 'hospital', 'clinic', 'medical', 'nursing', 'patient care', 'pharmacy', 'dental'],
  technology: ['software', 'technology', 'information technology', 'it support', 'developer', 'cybersecurity', 'cloud computing'],
  finance: ['financial services', 'banking', 'bank', 'accounting', 'bookkeeping', 'insurance', 'investment'],
  education: ['education', 'school', 'university', 'college', 'teacher', 'tutor', 'student services'],
  retail: ['retail', 'store', 'cashier', 'merchandise', 'sales floor', 'point of sale'],
  logistics: ['warehouse', 'shipping', 'receiving', 'supply chain', 'delivery', 'distribution center'],
  manufacturing: ['manufacturing', 'production', 'assembly', 'machine operator', 'fabrication'],
  hospitality: ['restaurant', 'hotel', 'hospitality', 'food service', 'server', 'housekeeping'],
  construction: ['construction', 'carpentry', 'electrician', 'plumbing', 'hvac', 'jobsite'],
  government: ['government', 'public sector', 'municipal', 'county agency', 'federal agency'],
  professional_services: ['consulting', 'professional services', 'legal services', 'law firm', 'accounting firm'],
  cleaning_facilities: ['janitorial', 'commercial cleaning', 'custodial', 'facilities maintenance', 'building services']
};


const TITLE_SYNONYMS = [
  ['customer service representative', 'customer service rep', 'customer support representative', 'customer support rep', 'customer support agent', 'customer service agent'],
  ['software engineer', 'software developer', 'application developer', 'backend developer', 'frontend developer', 'full stack developer'],
  ['administrative assistant', 'admin assistant', 'office assistant', 'office administrator', 'administrative coordinator', 'executive assistant'],
  ['help desk technician', 'help desk analyst', 'helpdesk technician', 'it support specialist', 'technical support specialist', 'service desk analyst', 'desktop support technician'],
  ['sales representative', 'sales rep', 'sales associate', 'account representative', 'account executive'],
  ['warehouse associate', 'warehouse worker', 'material handler', 'package handler', 'freight handler'],
  ['call center representative', 'call centre representative', 'contact center representative', 'customer care representative', 'contact centre agent'],
  ['front desk receptionist', 'receptionist', 'front desk associate', 'guest services representative'],
  ['data entry clerk', 'data entry specialist', 'data entry operator', 'data processing clerk'],
  ['inventory clerk', 'inventory specialist', 'stock clerk', 'stock associate', 'order picker'],
  ['shipping clerk', 'receiving clerk', 'shipping and receiving clerk', 'logistics clerk'],
  ['bookkeeper', 'accounting clerk', 'accounts payable clerk', 'accounts receivable clerk', 'billing clerk'],
  ['human resources specialist', 'hr specialist', 'hr coordinator', 'recruiting coordinator', 'talent acquisition specialist'],
  ['project manager', 'project coordinator', 'project management specialist', 'implementation coordinator'],
  ['operations analyst', 'business analyst', 'management analyst', 'process analyst'],
  ['systems administrator', 'system administrator', 'network administrator', 'it administrator'],
  ['commercial cleaner', 'janitor', 'custodian', 'custodial worker', 'building cleaner'],
  ['maintenance technician', 'maintenance worker', 'facilities maintenance technician', 'general repair technician'],
  ['delivery driver', 'route delivery driver', 'delivery associate'],
  ['caregiver', 'home health aide', 'personal care aide', 'home care aide']
];

const SKILL_ALIASES = new Map<string, string>([
  ['js', 'javascript'], ['node js', 'nodejs'], ['node.js', 'nodejs'],
  ['ts', 'typescript'], ['postgres', 'postgresql'], ['postgres sql', 'postgresql'],
  ['k8s', 'kubernetes'], ['amazon web services', 'aws'], ['google cloud platform', 'gcp'],
  ['microsoft excel', 'excel'], ['ms excel', 'excel'], ['c sharp', 'c#'],
  ['c plus plus', 'c++'], ['dotnet', '.net'], ['customer service', 'customer support']
]);

function tokens(value: string): string[] {
  return (value.normalize('NFKC').toLocaleLowerCase('en-US').match(/[\p{L}\p{N}]+(?:[+#]+)?/gu) ?? [])
    .map((token) => token.length > 5 && token.endsWith('ies') ? token.slice(0, -3) + 'y'
      : token.length > 4 && token.endsWith('s') && !/(ss|us|is)$/.test(token) ? token.slice(0, -1) : token);
}

function normalizePhrase(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}+#.]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

function containsPhrase(haystack: string, needle: string): boolean {
  const target = tokens(needle);
  if (!target.length) return false;
  const source = tokens(haystack);
  if (target.length > source.length) return false;
  for (let index = 0; index <= source.length - target.length; index += 1) {
    if (target.every((token, offset) => token === source[index + offset])) return true;
  }
  return false;
}

function canonicalSkill(value: string): string {
  const normalized = normalizePhrase(value);
  return SKILL_ALIASES.get(normalized) ?? normalized;
}

function uniqueTerms(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter((value) => value.length >= 2 && value.length <= 100))];
}

function canonicalEmploymentType(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.toLowerCase().replace(/[^a-z]/g, '');
  if (['fulltime', 'permanent'].includes(normalized)) return 'fulltime';
  if (['parttime'].includes(normalized)) return 'parttime';
  if (['contract', 'contractor', '1099', 'independentcontractor'].includes(normalized)) return 'contract';
  if (['temporary', 'temp', 'seasonal'].includes(normalized)) return 'temporary';
  if (['intern', 'internship'].includes(normalized)) return 'internship';
  return normalized;
}

function candidateEducationLevel(value: string): number | null {
  const text = value.toLowerCase();
  if (/\b(?:ph\.?d\.?|doctorate|doctoral|doctor of)\b/.test(text)) return 5;
  if (/\b(?:master'?s?|mba|m\.?s\.?|m\.?a\.?|graduate degree)\b/.test(text)) return 4;
  if (/\b(?:bachelor'?s?|b\.?s\.?|b\.?a\.?|undergraduate degree)\b/.test(text)) return 3;
  if (/\b(?:associate'?s?|a\.?s\.?|a\.?a\.?)\b/.test(text)) return 2;
  if (/\b(?:high school|ged|diploma)\b/.test(text)) return 1;
  return null;
}

function candidateExperienceYears(value: string): number | null {
  const years = [...value.matchAll(/\b(?:(?:over|more than|at least)\s+)?(\d{1,2}(?:\.\d)?)\s*\+?\s*(?:years?|yrs?)\b/gi)]
    .filter((match) => /\b(?:experience|background|career|working|worked|professional)\b/i.test(
      value.slice(Math.max(0, (match.index ?? 0) - 90), Math.min(value.length, (match.index ?? 0) + match[0].length + 90))
    )).map((match) => Number(match[1]));
  const months = [...value.matchAll(/\b(\d{1,2})\s*\+?\s*(?:months?|mos?)\b/gi)]
    .filter((match) => /\b(?:experience|background|career|working|worked|professional)\b/i.test(
      value.slice(Math.max(0, (match.index ?? 0) - 90), Math.min(value.length, (match.index ?? 0) + match[0].length + 90))
    )).map((match) => Number(match[1]) / 12);
  const valid = [...years, ...months].filter((amount) => Number.isFinite(amount) && amount >= 0 && amount <= 60);
  return valid.length ? Math.max(...valid) : null;
}

const EXPERIENCE_STOP_WORDS = new Set([
  'experience', 'experienced', 'background', 'work', 'working', 'years', 'year', 'with', 'and',
  'the', 'for', 'of', 'in', 'on', 'at', 'to', 'from', 'strong', 'deep', 'proven', 'demonstrated',
  'professional', 'minimum', 'required', 'relevant', 'related', 'ability', 'skills'
]);

function experienceTerms(value: string): string[] {
  return [...new Set(tokens(value).filter((token) => token.length > 2 && !EXPERIENCE_STOP_WORDS.has(token))
    .map((token) => token === 'designer' || token === 'designers' ? 'design'
      : token === 'developer' || token === 'development' ? 'develop'
        : token === 'management' || token === 'manager' ? 'manage'
          : token === 'engineering' || token === 'engineer' ? 'engineer'
            : token))];
}

function dateMonth(value: string | null): number | null {
  if (!value) return null;
  const text = value.trim().toLowerCase();
  if (/^(?:present|current|now)$/.test(text)) {
    const now = new Date();
    return now.getFullYear() * 12 + now.getMonth();
  }
  let match = text.match(/^(\d{4})[-/](\d{1,2})$/);
  if (match) return Number(match[1]) * 12 + Number(match[2]) - 1;
  match = text.match(/^(\d{1,2})[/-](\d{4})$/);
  if (match) return Number(match[2]) * 12 + Number(match[1]) - 1;
  match = text.match(/^([a-z]{3,9})\s+(\d{4})$/i);
  if (match) {
    const monthName = match[1];
    const year = match[2];
    if (!monthName || !year) return null;
    const month = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec']
      .findIndex((name) => name === monthName.slice(0, 3).toLowerCase());
    return month >= 0 ? Number(year) * 12 + month : null;
  }
  match = text.match(/^(\d{4})$/);
  return match ? Number(match[1]) * 12 : null;
}

function roleMatchesSubject(entry: CandidateExperienceEntry, subjectTerms: string[]): boolean {
  if (!subjectTerms.length) return true;
  const roleText = [entry.title, entry.organization, entry.text].filter(Boolean).join(' ');
  const roleTerms = new Set(experienceTerms(roleText));
  const overlap = subjectTerms.filter((term) => roleTerms.has(term)).length;
  const requiredOverlap = subjectTerms.length <= 2 ? 1 : Math.max(2, Math.ceil(subjectTerms.length * 0.25));
  return overlap >= requiredOverlap;
}

function experienceMonths(candidate: CandidateEvidence, subject: string | null = null): number | null {
  const entries = candidate.experienceEntries ?? [];
  const subjectTerms = subject ? experienceTerms(subject) : [];
  const relevantEntries = entries.filter((entry) => roleMatchesSubject(entry, subjectTerms));
  if (relevantEntries.some((entry) =>
    dateMonth(entry.startDate) === null || dateMonth(entry.endDate) === null
  )) return null;
  const intervals = relevantEntries.flatMap((entry) => {
    const start = dateMonth(entry.startDate);
    const parsedEnd = dateMonth(entry.endDate);
    const end = parsedEnd !== null && /^\d{4}$/.test(entry.endDate?.trim() ?? '') ? parsedEnd + 11 : parsedEnd;
    return start !== null && end !== null && end >= start ? [{ start, end }] : [];
  });
  if (intervals.length) {
    const sortedIntervals = intervals.toSorted((left, right) => left.start - right.start || left.end - right.end);
    const firstInterval = sortedIntervals[0];
    if (!firstInterval) return null;
    let start = firstInterval.start;
    let end = firstInterval.end;
    let total = 0;
    for (const interval of sortedIntervals.slice(1)) {
      if (interval.start <= end + 1) end = Math.max(end, interval.end);
      else {
        total += end - start + 1;
        start = interval.start;
        end = interval.end;
      }
    }
    return total + end - start + 1;
  }
  if (entries.length && subjectTerms.length) {
    const hasDatedExperience = entries.some((entry) => dateMonth(entry.startDate) !== null);
    if (hasDatedExperience) return 0;
  }
  if (subjectTerms.length && candidate.experience.trim()) {
    const profileTerms = new Set(experienceTerms(candidate.experience));
    const overlap = subjectTerms.filter((term) => profileTerms.has(term)).length;
    const requiredOverlap = subjectTerms.length <= 2 ? 1 : Math.max(2, Math.ceil(subjectTerms.length * 0.25));
    if (overlap < requiredOverlap) return 0;
  }
  const reportedYears = candidateExperienceYears(candidate.experience);
  return reportedYears === null ? null : Math.round(reportedYears * 12);
}
function subjectRelevantExperience(candidate: CandidateEvidence, subject: string | null): boolean | null {
  if (!subject?.trim() || !(candidate.experienceEntries?.length)) return null;
  const subjectTerms = experienceTerms(subject);
  if (!subjectTerms.length) return null;
  const relevant = candidate.experienceEntries.filter((entry) => roleMatchesSubject(entry, subjectTerms));
  if (relevant.some((entry) =>
    dateMonth(entry.startDate) === null || dateMonth(entry.endDate) === null
  )) return null;
  if (relevant.length) return true;
  return candidate.experienceEntries.some((entry) => dateMonth(entry.startDate) !== null) ? false : null;
}

function hoursPerPeriod(period: string): number | null {
  const normalized = period.toLowerCase().replace(/s$/, '');
  if (normalized === 'hour' || normalized === 'hourly') return 1;
  if (normalized === 'day' || normalized === 'daily') return 8;
  if (normalized === 'week' || normalized === 'weekly') return 40;
  if (normalized === 'month' || normalized === 'monthly') return 2080 / 12;
  if (normalized === 'year' || normalized === 'annual' || normalized === 'annually') return 2080;
  return null;
}

function hourlyRange(
  job: MatchingJob,
  parsed: ParsedJobContent,
  rates: Record<string, number>
): { minCents: number; maxCents: number; currency: string } | null {
  if (job.hourlyPayRange && Number.isSafeInteger(job.hourlyPayRange.minCents) &&
    Number.isSafeInteger(job.hourlyPayRange.maxCents) && job.hourlyPayRange.minCents >= 0 &&
    job.hourlyPayRange.maxCents >= job.hourlyPayRange.minCents) {
    return { ...job.hourlyPayRange, currency: 'USD' };
  }

  let min = job.payMinCents !== null && job.payMinCents !== undefined ? job.payMinCents / 100 : null;
  let max = job.payMaxCents !== null && job.payMaxCents !== undefined ? job.payMaxCents / 100 : null;
  let period = job.payPeriod ?? '';
  let currency = job.currency?.toUpperCase() ?? '';

  if ((min === null || max === null || !period || !currency) && parsed.salaries.length) {
    const salary = parsed.salaries.find((item) => item.min !== null && item.max !== null && item.period !== 'unknown');
    if (salary) {
      min = salary.min;
      max = salary.max;
      period = salary.period;
      currency = salary.currency.toUpperCase();
    }
  }

  const divisor = hoursPerPeriod(period);
  const exchangeRate = currency === 'USD' ? 1 : rates[currency];
  if (min === null || max === null || divisor === null || !currency ||
    !Number.isFinite(min) || !Number.isFinite(max) || min < 0 || max < min ||
    typeof exchangeRate !== 'number' || !Number.isFinite(exchangeRate) || exchangeRate <= 0) return null;

  return {
    minCents: Math.round(min * exchangeRate * 100 / divisor),
    maxCents: Math.round(max * exchangeRate * 100 / divisor),
    currency
  };
}

function hasNegatedSignal(value: string, pattern: RegExp): boolean {
  const expression = new RegExp(pattern.source, pattern.flags.replace('g', ''));
  const match = expression.exec(value);
  if (!match || match.index === undefined) return false;
  const context = value.slice(Math.max(0, match.index - 70), Math.min(value.length, match.index + match[0].length + 70));
  return /\b(?:not|no|never|without|isn'?t|aren'?t|doesn'?t|does not|will not|won't|cannot|can't)\b/i.test(context);
}

function isUnpaid(job: MatchingJob, parsed: ParsedJobContent): boolean {
  const relationship = (job.employmentRelationship ?? '').toLowerCase();
  const type = canonicalEmploymentType(job.employmentType);
  if (relationship === 'unpaid' || type === 'unpaid' || type === 'volunteer') return true;
  const signal = /\b(?:unpaid|volunteer)\s+(?:internship|position|role)\b/i;
  if (signal.test(job.title)) return true;
  return parsed.normalizedText.split(/[\n.!?;]+/).some((clause) => {
    if (!signal.test(clause) || hasNegatedSignal(clause, signal)) return false;
    return !parsed.items.some((item) => item.section === 'benefits' && containsPhrase(item.text, clause.trim()));
  });
}

function isTemporary(job: MatchingJob, parsed: ParsedJobContent): boolean {
  const relationship = (job.employmentRelationship ?? '').toLowerCase();
  const type = canonicalEmploymentType(job.employmentType);
  if (relationship === 'temporary' || type === 'temporary') return true;
  const titleSignal = /\b(?:temporary|seasonal|temp-to-hire)\b/i;
  if (titleSignal.test(job.title)) return true;
  const descriptionSignal = /\b(?:temporary(?:\s+seasonal)?|seasonal(?:\s+temporary)?)\s+(?:role|position|assignment|employment)\b|\btemp-to-hire\b|\b(?:this|the)\s+(?:role|position)\s+is\s+(?:temporary|seasonal)\b/i;
  return parsed.normalizedText.split(/[\n.!?;]+/).some((clause) =>
    descriptionSignal.test(clause) && !hasNegatedSignal(clause, descriptionSignal) &&
    !parsed.items.some((item) => item.section === 'benefits' && containsPhrase(item.text, clause.trim()))
  );
}

function isContract(job: MatchingJob, parsed: ParsedJobContent): boolean {
  const relationship = (job.employmentRelationship ?? '').toLowerCase();
  const type = canonicalEmploymentType(job.employmentType);
  if (relationship === 'contract' || type === 'contract') return true;
  const titleSignal = /\b(?:contract|1099)\s+(?:role|position|assignment)\b/i;
  if (titleSignal.test(job.title)) return true;
  const descriptionSignal = /\b(?:contract|1099)\s+(?:role|position|assignment)\b|\b(?:this|the)\s+(?:role|position)\s+is\s+(?:a\s+)?contract\b/i;
  return parsed.normalizedText.split(/[\n.!?;]+/).some((clause) =>
    descriptionSignal.test(clause) && !hasNegatedSignal(clause, descriptionSignal)
  );
}

function keywordMatchWeight(title: string, parsed: ParsedJobContent, term: string): number {
  if (containsPhrase(title, term)) return 1;
  if (parsed.items.some((item) => containsPhrase(item.text, term) && item.confidence >= 0.7)) return 0.85;
  return containsPhrase(parsed.normalizedText, term) ? 0.55 : 0;
}

function titleSeniority(value: string): number | null {
  const normalized = normalizePhrase(value);
  if (/\b(?:intern|internship|trainee|apprentice)\b/.test(normalized)) return 0;
  if (/\b(?:entry|junior|jr)\b/.test(normalized)) return 1;
  if (/\b(?:mid|intermediate)\b/.test(normalized)) return 2;
  if (/\b(?:senior|sr)\b/.test(normalized)) return 3;
  if (/\b(?:lead|staff|manager|director)\b/.test(normalized)) return 4;
  if (/\b(?:principal|chief|vp|vice president|executive)\b/.test(normalized)) return 5;
  return null;
}

function roleSimilarity(title: string, target: string): number {
  const normalizedTitle = normalizePhrase(title);
  const normalizedTarget = normalizePhrase(target);
  if (!normalizedTitle || !normalizedTarget) return 0;
  const leftSeniority = titleSeniority(title);
  const rightSeniority = titleSeniority(target);
  const seniorityFactor = leftSeniority !== null && rightSeniority !== null
    ? Math.max(0.55, 1 - Math.abs(leftSeniority - rightSeniority) * 0.16)
    : 1;
  if (onetTitleSimilarity(title, target) === 1) return seniorityFactor;
  if (normalizedTitle === normalizedTarget || containsPhrase(normalizedTitle, normalizedTarget)) return seniorityFactor;
  for (const group of TITLE_SYNONYMS) {
    if (group.some((role) => normalizedTitle === role || containsPhrase(normalizedTitle, role)) &&
      group.some((role) => normalizedTarget === role || containsPhrase(normalizedTarget, role))) return seniorityFactor;
  }
  const ignored = new Set(['senior', 'junior', 'entry', 'level', 'lead', 'staff', 'principal', 'associate', 'i', 'ii', 'iii', 'iv']);
  const left = new Set(tokens(title).filter((token) => !ignored.has(token)));
  const right = [...new Set(tokens(target).filter((token) => !ignored.has(token)))];
  if (!right.length) return 0;
  const overlap = right.filter((token) => left.has(token)).length / right.length;
  return overlap * 0.85 * seniorityFactor;
}

function requirementMatches(
  parsed: ParsedJobContent,
  candidate: CandidateEvidence
): RequirementMatch[] {
  const candidateSkillKeys = new Set(uniqueTerms(candidate.skills).map(canonicalSkill));
  const candidateProfileText = [
    candidate.skills.join('\n'), candidate.certifications.join('\n'), candidate.experience,
    ...(candidate.experienceEntries ?? []).map((entry) => [entry.title, entry.organization, entry.text].filter(Boolean).join('\n')),
    candidate.summary, candidate.portfolioUrl, candidate.projects, candidate.volunteerExperience, candidate.awards, candidate.education
  ].filter(Boolean).join('\n');
  const candidateCertificationText = [candidate.certifications.join('\n'), candidateProfileText].join('\n');
  const candidateEducation = candidateEducationLevel(candidate.education);
  const matches: RequirementMatch[] = [];
  const seen = new Set<string>();
  const importanceFor = (category: string, raw: string): RequirementImportance => {
    const matchingItems = parsed.items.filter((item) =>
      containsPhrase(item.text, raw) || containsPhrase(raw, item.text)
    );
    const exactCategory = matchingItems.find((item) => item.category === category);
    if (exactCategory) return exactCategory.importance;
    return matchingItems.toSorted((left, right) =>
      (left.importance === 'must' ? 0 : left.importance === 'should' ? 1 : 2) -
      (right.importance === 'must' ? 0 : right.importance === 'should' ? 1 : 2)
    )[0]?.importance ?? 'must';
  };
  const add = (match: RequirementMatch) => {
    const key = match.category + ':' + normalizePhrase(match.requirement);
    if (seen.has(key)) return;
    seen.add(key);
    matches.push(match);
  };

  for (const skill of parsed.extractedSkills) {
    const key = canonicalSkill(skill.name);
    const profileHasEvidence = candidateSkillKeys.has(key) || containsPhrase(candidateProfileText, skill.name);
    const importance = importanceFor('skills', skill.name);
    add({
      requirement: skill.name,
      category: 'skills',
      importance,
      status: profileHasEvidence ? 'matched' : candidate.skills.length ? 'not_matched' : 'unknown',
      confidence: skill.confidence,
      hardKnockout: false
    });
  }

  for (const item of parsed.items.filter((entry) => entry.category === 'certifications')) {
    add({
      requirement: item.text,
      category: 'certifications',
      importance: item.importance,
      status: containsPhrase(candidateCertificationText, item.text) ? 'matched'
        : candidate.certifications.length ? 'not_matched' : 'unknown',
      confidence: item.confidence,
      hardKnockout: false
    });
  }

  const levelValues: Record<string, number> = {
    'high-school': 1, associate: 2, bachelor: 3, master: 4,
    doctorate: 5, professional: 5, unspecified: 0
  };
  for (const education of parsed.educationRequirements) {
    const requiredLevel = levelValues[education.level] ?? 0;
    const candidateLevel = candidateEducation;
    const candidateFieldTerms = new Set(tokens(candidate.education));
    const requiredFieldTerms = tokens(education.field ?? '');
    const fieldCoverage = requiredFieldTerms.length
      ? requiredFieldTerms.filter((term) => candidateFieldTerms.has(term)).length / requiredFieldTerms.length
      : 1;
    const fieldMatched = fieldCoverage >= 0.5;
    const equivalentMonths = education.equivalency ? experienceMonths(candidate, education.field) : null;
    const meetsExperienceEquivalency = equivalentMonths !== null && equivalentMonths >= 48;
    const status: RequirementMatch['status'] = candidateLevel === null
      ? meetsExperienceEquivalency ? 'matched' : 'unknown'
      : candidateLevel >= requiredLevel
        ? fieldMatched ? 'matched' : 'unknown'
        : meetsExperienceEquivalency ? 'matched' : 'not_matched';
    const importance = importanceFor('education', education.raw);
    add({
      requirement: education.raw,
      category: 'education',
      importance,
      status,
      confidence: education.confidence,
      hardKnockout: status === 'not_matched' && importance === 'must' && education.confidence >= 0.85
    });
  }

  for (const experience of parsed.experienceRequirements) {
    const candidateMonths = experienceMonths(candidate, experience.subject);
    const requiredMonths = Math.ceil(experience.min * (experience.unit === 'years' ? 12 : 1));
    const importance = importanceFor('experience', experience.raw);
    const status: RequirementMatch['status'] = candidateMonths === null ? 'unknown'
      : candidateMonths >= requiredMonths ? 'matched' : 'not_matched';
    add({
      requirement: experience.raw + (experience.subject ? ' of ' + experience.subject : ''),
      category: 'experience',
      importance,
      status,
      confidence: experience.confidence,
      hardKnockout: status === 'not_matched' && importance === 'must' && experience.confidence >= 0.85
    });
  }

  const genericStopWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'into', 'that', 'this', 'your', 'their', 'you', 'our',
    'are', 'have', 'has', 'will', 'can', 'able', 'ability', 'required', 'requirement', 'requirements',
    'qualification', 'qualifications', 'experience', 'experienced', 'proven', 'demonstrated',
    'track', 'record', 'strong', 'deep', 'command', 'work', 'working', 'years', 'year', 'plus',
    'including', 'such', 'across', 'using', 'use', 'deliver', 'delivering', 'maintain', 'maintaining',
    'responsibly', 'success', 'successful', 'role', 'position', 'team', 'teams', 'at', 'in', 'of',
    'to', 'on', 'as', 'an', 'a', 'by', 'or', 'be', 'is', 'it', 'all', 'other', 'related'
  ]);
  const genericRequirementItems = parsed.items.filter((item) =>
    item.section === 'required' && item.text.length >= 36 &&
    !parsed.experienceRequirements.some((requirement) => containsPhrase(item.text, requirement.raw)) &&
    !parsed.educationRequirements.some((requirement) => containsPhrase(item.text, requirement.raw)) &&
    !parsed.items.some((other) => other !== item &&
      ['skills', 'certifications', 'education', 'experience'].includes(other.category) &&
      other.startOffset >= item.startOffset && other.endOffset <= item.endOffset) &&
    !['experience', 'education', 'certifications', 'clearance', 'visaSponsorship', 'languages',
      'workArrangement', 'travel', 'schedule', 'location', 'compensation', 'benefits', 'responsibilities'].includes(item.category)
  );
  for (const item of genericRequirementItems) {
    const terms = [...new Set(tokens(item.text).filter((term) => term.length > 2 && !genericStopWords.has(term)))];
    const profileTerms = new Set(tokens(candidateProfileText));
    const overlap = terms.length
      ? terms.filter((term) => profileTerms.has(term)).length / terms.length
      : 0;
    const portfolioEvidence = /\bportfolio\b/i.test(item.text) && Boolean(candidate.portfolioUrl || candidate.projects?.trim());
    const status: RequirementMatch['status'] = portfolioEvidence ? 'matched'
      : !candidateProfileText.trim() ? 'unknown'
        : overlap >= 0.4 ? 'matched'
          : overlap >= 0.2 || candidateProfileText.length < 120 ? 'unknown'
            : 'not_matched';
    add({
      requirement: item.text,
      category: 'required',
      importance: item.importance,
      status,
      confidence: item.confidence,
      hardKnockout: false
    });
  }

  const additionalCategories = new Set(['clearance', 'visaSponsorship', 'languages', 'physicalRequirements']);
  for (const item of parsed.items.filter((entry) =>
    additionalCategories.has(entry.category) || (entry.hardKnockout && ['skills','certifications','education','experience'].includes(entry.category))
  )) {
    let status: RequirementMatch['status'] = 'unknown';
    if (item.category === 'languages' && candidate.languages.trim()) {
      const languageNames = ['English', 'Spanish', 'French', 'German', 'Italian', 'Portuguese',
        'Mandarin', 'Chinese', 'Japanese', 'Korean', 'Arabic', 'Hindi', 'Russian', 'Dutch',
        'Swedish', 'Norwegian', 'Danish', 'Polish', 'Vietnamese', 'Tagalog', 'ASL'];
      const requiredLanguages = languageNames.filter((language) => containsPhrase(item.text, language));
      status = requiredLanguages.length
        ? requiredLanguages.every((language) => containsPhrase(candidate.languages, language)) ? 'matched' : 'not_matched'
        : containsPhrase(candidate.languages, item.text) ? 'matched' : 'unknown';
    }
    if (item.category === 'clearance' &&
      /\b(?:active\s+)?(?:secret|top secret|public trust|confidential)\s+clearance\b/i.test(candidateProfileText)) {
      status = 'matched';
    }
    if (item.category === 'visaSponsorship' &&
      /\b(?:authorized|eligible) to work\b|\bwork authorization\b|\b(?:us|u\.s\.) citizen\b/i.test(candidateProfileText)) {
      status = 'matched';
    }
    add({
      requirement: item.text,
      category: item.category,
      importance: item.importance,
      status,
      confidence: item.confidence,
      hardKnockout: false
    });
  }
  return matches;
} 
function requirementImportanceWeight(importance: RequirementImportance): number {
  return importance === 'must' ? 3 : importance === 'should' ? 2 : 1;
}

function uniqueNonemptyTerms(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

function qualificationCoverage(matches: RequirementMatch[]): { score: number; confidence: number } | null {
  const relevant = matches.filter((item) =>
    ['required', 'skills', 'certifications', 'education', 'experience', 'languages', 'clearance', 'visaSponsorship', 'physicalRequirements'].includes(item.category)
  );
  if (!relevant.length) return null;
  const total = relevant.reduce((sum, item) => sum + requirementImportanceWeight(item.importance) * Math.max(0.5, item.confidence), 0);
  const known = relevant.filter((item) => item.status !== 'unknown');
  const knownWeight = known.reduce((sum, item) => sum + requirementImportanceWeight(item.importance) * Math.max(0.5, item.confidence), 0);
  if (!total) return null;
  const earned = relevant.reduce((sum, item) => {
    const evidence = item.status === 'matched' ? 1 : item.status === 'unknown' ? 0.2 : 0;
    return sum + requirementImportanceWeight(item.importance) * Math.max(0.5, item.confidence) * evidence;
  }, 0);
  return { score: earned / total, confidence: knownWeight / total };
}

function categoryCoverage(matches: RequirementMatch[], categories: string[]): number | null {
  const selected = matches.filter((item) => categories.includes(item.category) && item.status !== 'unknown');
  if (!selected.length) return null;
  const weight = (item: RequirementMatch) =>
    (item.importance === 'must' ? 3 : item.importance === 'should' ? 2 : 1) * Math.max(0.5, item.confidence);
  const total = selected.reduce((sum, item) => sum + weight(item), 0);
  return total ? selected.reduce((sum, item) => sum + weight(item) * (item.status === 'matched' ? 1 : 0), 0) / total : null;
}

function normalizedFactor(breakdown: Record<string, number>, key: string, maximum: number): number | null {
  const value = breakdown[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, value / maximum * 100))
    : null;
}

function averageAvailable(values: Array<number | null>): number | null {
  const available = values.filter((value): value is number => value !== null);
  return available.length ? available.reduce((sum, value) => sum + value, 0) / available.length : null;
}

function addFactor(
  breakdown: Record<string, number>,
  key: keyof typeof MAX_POINTS,
  value: number
): void {
  breakdown[key] = Math.round(Math.max(0, Math.min(MAX_POINTS[key], value)) * 100) / 100;
}

export function scoreStructuredJobMatch(input: {
  job: MatchingJob;
  preferences: MatchingPreferences;
  candidate: CandidateEvidence;
  parsed: ParsedJobContent;
  remote: boolean;
  distanceMiles: number | null;
  originAvailable: boolean;
  pluginAdjustment?: number;
  behaviorProfile?: BehaviorProfile;
  exchangeRatesToUsd?: Record<string, number>;
  roleSkillProfile?: { occupationTitle: string; skills: Array<{ name: string; importanceScore: number }> } | null;
}): MatchScore {
  const { job, preferences, candidate, parsed, remote, distanceMiles, originAvailable } = input;
  const title = job.title;
  const description = parsed.normalizedText;
  const searchableText = [title, description].filter(Boolean).join('\n');

  const requiredKeywords = uniqueNonemptyTerms(preferences.requiredKeywords);
  const excludedKeywords = uniqueNonemptyTerms(preferences.excludedKeywords);
  const missingRequired = requiredKeywords.filter((term) => !containsPhrase(searchableText, term));
  const matchedExcluded = excludedKeywords.filter((term) => containsPhrase(searchableText, term));

  const allowedCompanies = uniqueNonemptyTerms(preferences.allowedCompanies ?? []);
  const blockedCompanies = uniqueNonemptyTerms(preferences.blockedCompanies ?? []);
  const preferredCompanies = uniqueNonemptyTerms(preferences.preferredCompanies ?? []);
  const companyAllowed = !allowedCompanies.length || allowedCompanies.some((company) => containsPhrase(job.employerName, company));
  const blockedCompany = blockedCompanies.some((company) => containsPhrase(job.employerName, company));

  const arrangement = (job.workArrangement ?? parsed.logistics.workArrangement).toLowerCase().replace(/[\s_-]/g, '');
  const arrangementPreference = preferences.preferredWorkArrangement ?? 'any';
  const arrangementMismatch = arrangementPreference !== 'any' && arrangement !== '' && arrangement !== arrangementPreference;
  const hardArrangementMismatch = Boolean(preferences.workArrangementHard && arrangementMismatch);
  const maxCommuteMinutes = Math.max(5, Math.min(180, preferences.maxCommuteMinutes ?? 45));
  const estimatedCommuteMinutes = !remote && distanceMiles !== null && originAvailable
    ? 5 + distanceMiles * 1.3 * 2
    : null;
  const commuteTooLong = estimatedCommuteMinutes !== null && estimatedCommuteMinutes > maxCommuteMinutes;

  const inferredIndustries = new Set(Object.entries(INDUSTRY_TERMS)
    .filter(([, keywords]) => keywords.some((keyword) => containsPhrase(title, keyword) || containsPhrase(description, keyword)))
    .map(([industry]) => industry));
  const preferredIndustries = uniqueNonemptyTerms(preferences.preferredIndustries ?? []);
  const hardIndustryMismatch = preferredIndustries.length > 0 &&
    preferences.preferredIndustriesHard === true &&
    !preferredIndustries.some((industry) => inferredIndustries.has(industry));

  const shiftText = [title, description, ...parsed.items.filter((item) => item.category === 'schedule').map((item) => item.text)].join('\n');
  const detectedShifts = new Set<string>();
  if (/\b(?:day|daytime|morning|first shift|1st shift)\b/i.test(shiftText)) detectedShifts.add('day');
  if (/\b(?:evening|afternoon|second shift|2nd shift|swing shift)\b/i.test(shiftText)) detectedShifts.add('evening');
  if (/\b(?:overnight|night shift|third shift|3rd shift|graveyard)\b/i.test(shiftText)) detectedShifts.add('overnight');
  if (/\b(?:weekend|saturday|sunday)\b/i.test(shiftText)) detectedShifts.add('weekend');
  if (/\b(?:flexible schedule|flexible hours|rotating shift|multiple shifts)\b/i.test(shiftText)) detectedShifts.add('flexible');
  const preferredShifts = uniqueNonemptyTerms(preferences.preferredShifts ?? []);
  const hardShiftMismatch = preferredShifts.length > 0 &&
    preferences.preferredShiftsHard === true &&
    detectedShifts.size > 0 &&
    !preferredShifts.some((shift) => detectedShifts.has(shift));

  const unpaid = isUnpaid(job, parsed);
  const temporary = isTemporary(job, parsed);
  const contract = isContract(job, parsed);
  const remoteExcluded = remote && !preferences.includeRemote;
  const selectedTypes = new Set(preferences.employmentTypes.map(canonicalEmploymentType).filter((value): value is string => Boolean(value)));
  const jobType = canonicalEmploymentType(job.employmentType);
  const typeNotSelected = Boolean(jobType && selectedTypes.size && !selectedTypes.has(jobType) &&
    !(preferences.includeContract && ['contract', 'temporary'].includes(jobType)));
  const range = hourlyRange(job, parsed, input.exchangeRatesToUsd ?? { USD: 1 });
  const payBelowMinimum = preferences.minimumPayCents !== null && range !== null &&
    range.maxCents < preferences.minimumPayCents;
  const ageDays = job.postedAt ? (Date.now() - Date.parse(job.postedAt)) / 86400000 : null;
  const validAge = ageDays !== null && Number.isFinite(ageDays) && ageDays >= 0;
  const tooOld = preferences.maxPostingAgeDays !== null && validAge && ageDays !== null &&
    ageDays > preferences.maxPostingAgeDays;
  const statusClosed = job.status === 'closed';
  const outsideRadius = !remote && distanceMiles !== null && distanceMiles > preferences.radiusMiles + 3;

  const excluded = unpaid || remoteExcluded ||
    ((temporary || contract) && !preferences.includeContract) ||
    typeNotSelected ||
    (payBelowMinimum && preferences.minimumPayHard !== false) ||
    outsideRadius ||
    (commuteTooLong && preferences.maxCommuteHard === true) ||
    hardArrangementMismatch ||
    hardIndustryMismatch ||
    hardShiftMismatch ||
    missingRequired.length > 0 ||
    matchedExcluded.length > 0 ||
    (tooOld && preferences.maxPostingAgeHard !== false) ||
    statusClosed || blockedCompany || !companyAllowed;

  const exclusionReason = statusClosed ? 'Listing is closed'
    : unpaid ? 'Unpaid work'
    : remoteExcluded ? 'Remote work is excluded by preferences'
    : temporary && !preferences.includeContract ? 'Temporary or seasonal work'
    : contract && !preferences.includeContract ? 'Contract work'
    : typeNotSelected ? 'Employment type is excluded by preferences'
    : payBelowMinimum && preferences.minimumPayHard !== false ? 'Hourly pay is below your minimum'
    : missingRequired.length ? 'Missing required keywords: ' + missingRequired.join(', ')
    : matchedExcluded.length ? 'Contains excluded keywords: ' + matchedExcluded.join(', ')
    : hardArrangementMismatch ? 'Work arrangement does not match your required preference'
    : commuteTooLong && preferences.maxCommuteHard === true ? 'Estimated commute exceeds your hard limit'
    : hardIndustryMismatch ? 'Industry does not match your hard filter'
    : hardShiftMismatch ? 'Schedule does not match your hard filter'
    : blockedCompany ? 'Employer is on your block list'
    : !companyAllowed ? 'Employer is outside your allow list'
    : tooOld && preferences.maxPostingAgeHard !== false ? 'Posting is older than your selected limit'
    : outsideRadius ? 'Outside your search radius'
    : null;

  const breakdown: Record<string, number> = {};
  const reasons: string[] = [];
  const parsedRequirements = requirementMatches(parsed, candidate);
  const candidateProfileText = [
    candidate.skills.join('\n'), candidate.certifications.join('\n'), candidate.experience,
    ...(candidate.experienceEntries ?? []).map((entry) => [entry.title, entry.organization, entry.text].filter(Boolean).join('\n')),
    candidate.summary, candidate.projects, candidate.volunteerExperience, candidate.awards, candidate.education, candidate.languages
  ].filter(Boolean).join('\n');

  if (missingRequired.length) reasons.push('Missing required keywords: ' + missingRequired.join(', '));
  if (matchedExcluded.length) reasons.push('Excluded keywords found: ' + matchedExcluded.join(', '));
  if (payBelowMinimum) reasons.push(preferences.minimumPayHard === false
    ? 'Pay is below your preferred minimum (soft ranking penalty)'
    : 'Pay is below your configured minimum');
  if (tooOld) reasons.push(preferences.maxPostingAgeHard === false
    ? 'Posting is older than your preferred age (soft ranking penalty)'
    : 'Posting is older than your selected limit');
  if (statusClosed) reasons.push('Listing is closed');
  if (blockedCompany) reasons.push('Blocked employer: ' + job.employerName);
  if (!companyAllowed) reasons.push('Employer is not on your allow list: ' + job.employerName);
  if (hardArrangementMismatch) reasons.push('Work arrangement differs from your hard preference');
  if (commuteTooLong) reasons.push(preferences.maxCommuteHard
    ? 'Estimated commute exceeds your hard limit'
    : 'Estimated commute exceeds your preferred limit (soft ranking penalty)');
  if (hardIndustryMismatch) reasons.push('No preferred industry detected for this job');
  if (hardShiftMismatch) reasons.push('Detected schedule misses your required shift filter');

  if (job.employmentRelationship && !preferences.includeContract) {
    const relationship = job.employmentRelationship.toLowerCase();
    addFactor(breakdown, 'stability', relationship === 'permanent' ? 10
      : relationship === 'temporary' || relationship === 'contract' ? 3 : 6);
    if (relationship === 'permanent') reasons.push('Regular or permanent employment is identified');
  }

  if (remote && preferences.includeRemote) {
    const locationScore = arrangementPreference === 'remote' ? 10
      : arrangementPreference === 'hybrid' ? 7.5
        : arrangementPreference === 'onsite' ? 2 : 9;
    addFactor(breakdown, 'location', locationScore);
    reasons.push(arrangementPreference === 'remote' ? 'Remote work matches your preferred arrangement'
      : arrangementPreference === 'onsite' ? 'Remote work is allowed but differs from your preferred on-site arrangement'
      : 'Remote work is allowed by your preferences');
  } else if (arrangement === 'hybrid' && originAvailable && distanceMiles === null) {
    const locationScore = arrangementPreference === 'hybrid' ? 9.5
      : arrangementPreference === 'remote' ? 7
        : arrangementPreference === 'onsite' ? 6 : 8;
    addFactor(breakdown, 'location', locationScore);
    reasons.push('Hybrid work is available; office distance could not be verified');
  } else if (originAvailable && distanceMiles !== null) {
    const distanceScore = distanceMiles > preferences.radiusMiles
      ? Math.max(0, 3 * (1 - (distanceMiles - preferences.radiusMiles) / 3))
      : 10 * Math.exp(-0.7 * (estimatedCommuteMinutes ?? 0) / maxCommuteMinutes);
    const locationScore = arrangement === 'hybrid'
      ? distanceScore * (arrangementPreference === 'hybrid' ? 1 : arrangementPreference === 'remote' ? 0.75 : 0.85)
      : distanceScore * (arrangementPreference === 'remote' ? 0.6 : arrangementPreference === 'hybrid' ? 0.85 : 1);
    addFactor(breakdown, 'location', locationScore);
    reasons.push('Estimated one-way drive: about ' + Math.round(estimatedCommuteMinutes ?? 0) +
      ' minutes (approximate, based on ZIP/city distance)');
    if (distanceMiles <= preferences.radiusMiles) reasons.push('About ' + Math.round(distanceMiles) + ' straight-line miles from your search location');
    else if (distanceMiles <= preferences.radiusMiles + 3) reasons.push('Slightly beyond your radius; shown as a nearby alternative');
    if (arrangementMismatch) reasons.push('Work arrangement differs from your preference');
  } else if (originAvailable && !remote) {
    addFactor(breakdown, 'location', 2);
    reasons.push('Location could not be verified; match confidence is lower');
  }

  if (jobType) {
    const matchesType = selectedTypes.size === 0 || selectedTypes.has(jobType) ||
      (preferences.includeContract && ['contract', 'temporary'].includes(jobType));
    addFactor(breakdown, 'employmentType', matchesType ? 8 : 0);
    if (matchesType) reasons.push('Employment type matches your preferences');
  }

  if (preferences.minimumPayCents !== null && range) {
    const payScore = range.minCents >= preferences.minimumPayCents
      ? 10
      : Math.max(0, Math.min(9, 7 + 2 * (range.maxCents - preferences.minimumPayCents) /
        Math.max(1, preferences.minimumPayCents - range.minCents)));
    addFactor(breakdown, 'pay', payBelowMinimum ? preferences.minimumPayHard === false ? Math.max(0, payScore * 0.35) : 0 : payScore);
    if (range.minCents >= preferences.minimumPayCents) reasons.push('Confirmed hourly pay meets your minimum');
    else if (!payBelowMinimum) reasons.push('The pay range overlaps your minimum');
  }

  if (ageDays !== null && Number.isFinite(ageDays) && ageDays >= 0) {
    let freshness = 6 * Math.exp(-ageDays / 21);
    if (job.status === 'stale') freshness *= 0.65;
    if (tooOld && preferences.maxPostingAgeHard === false) freshness *= 0.5;
    addFactor(breakdown, 'freshness', freshness);
    if (ageDays <= 7) reasons.push('Recently posted');
    if (job.status === 'stale') reasons.push('Listing is stale and may no longer be active');
  } else if (job.status === 'stale') {
    addFactor(breakdown, 'freshness', 1);
    reasons.push('Listing is stale and may no longer be active');
  }

  const roleSkillProfile = !description.trim() ? input.roleSkillProfile : null;
  if (roleSkillProfile?.skills.length && candidateProfileText.trim()) {
    const matchedOccupationSkills = roleSkillProfile.skills.filter((roleSkill) =>
      matchesRequirementPhrase(candidateProfileText, roleSkill.name)
    );
    const totalImportance = roleSkillProfile.skills.reduce((sum, skill) => sum + Math.max(0, skill.importanceScore), 0);
    const matchedImportance = matchedOccupationSkills.reduce((sum, skill) => sum + Math.max(0, skill.importanceScore), 0);
    const alignment = totalImportance > 0 ? matchedImportance / totalImportance : 0;
    addFactor(breakdown, 'occupationalSkills', alignment * 8);
    reasons.push(
      'Estimated occupational skill alignment for ' + roleSkillProfile.occupationTitle + ': ' +
      matchedOccupationSkills.length + ' of ' + roleSkillProfile.skills.length +
      ' occupational skills align. This is an O*NET-based estimate, not an employer-confirmed requirement.'
    );
  }
  const targets = uniqueNonemptyTerms(preferences.targetTitles.length
    ? preferences.targetTitles
    : preferences.searchQuery ? [preferences.searchQuery] : []);
  if (targets.length) {
    const best = Math.max(...targets.map((target) => roleSimilarity(title, target)));
    addFactor(breakdown, 'targetRole', best * 14);
    if (best >= 0.7) reasons.push('Job title aligns with a target role');
    else if (best > 0) reasons.push('Job title partially overlaps a target role');
  }

  const coverage = qualificationCoverage(parsedRequirements);
  if (coverage !== null) {
    const skillCoverage = categoryCoverage(parsedRequirements, ['skills']);
    if (skillCoverage !== null) addFactor(breakdown, 'resumeSkills', skillCoverage * 14);
    breakdown.qualification = Math.round(coverage.score * 100);
    breakdown.qualificationConfidence = Math.round(coverage.confidence * 100);
    const matched = parsedRequirements.filter((item) =>
      ['skills', 'certifications', 'education', 'experience'].includes(item.category) && item.status === 'matched');
    const matchedSkills = matched.filter((item) => item.category === 'skills');
    const otherMatched = matched.filter((item) => item.category !== 'skills');
    const missing = parsedRequirements.filter((item) =>
      ['skills', 'certifications', 'education', 'experience'].includes(item.category) &&
      item.status === 'not_matched' && item.importance === 'must');
    const unknown = parsedRequirements.filter((item) =>
      ['skills', 'certifications', 'education', 'experience'].includes(item.category) && item.status === 'unknown');
    if (matchedSkills.length) reasons.push('Resume skills match: ' + matchedSkills.map((item) => item.requirement).slice(0, 5).join(', '));
    if (otherMatched.length) reasons.push('Confirmed qualifications match: ' + otherMatched.map((item) => item.requirement).slice(0, 5).join(', '));
    if (missing.length) reasons.push('Required qualifications not found in your confirmed profile: ' + missing.map((item) => item.requirement).slice(0, 5).join(', '));
    if (unknown.length) reasons.push('Qualification evidence is incomplete for: ' + unknown.map((item) => item.requirement).slice(0, 4).join(', '));
  } else {
    if (!description.trim()) {
      reasons.push('No job description is available; employer-specific qualifications cannot be verified from this listing.');
    }
    reasons.push('Add confirmed work history, skills, education, and certifications to evaluate qualifications');
  }

  const preferred = uniqueNonemptyTerms(preferences.preferredKeywords);
  if (preferred.length) {
    const quality = preferred.map((term) => keywordMatchWeight(title, parsed, term));
    addFactor(breakdown, 'preferredKeywords', quality.reduce((sum, value) => sum + value, 0) / quality.length * 6);
    const matched = preferred.filter((term, index) => (quality[index] ?? 0) > 0);
    if (matched.length) reasons.push('Preferred keywords found: ' + matched.join(', '));
  }

  const softRequired = uniqueNonemptyTerms(preferences.softRequiredKeywords ?? []);
  const softExcluded = uniqueNonemptyTerms(preferences.softExcludedKeywords ?? []);
  if (softRequired.length || softExcluded.length) {
    const requiredCoverage = softRequired.length
      ? softRequired.filter((term) => keywordMatchWeight(title, parsed, term) > 0).length / softRequired.length
      : 1;
    const excludedPenalty = softExcluded.length
      ? softExcluded.filter((term) => keywordMatchWeight(title, parsed, term) > 0).length / softExcluded.length
      : 0;
    const softScore = 10 * Math.max(0, Math.min(1, requiredCoverage * (1 - excludedPenalty)));
    addFactor(breakdown, 'softPreferences', softScore);
    const missingSoft = softRequired.filter((term) => keywordMatchWeight(title, parsed, term) === 0);
    const foundSoftExcluded = softExcluded.filter((term) => keywordMatchWeight(title, parsed, term) > 0);
    if (missingSoft.length) reasons.push('Soft requirements not found: ' + missingSoft.join(', '));
    if (foundSoftExcluded.length) reasons.push('Soft exclusions found: ' + foundSoftExcluded.join(', '));
  }

  if (preferredCompanies.length) {
    const matchedCompany = preferredCompanies.find((company) => containsPhrase(job.employerName, company));
    addFactor(breakdown, 'company', matchedCompany ? 5 : 0);
    if (matchedCompany) reasons.push('Preferred employer: ' + matchedCompany);
  }

  if (preferredIndustries.length) {
    const matchedIndustry = preferredIndustries.find((industry) => inferredIndustries.includes(industry));
    addFactor(breakdown, 'industry', matchedIndustry ? 5 : 0);
    if (matchedIndustry) reasons.push('Preferred industry match: ' + matchedIndustry.replaceAll('_', ' '));
  }

  if (preferredShifts.length && detectedShifts.size) {
    const matchedShift = preferredShifts.some((shift) => detectedShifts.has(shift));
    addFactor(breakdown, 'schedule', matchedShift ? 5 : 0);
    reasons.push(matchedShift ? 'Schedule matches your shift preferences'
      : 'Detected schedule differs from your shift preferences');
  }

  const behavior = input.behaviorProfile;
  if (behavior && (behavior.positiveExamples > 0 || behavior.negativeExamples > 0)) {
    const jobTerms = new Set(tokens(title).filter((token) => token.length > 2));
    for (const skill of parsed.extractedSkills) {
      for (const token of tokens(skill.name)) if (token.length > 2) jobTerms.add(token);
    }
    const positive = [...jobTerms].reduce((sum, term) => sum + (behavior.positive[term] ?? 0), 0);
    const negative = [...jobTerms].reduce((sum, term) => sum + (behavior.negative[term] ?? 0), 0);
    if (positive + negative > 0) {
      const affinity = Math.max(-1, Math.min(1, (positive - negative) / (positive + negative)));
      addFactor(breakdown, 'behavior', 3 + affinity * 3);
      if (positive > negative) reasons.push('Similar to roles you have saved or applied to');
      else if (negative > positive) reasons.push('Similar to roles you have hidden');
    }
  }

  const pluginAdjustment = Math.max(-5, Math.min(5, Math.round(input.pluginAdjustment ?? 0)));
  breakdown.userPlugins = pluginAdjustment + 5;
  if (pluginAdjustment !== 0) reasons.push('Plugin adjustment: ' + (pluginAdjustment > 0 ? '+' : '') + pluginAdjustment + ' points');

  const signals = sanitizeMatchScoringSignals(preferences.matchScoringSignals);
  const categoryScore = (category: string): number | null => {
    const score = categoryCoverage(parsedRequirements, [category]);
    return score === null ? null : score * 100;
  };
  const signalScores = new Map<string, number | null>([
    ['qualification', coverage === null ? null : coverage.score * 100],
    ['experience', categoryScore('experience')],
    ['education', categoryScore('education')],
    ['skills', categoryScore('skills')],
    ['certifications', categoryScore('certifications')],
    ['role', averageAvailable([
      normalizedFactor(breakdown, 'targetRole', 14),
      normalizedFactor(breakdown, 'occupationalSkills', 8)
    ])],
    ['location', normalizedFactor(breakdown, 'location', 10)],
    ['compensation', normalizedFactor(breakdown, 'pay', 10)],
    ['employment', averageAvailable([
      normalizedFactor(breakdown, 'employmentType', 8),
      normalizedFactor(breakdown, 'stability', 10)
    ])],
    ['freshness', normalizedFactor(breakdown, 'freshness', 6)],
    ['keywords', averageAvailable([
      normalizedFactor(breakdown, 'preferredKeywords', 6),
      normalizedFactor(breakdown, 'softPreferences', 10)
    ])],
    ['employer', normalizedFactor(breakdown, 'company', 5)],
    ['industry', normalizedFactor(breakdown, 'industry', 5)],
    ['schedule', normalizedFactor(breakdown, 'schedule', 5)],
    ['behavior', normalizedFactor(breakdown, 'behavior', 6)],
    ['plugins', 50 + pluginAdjustment * 10]
  ]);

  let totalWeight = 0;
  let scoredWeight = 0;
  let evidenceWeight = 0;
  let weightedScore = 0;
  for (const signal of signals) {
    if (!signal.enabled || signal.weight <= 0) continue;
    totalWeight += signal.weight;
    let signalScore = signal.type === 'custom'
      ? averageAvailable((signal.terms ?? []).flatMap((term) => {
        const jobHasTerm = keywordMatchWeight(title, parsed, term) > 0;
        if (!jobHasTerm || !candidateProfileText.trim()) return [];
        return [containsPhrase(candidateProfileText, term) ? 100 : 0];
      }))
      : signalScores.get(signal.id) ?? null;
    if (signalScore === null) continue;
    signalScore = Math.max(0, Math.min(100, signalScore));
    const evidenceConfidence = signal.id === 'qualification' ? coverage?.confidence ?? 0
      : signal.id === 'role' && roleSkillProfile?.skills.length && candidateProfileText.trim() ? 0.65 : 1;
    scoredWeight += signal.weight;
    evidenceWeight += signal.weight * evidenceConfidence;
    weightedScore += signalScore * signal.weight;
    if (signal.type === 'custom') {
      breakdown['custom:' + signal.label] = Math.round(signalScore * 100) / 100;
      reasons.push('Custom signal "' + signal.label + '": ' + Math.round(signalScore) + '%');
    } else {
      breakdown['signal:' + signal.id] = Math.round(signalScore * 100) / 100;
    }
  }

  const baseScore = scoredWeight > 0 ? weightedScore / scoredWeight : 0;
  const failedHardQualifications = parsedRequirements.filter((item) =>
    item.hardKnockout && item.importance === 'must' && item.status === 'not_matched' && item.confidence >= 0.8
  );
  const qualificationSignalEnabled = signals.some((signal) =>
    signal.id === 'qualification' && signal.enabled && signal.weight > 0
  );
  const cappedScore = qualificationSignalEnabled && failedHardQualifications.length
    ? Math.min(baseScore, 49)
    : baseScore;
  if (qualificationSignalEnabled && failedHardQualifications.length) {
    reasons.push('Score limited because confirmed evidence does not meet required qualifications: ' +
      failedHardQualifications.map((item) => item.requirement).slice(0, 3).join(', '));
  }
  breakdown.confidence = totalWeight > 0 ? Math.round(evidenceWeight / totalWeight * 100) : 0;
  breakdown.weightedSignals = scoredWeight;
  const score = Math.max(0, Math.min(100, Math.round(cappedScore)));

  return {
    score,
    breakdown,
    reasons,
    excluded,
    exclusionReason,
    requirementMatches: parsedRequirements
  };
}
