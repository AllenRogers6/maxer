import { randomUUID } from 'node:crypto';
import {
  calculateInterestProfile,
  calculateWorkValueFit,
  calculatePrioritizedWorkValueFit,
  normalizeCareerAssessmentAnswers,
  CAREER_RANKING_FACTORS,
  normalizeCareerRankingWeights,
  CAREER_WORK_VALUES,
  type CareerRankingFactor,
  educationLevelValue,
  educationRequirementLevel,
  maximumEducationForTraining,
  pearsonInterestMatch,
  pearsonInterestCorrelation,
  careerInterestFitForCorrelation,
  type CareerInterestFit,
  type CareerAssessmentAnswers,
  type CareerInterestProfile
} from '#lib/career-assessment.js';
import { getDatabase } from './db/index.js';

interface MarketOccupation {
  title: string;
  soc: string;
  growthPercent: number | null;
  annualOpenings: number;
  medianAnnualWage: number | null;
  annualMeanWage?: number | null;
  typicalEducation?: string | null;
  relatedWorkExperience?: string | null;
  typicalOnTheJobTraining?: string | null;
}
interface MarketSnapshot {
  kind?: string;
  occupations?: MarketOccupation[];
  projectionsPublishedAt?: string;
  projectionsSourceUrl?: string;
  employmentReferencePeriod?: string;
  fetchedAt?: string;
  nextRefreshAt?: string;
  stale?: boolean;
  lastError?: string | null;
}
interface OccupationProfile {
  code: string;
  soc: string;
  title: string;
  description: string;
  interests: CareerInterestProfile;
  jobZone: number | null;
  workValues: Partial<Record<(typeof CAREER_WORK_VALUES)[number]['code'], number>>;
}
export interface CareerMatch {
  soc: string;
  onetCode: string;
  title: string;
  matchScore: number;
  interestScore: number;
  interestCorrelation?: number | null;
  interestFit?: CareerInterestFit | null;
  jobZone?: number | null;
  educationFit: number;
  medianAnnualWage: number | null;
  annualMeanWage: number | null;
  workValueFit: number | null;
  growthPercent: number | null;
  annualOpenings: number | null;
  typicalEducation: string | null;
  relatedWorkExperience: string | null;
  typicalOnTheJobTraining: string | null;
  highlights: string[];
  rankingFactors?: Record<CareerRankingFactor, number | null>;
}
export interface SavedCareerAssessment {
  id: string;
  createdAt: string;
  updatedAt: string;
  answers: CareerAssessmentAnswers;
  interests: CareerInterestProfile;
  matches: CareerMatch[];
}
export interface CareerDataStatus {
  ready: boolean;
  occupations: number;
  interestProfiles: number;
  tasks: number;
  workValueRows: number;
  jobZoneRows: number;
  workValueDataAvailable: boolean;
  marketDataAvailable: boolean;
  marketDataStale: boolean;
}

const interestCodes = ['R', 'I', 'A', 'S', 'E', 'C'] as const;

function readMarketSnapshot(): MarketSnapshot | null {
  const row = getDatabase().sqlite.prepare('SELECT snapshot_json,fetched_at,next_refresh_at,last_error FROM labor_market_cache WHERE id=1').get() as { snapshot_json: string | null; fetched_at: string | null; next_refresh_at: string | null; last_error: string | null } | undefined;
  if (!row?.snapshot_json) return null;
  try {
    const parsed = JSON.parse(row.snapshot_json) as MarketSnapshot;
    if (parsed.kind === 'world-bank' || !Array.isArray(parsed.occupations)) return null;
    const nextRefreshAt = row.next_refresh_at ?? parsed.nextRefreshAt;
    const fetchedAt = row.fetched_at ?? parsed.fetchedAt;
    const refreshAt = nextRefreshAt ? Date.parse(nextRefreshAt) : Number.NaN;
    return {
      ...parsed,
      ...(fetchedAt === undefined ? {} : { fetchedAt }),
      ...(nextRefreshAt === undefined ? {} : { nextRefreshAt }),
      stale: Boolean(row.last_error) || !Number.isFinite(refreshAt) || Date.now() > refreshAt,
      lastError: row.last_error
    };
  } catch {
    return null;
  }
}

function marketBySoc(snapshot: MarketSnapshot | null): Map<string, MarketOccupation> {
  return new Map((snapshot?.occupations ?? []).map((item) => [item.soc, item]));
}

function readOccupationProfiles(): OccupationProfile[] {
  const rows = getDatabase().sqlite.prepare(`
    SELECT o.code,o.title,o.description,i.interest_code AS interestCode,i.interest_score AS interestScore,j.job_zone AS jobZone
    FROM onet_occupations o
    INNER JOIN onet_career_interests i ON i.occupation_code=o.code
    LEFT JOIN onet_occupation_job_zones j ON j.occupation_code=o.code
    WHERE o.code GLOB '[0-9][0-9]-[0-9][0-9][0-9][0-9].[0-9][0-9]'
    ORDER BY o.code
  `).all() as Array<{ code: string; title: string; description: string; interestCode: string; interestScore: number; jobZone: number | null }>;
  const grouped = new Map<string, OccupationProfile>();
  const workValueRows = getDatabase().sqlite.prepare(
    'SELECT occupation_code AS occupationCode,value_code AS valueCode,value_score AS valueScore FROM onet_work_values'
  ).all() as Array<{ occupationCode: string; valueCode: string; valueScore: number }>;
  const workValuesByCode = new Map<string, OccupationProfile['workValues']>();
  for (const row of workValueRows) {
    const values = workValuesByCode.get(row.occupationCode) ?? {};
    values[row.valueCode as keyof typeof values] = Number(row.valueScore);
    workValuesByCode.set(row.occupationCode, values);
  }
  for (const row of rows) {
    const soc = row.code.slice(0, 7);
    if (!/^\d{2}-\d{4}$/.test(soc) || !/^\d{2}-\d{4}\.\d{2}$/.test(row.code) || !interestCodes.includes(row.interestCode as typeof interestCodes[number])) continue;
    let occupation = grouped.get(row.code);
    if (!occupation) {
      occupation = { code: row.code, soc, title: row.title, description: row.description, interests: {} as CareerInterestProfile, jobZone: row.jobZone === null ? null : Number(row.jobZone), workValues: workValuesByCode.get(row.code) ?? {} };
      grouped.set(row.code, occupation);
    }
    occupation.interests[row.interestCode as typeof interestCodes[number]] = Number(row.interestScore);
  }
  return [...grouped.values()].filter((item) => interestCodes.every((code) => Number.isFinite(item.interests[code])));
}

function educationFit(answers: CareerAssessmentAnswers, requirement: string | null | undefined): number {
  const required = educationRequirementLevel(requirement);
  if (required === null) return 55;
  const current = educationLevelValue(answers.educationLevel);
  if (current >= required) return 100;
  const allowed = Math.max(current, maximumEducationForTraining(answers.trainingCommitment));
  if (allowed >= required) return Math.max(65, 90 - (required - current) * 7);
  return Math.max(15, 55 - (required - allowed) * 12);
}

function priorityScore(answers: CareerAssessmentAnswers, occupation: MarketOccupation | undefined, maximumOpenings: number): number {
  const { priority, minimumAnnualPay } = answers;
  if (!occupation) return 50;
  if (priority === 'pay') {
    if (occupation.medianAnnualWage === null || minimumAnnualPay <= 0) return 50;
    return Math.max(0, Math.min(100, Math.round((occupation.medianAnnualWage / minimumAnnualPay) * 75)));
  }
  if (priority === 'growth') {
    if (occupation.growthPercent === null) return 50;
    return Math.max(0, Math.min(100, Math.round(50 + occupation.growthPercent * 1.5)));
  }
  if (priority === 'openings') {
    if (occupation.annualOpenings <= 0 || maximumOpenings <= 0) return 0;
    return Math.round(10 + 90 * Math.log1p(occupation.annualOpenings) / Math.log1p(maximumOpenings));
  }
  if (priority === 'shorter-training') {
    const required = educationRequirementLevel(occupation.typicalEducation);
    const additionalLevels = required === null ? null : Math.max(0, required - educationLevelValue(answers.educationLevel));
    return additionalLevels === null ? 50 : Math.max(0, 100 - additionalLevels * 22);
  }
  return 50;
}

function percentileScore(values: number[], current: number | null | undefined): number | null {
  if (current === null || current === undefined || !Number.isFinite(current) || !values.length) return null;
  if (values.length === 1) return 50;
  let lower = 0, equal = 0;
  for (const value of values) {
    if (value < current) lower += 1;
    else if (value === current) equal += 1;
  }
  return Math.round(((lower + Math.max(0, equal - 1) / 2) / (values.length - 1)) * 100);
}

function jobZonePreparationFit(
  jobZone: number | null,
  commitment: CareerAssessmentAnswers['trainingCommitment']
): number | null {
  if (jobZone === null || commitment === 'open') return null;
  const scores: Record<Exclude<CareerAssessmentAnswers['trainingCommitment'], 'open'>, Record<number, number>> = {
    none: { 2: 100, 3: 35, 4: 10, 5: 0 },
    'under-year': { 2: 100, 3: 70, 4: 20, 5: 0 },
    'one-two-years': { 2: 100, 3: 100, 4: 60, 5: 15 },
    'four-years': { 2: 100, 3: 100, 4: 100, 5: 60 },
    graduate: { 2: 100, 3: 100, 4: 100, 5: 100 }
  };
  return scores[commitment][jobZone] ?? null;
}

function trainingPathScore(
  answers: CareerAssessmentAnswers,
  profile: OccupationProfile,
  market: MarketOccupation | undefined
): number | null {
  const requiredEducation = educationRequirementLevel(market?.typicalEducation);
  const education = requiredEducation === null
    ? null
    : Math.max(0, Math.min(100, 100 - Math.max(0, requiredEducation - educationLevelValue(answers.educationLevel)) * 16));
  const preparation = jobZonePreparationFit(profile.jobZone, answers.trainingCommitment);
  const available = [
    ...(education === null ? [] : [{ score: education, weight: 0.55 }]),
    ...(preparation === null ? [] : [{ score: preparation, weight: 0.45 }])
  ];
  const totalWeight = available.reduce((sum, item) => sum + item.weight, 0);
  return totalWeight ? Math.round(available.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight) : null;
}

function rankPercentile(values: number[], value: number | null | undefined): number | null {
  return percentileScore(values, value);
}

function recommendationScore(
  factors: Record<CareerRankingFactor, number | null>,
  weights: ReturnType<typeof normalizeCareerRankingWeights>,
  fallback: number
): number {
  const included = CAREER_RANKING_FACTORS.flatMap(({ code }) =>
    weights[code] > 0 && factors[code] !== null
      ? [{ score: factors[code]!, weight: weights[code] }]
      : []
  );
  const totalWeight = included.reduce((sum, item) => sum + item.weight, 0);
  return totalWeight
    ? Math.round(included.reduce((sum, item) => sum + item.score * item.weight, 0) / totalWeight)
    : fallback;
}
function highlightsFor(
  profile: OccupationProfile,
  person: CareerInterestProfile,
  market: MarketOccupation | undefined,
  education: number,
  workValueFit: number | null
): string[] {
  const strongest = [...interestCodes].sort((a, b) => person[b] - person[a]).slice(0, 2);
  const strongestLabels: Record<string, string> = { R: 'hands-on', I: 'investigative', A: 'creative', S: 'people-focused', E: 'leadership', C: 'organized' };
  const highlights = ['Your strongest interests include ' + strongest.map((code) => strongestLabels[code]).join(' and ') + ' work.'];
  const occupationStrengths = [...interestCodes].sort((a, b) => profile.interests[b] - profile.interests[a]).slice(0, 2);
  if (strongest.some((code) => occupationStrengths.includes(code))) highlights.push('The occupation profile emphasizes activities that overlap with your top interests.');
  if (market?.medianAnnualWage) highlights.push('National median pay is $' + Math.round(market.medianAnnualWage).toLocaleString('en-US') + ' a year.');
  if (market?.growthPercent !== null && market?.growthPercent !== undefined) highlights.push('Employment is projected to change by ' + market.growthPercent.toFixed(1) + '% from 2025 to 2035.');
  if (education >= 85) highlights.push('The typical education entry point is compatible with your current education or stated training plans.');
  if (workValueFit !== null) highlights.push('Your stated preferences show ' + workValueFit + '/100 similarity to archived O*NET work-value data.');
  return highlights.slice(0, 5);
}

function rankCareerMatches(answers: CareerAssessmentAnswers): CareerMatch[] {
  const instrumentVersion = answers.instrumentVersion ?? 1;
  const isOfficialShortForm = instrumentVersion === 2;
  const person = calculateInterestProfile(answers.ratings, instrumentVersion);
  const profiles = readOccupationProfiles();
  if (profiles.length < 300) throw new Error('Career interest data is still being prepared. Start the Maxer worker and try again after the O*NET career data sync finishes.');
  const snapshot = readMarketSnapshot();
  const market = marketBySoc(snapshot);
  const maximumOpenings = Math.max(1, ...[...market.values()].map((item) => item.annualOpenings));
  const marketValues = [...market.values()];
  const wageValues = marketValues.flatMap((item) => item.medianAnnualWage !== null && Number.isFinite(item.medianAnnualWage) ? [item.medianAnnualWage] : []);
  const growthValues = marketValues.flatMap((item) => item.growthPercent !== null && Number.isFinite(item.growthPercent) ? [item.growthPercent] : []);
  const openingValues = marketValues.flatMap((item) => Number.isFinite(item.annualOpenings) && item.annualOpenings >= 0 ? [Math.log1p(item.annualOpenings)] : []);
  const weights = normalizeCareerRankingWeights(answers.rankingWeights, answers.priority ?? 'interest');
  const matches = profiles.map((profile) => {
    const occupationMarket = market.get(profile.soc);
    const interestCorrelation = pearsonInterestCorrelation(person, profile.interests);
    const interestScore = interestCorrelation === null ? 50 : Math.round((interestCorrelation + 1) * 50);
    const fit = educationFit(answers, occupationMarket?.typicalEducation);
    const priority = priorityScore(answers, occupationMarket, maximumOpenings);
    const workValueFit = calculateWorkValueFit(answers.workValues, profile.workValues);
    const rankingFactors: Record<CareerRankingFactor, number | null> = {
      interest: interestCorrelation === null ? null : interestScore,
      pay: occupationMarket?.medianAnnualWage === null || occupationMarket?.medianAnnualWage === undefined
        ? null
        : Math.round((rankPercentile(wageValues, occupationMarket.medianAnnualWage)! * 0.35) +
          (answers.minimumAnnualPay > 0
            ? Math.min(100, occupationMarket.medianAnnualWage / answers.minimumAnnualPay * 100) * 0.65
            : rankPercentile(wageValues, occupationMarket.medianAnnualWage)! * 0.65)),
      growth: rankPercentile(growthValues, occupationMarket?.growthPercent),
      openings: occupationMarket?.annualOpenings === null || occupationMarket?.annualOpenings === undefined
        ? null
        : rankPercentile(openingValues, Math.log1p(Math.max(0, occupationMarket.annualOpenings))),
      training: trainingPathScore(answers, profile, occupationMarket),
      workValues: calculatePrioritizedWorkValueFit(answers.workValues, profile.workValues)
    };
    const legacyInterestWeight = answers.priority === 'interest' ? 0.68 : answers.priority === 'shorter-training' ? 0.5 : 0.58;
    const legacyEducationWeight = answers.priority === 'shorter-training' ? 0.2 : 0.1;
    const legacyWorkValueWeight = workValueFit === null ? 0 : 0.1;
    const legacyScore = Math.round(
      interestScore * legacyInterestWeight +
      fit * legacyEducationWeight +
      priority * (1 - legacyInterestWeight - legacyEducationWeight - legacyWorkValueWeight) +
      (workValueFit ?? 0) * legacyWorkValueWeight
    );
    const matchScore = isOfficialShortForm
      ? recommendationScore(rankingFactors, weights, interestScore)
      : legacyScore;
    const interestFit = isOfficialShortForm ? careerInterestFitForCorrelation(interestCorrelation) : null;
    return {
      soc: profile.soc,
      onetCode: profile.code,
      title: profile.title,
      matchScore,
      interestScore,
      ...(isOfficialShortForm ? { interestCorrelation, interestFit, rankingFactors } : {}),
      jobZone: profile.jobZone,
      educationFit: fit,
      medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
      annualMeanWage: occupationMarket?.annualMeanWage ?? null,
      workValueFit,
      growthPercent: occupationMarket?.growthPercent ?? null,
      annualOpenings: occupationMarket?.annualOpenings ?? null,
      typicalEducation: occupationMarket?.typicalEducation ?? null,
      relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
      typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
      highlights: highlightsFor(profile, person, occupationMarket, fit, workValueFit)
    };
  });
  if (isOfficialShortForm) {
    const zonedProfiles = profiles.filter((profile) => profile.jobZone !== null);
    if (zonedProfiles.length < 800) throw new Error('O*NET Job Zone data is still being prepared. Start the Maxer worker and try again after the O*NET 31.0 career-data sync finishes.');
    const rankedMatches = matches.filter((match) => {
      const hasSelectedSignal = CAREER_RANKING_FACTORS.some(({ code }) =>
        weights[code] > 0 && match.rankingFactors?.[code] !== null && match.rankingFactors?.[code] !== undefined
      );
      if (!hasSelectedSignal || match.jobZone === null || match.jobZone === undefined) return false;
      const hasInterestMismatch = match.interestCorrelation !== null &&
        match.interestCorrelation !== undefined && match.interestCorrelation < 0;
      const hasAlternativeSignal = CAREER_RANKING_FACTORS.some(({ code }) =>
        code !== 'interest' && weights[code] > 0 &&
        match.rankingFactors?.[code] !== null && match.rankingFactors?.[code] !== undefined
      );
      return weights.interest === 0 || !hasInterestMismatch || hasAlternativeSignal;
    }).sort((left, right) =>
      right.matchScore - left.matchScore ||
      left.title.localeCompare(right.title)
    );
    const zoneCounts = new Map<number, number>();
    const selected: CareerMatch[] = [];
    for (const match of rankedMatches) {
      const zone = match.jobZone!;
      const count = zoneCounts.get(zone) ?? 0;
      if (count >= 10) continue;
      selected.push(match);
      zoneCounts.set(zone, count + 1);
      if (selected.length === 40) break;
    }
    return selected;
  }
  return matches.sort((left, right) => right.matchScore - left.matchScore || right.interestScore - left.interestScore || left.title.localeCompare(right.title)).slice(0, 20);
}
export function getCareerDataStatus(): CareerDataStatus {
  const client = getDatabase().sqlite;
  const occupations = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupations').get() as { count: number }).count;
  const interestProfiles = (client.prepare('SELECT COUNT(*) AS count FROM onet_career_interests').get() as { count: number }).count;
  const tasks = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_tasks').get() as { count: number }).count;
  const workValueRows = (client.prepare('SELECT COUNT(*) AS count FROM onet_work_values').get() as { count: number }).count;
  const jobZoneRows = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_job_zones').get() as { count: number }).count;
  const market = readMarketSnapshot();
  return {
    ready: occupations >= 800 && interestProfiles >= 4000 && jobZoneRows >= 800,
    occupations, interestProfiles, tasks, workValueRows, jobZoneRows,
    workValueDataAvailable: workValueRows >= 4000,
    marketDataAvailable: Boolean(market?.occupations?.length),
    marketDataStale: market?.stale ?? true
  };
}

type CareerAssessmentRow = {
  id: string; answers: string; interests: string; matches: string;
  createdAt: string; updatedAt: string;
};

function savedAssessmentFromRow(row: CareerAssessmentRow): SavedCareerAssessment | null {
  try {
    return {
      id: row.id,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt || row.createdAt,
      answers: JSON.parse(row.answers) as CareerAssessmentAnswers,
      interests: JSON.parse(row.interests) as CareerInterestProfile,
      matches: JSON.parse(row.matches) as CareerMatch[]
    };
  } catch {
    return null;
  }
}

const CAREER_ASSESSMENT_SELECT = `
  SELECT id,answers_json AS answers,interest_profile_json AS interests,
    matches_json AS matches,created_at AS createdAt,updated_at AS updatedAt
  FROM career_assessments
`;

export function getCareerAssessmentHistory(limit = 100): SavedCareerAssessment[] {
  const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
  const rows = getDatabase().sqlite.prepare(CAREER_ASSESSMENT_SELECT + ' ORDER BY created_at DESC LIMIT ?')
    .all(safeLimit) as CareerAssessmentRow[];
  return rows.flatMap((row) => {
    const saved = savedAssessmentFromRow(row);
    return saved ? [saved] : [];
  });
}

export function getCareerAssessment(id: string): SavedCareerAssessment | null {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const row = getDatabase().sqlite.prepare(CAREER_ASSESSMENT_SELECT + ' WHERE id=? LIMIT 1')
    .get(id) as CareerAssessmentRow | undefined;
  return row ? savedAssessmentFromRow(row) : null;
}

export function getLatestCareerAssessment(): SavedCareerAssessment | null {
  return getCareerAssessmentHistory(1)[0] ?? null;
}

export function saveCareerAssessment(input: CareerAssessmentAnswers): SavedCareerAssessment {
  const answers = normalizeCareerAssessmentAnswers(input);
  const interests = calculateInterestProfile(answers.ratings, answers.instrumentVersion);
  const matches = rankCareerMatches(answers);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.prepare('INSERT INTO career_assessments(id,answers_json,interest_profile_json,matches_json,created_at,updated_at) VALUES(?,?,?,?,?,?)')
    .run(id, JSON.stringify(answers), JSON.stringify(interests), JSON.stringify(matches), createdAt, createdAt);
  return { id, createdAt, updatedAt: createdAt, answers, interests, matches };
}

export function updateCareerAssessment(id: string, input: CareerAssessmentAnswers): SavedCareerAssessment | null {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const existing = getCareerAssessment(id);
  if (!existing) return null;
  const answers = normalizeCareerAssessmentAnswers(input);
  const interests = calculateInterestProfile(answers.ratings, answers.instrumentVersion);
  const matches = rankCareerMatches(answers);
  const previousTimestamp = Date.parse(existing.updatedAt);
  const updatedAt = new Date(Math.max(Date.now(), Number.isFinite(previousTimestamp) ? previousTimestamp + 1 : 0)).toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE career_assessments SET answers_json=?,interest_profile_json=?,matches_json=?,updated_at=? WHERE id=?'
  ).run(JSON.stringify(answers), JSON.stringify(interests), JSON.stringify(matches), updatedAt, id);
  return { id, createdAt: existing.createdAt, updatedAt, answers, interests, matches };
}

export function deleteCareerAssessment(id: string): boolean {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  return getDatabase().sqlite.prepare('DELETE FROM career_assessments WHERE id=?').run(id).changes === 1;
}

export const CAREER_CATEGORIES = [
  { value: '11', label: 'Management' },
  { value: '13', label: 'Business and finance' },
  { value: '15', label: 'Computers and mathematics' },
  { value: '17', label: 'Architecture and engineering' },
  { value: '19', label: 'Science and research' },
  { value: '21', label: 'Community and social service' },
  { value: '23', label: 'Legal' },
  { value: '25', label: 'Education and training' },
  { value: '27', label: 'Arts, media, and design' },
  { value: '29', label: 'Healthcare practitioners' },
  { value: '31', label: 'Healthcare support' },
  { value: '33', label: 'Protective services' },
  { value: '35', label: 'Food preparation and service' },
  { value: '37', label: 'Building and grounds' },
  { value: '39', label: 'Personal care and service' },
  { value: '41', label: 'Sales' },
  { value: '43', label: 'Office and administration' },
  { value: '45', label: 'Agriculture and natural resources' },
  { value: '47', label: 'Construction and extraction' },
  { value: '49', label: 'Installation, maintenance, and repair' },
  { value: '51', label: 'Production' },
  { value: '53', label: 'Transportation and material moving' }
] as const;

export interface CareerCatalogFilters {
  query: string;
  category: string;
  profileType?: 'all' | 'core' | 'specialty';
  minimumAnnualPay: number;
  minimumGrowth: number | null;
  maximumEducation: number | null;
  sort: 'title' | 'pay' | 'growth' | 'openings';
  page: number;
  pageSize: number;
}
export interface CareerCatalogItem extends CareerMatch {
  description: string;
  category: string;
  sampleTask: string | null;
}
export interface CareerCatalogResult {
  careers: CareerCatalogItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
}

function careerCategory(soc: string): string {
  return CAREER_CATEGORIES.find((item) => item.value === soc.slice(0, 2))?.label ?? 'Other occupations';
}

export function searchCareerCatalog(filters: CareerCatalogFilters): CareerCatalogResult {
  const client = getDatabase().sqlite;
  const profiles = readOccupationProfiles();
  const market = marketBySoc(readMarketSnapshot());
  const taskRows = client.prepare(
    "SELECT occupation_code AS code,task_text AS text FROM onet_occupation_tasks WHERE lower(task_type)='core' ORDER BY occupation_code,task_id"
  ).all() as Array<{ code: string; text: string }>;
  const firstTask = new Map<string, string>();
  const allTasks = new Map<string, string[]>();
  for (const task of taskRows) {
    if (!firstTask.has(task.code)) firstTask.set(task.code, task.text);
    const groupedTasks = allTasks.get(task.code) ?? [];
    groupedTasks.push(task.text);
    allTasks.set(task.code, groupedTasks);
  }
  const queryTokens = filters.query.toLocaleLowerCase('en-US').trim().split(/\s+/).filter(Boolean);
  const careers: CareerCatalogItem[] = [];
  for (const profile of profiles) {
    const occupationMarket = market.get(profile.soc);
    if (filters.category && profile.soc.slice(0, 2) !== filters.category) continue;
    if (filters.profileType === 'core' && !profile.code.endsWith('.00')) continue;
    if (filters.profileType === 'specialty' && profile.code.endsWith('.00')) continue;
    if (filters.minimumAnnualPay > 0 && (occupationMarket?.medianAnnualWage ?? -1) < filters.minimumAnnualPay) continue;
    if (filters.minimumGrowth !== null && (occupationMarket?.growthPercent ?? Number.NEGATIVE_INFINITY) < filters.minimumGrowth) continue;
    if (filters.maximumEducation !== null) {
      const required = educationRequirementLevel(occupationMarket?.typicalEducation);
      if (required !== null && required > filters.maximumEducation) continue;
      if (required === null) continue;
    }
    const sampleTask = firstTask.get(profile.code) ?? null;
    const searchable = [profile.title, profile.description, ...(allTasks.get(profile.code) ?? [])].join(' ').toLocaleLowerCase('en-US');
    if (queryTokens.length && !queryTokens.every((token) => searchable.includes(token))) continue;
    careers.push({
      soc: profile.soc,
      onetCode: profile.code,
      title: profile.title,
      matchScore: 0,
      interestScore: 0,
      educationFit: 0,
      medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
      annualMeanWage: occupationMarket?.annualMeanWage ?? null,
      workValueFit: null,
      growthPercent: occupationMarket?.growthPercent ?? null,
      annualOpenings: occupationMarket?.annualOpenings ?? null,
      typicalEducation: occupationMarket?.typicalEducation ?? null,
      relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
      typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
      description: profile.description,
      category: careerCategory(profile.soc),
      sampleTask,
      highlights: []
    });
  }
  careers.sort((left, right) => {
    if (filters.sort === 'pay') return (right.medianAnnualWage ?? -1) - (left.medianAnnualWage ?? -1) || left.title.localeCompare(right.title);
    if (filters.sort === 'growth') return (right.growthPercent ?? -Infinity) - (left.growthPercent ?? -Infinity) || left.title.localeCompare(right.title);
    if (filters.sort === 'openings') return (right.annualOpenings ?? -1) - (left.annualOpenings ?? -1) || left.title.localeCompare(right.title);
    return left.title.localeCompare(right.title);
  });
  const pageSize = Math.max(1, Math.min(30, Math.floor(filters.pageSize)));
  const pageCount = Math.max(1, Math.ceil(careers.length / pageSize));
  const page = Math.max(1, Math.min(pageCount, Math.floor(filters.page)));
  return { careers: careers.slice((page - 1) * pageSize, page * pageSize), total: careers.length, page, pageSize, pageCount };
}

export interface CareerDescriptionMatch {
  soc: string;
  onetCode: string;
  title: string;
  matchScore: number;
  description: string;
  matchedTerms: string[];
  reasons: string[];
  avoidConflicts: string[];
  medianAnnualWage: number | null;
  annualMeanWage: number | null;
  growthPercent: number | null;
  annualOpenings: number | null;
  typicalEducation: string | null;
  sampleTask: string | null;
}

const DESCRIPTION_STOP_WORDS = new Set([
  'about','after','all','also','and','are','avoid','avoiding','being','can','could','day','did','doing','for','from','get','good','have',
  'hate','hated','hates','interested','into','just','like','looking','more','most','much','need','never','not','off','our','prefer','preferred','rather','role','some','that','the',
  'their','them','there','this','through','want','would','with','without','you','your'
]);
const CAREER_SYNONYMS: string[][] = [
  ['care','caring','support','assist','helping','help','service','patient','clients','students','teach','coach'],
  ['review','reviewing','inspect','inspecting','examine','examining','audit','auditing','check','checking','records'],
  ['prepare','preparing','plan','plans','planning','organize','organizing','schedule','scheduling'],
  ['analyze','analyzing','analysis','investigate','investigating','research','researching','data','information'],
  ['computer','computers','technology','software','coding','programming','cybersecurity','networking','systems','digital'],
  ['build','building','repair','repairs','fix','install','equipment','machines','hands','tools','construction'],
  ['create','creating','creative','design','designing','art','writing','write','media','visual'],
  ['lead','leading','leadership','manage','management','business','sell','sales','persuade','organize'],
  ['science','scientific','research','investigate','investigation','analyze','analysis','data','measure'],
  ['outdoors','outside','nature','environment','animals','plants','field'],
  ['protect','protection','safety','security','police','fire','emergency','enforce'],
  ['numbers','math','mathematics','accounting','budget','finance','financial','statistics'],
  ['travel','driving','drive','transport','delivery','vehicle','logistics','moving'],
  ['sales','sell','selling','selling products','persuade','persuasion','commission','prospecting','customers'],
  ['paperwork','administrative','administration','clerical','filing','data entry','routine','repetitive','forms'],
  ['outdoors','outside','nature','environment','animals','plants','field','landscaping']
];
const careerWord = (value: string) => value.toLocaleLowerCase('en-US').replace(/[^a-z0-9+#]+/g, ' ').trim();

function extractNegativeCareerTerms(description: string): Set<string> {
  const cue = /\b(?:do not|does not|did not|don't|don’t|doesn't|doesn’t|didn't|didn’t|avoid(?:ing)?|without|never|dislike(?:d|s)?|hate(?:d|s)?|rather not|prefer not to|not interested in|not looking for|not want(?:ed)? to)\b([^.!?]*)/gi;
  const terms = new Set<string>();
  for (const match of description.matchAll(cue)) {
    const clause = (match[1] ?? '').split(/\b(?:but|however|instead)\b/i, 1)[0] ?? '';
    for (const term of careerWord(clause).split(/\s+/)) {
      if (term.length >= 3 && !DESCRIPTION_STOP_WORDS.has(term)) terms.add(term);
    }
  }
  return terms;
}

export function findCareersFromDescription(description: string, limit = 12): CareerDescriptionMatch[] {
  const normalized = careerWord(description);
  const negativeTerms = extractNegativeCareerTerms(description);
  const terms = [...new Set(normalized.split(/\s+/).filter((term) =>
    term.length >= 3 && !DESCRIPTION_STOP_WORDS.has(term) && !negativeTerms.has(term)
  ))].slice(0, 50);
  if (terms.length < 2) return [];
  const profiles = readOccupationProfiles();
  const client = getDatabase().sqlite;
  const tasks = client.prepare(
    "SELECT occupation_code AS code,task_text AS text FROM onet_occupation_tasks WHERE lower(task_type)='core' ORDER BY occupation_code,task_id"
  ).all() as Array<{ code: string; text: string }>;
  const tasksByCode = new Map<string, string[]>();
  for (const row of tasks) {
    const group = tasksByCode.get(row.code) ?? [];
    group.push(row.text);
    tasksByCode.set(row.code, group);
  }
  const market = marketBySoc(readMarketSnapshot());
  const results: CareerDescriptionMatch[] = [];
  for (const profile of profiles) {
    const occupationTasks = tasksByCode.get(profile.code) ?? [];
    const titleWords = new Set(careerWord(profile.title).split(/\s+/));
    const taskWords = new Set(careerWord(occupationTasks.join(' ')).split(/\s+/));
    const descriptionWords = new Set(careerWord(profile.description).split(/\s+/));
    let points = 0;
    const matchedTerms: string[] = [];
    const reasons: string[] = [];
    for (const term of terms) {
      const synonymGroup = CAREER_SYNONYMS.find((group) => group.includes(term)) ?? [];
      const candidates = [term, ...synonymGroup.filter((candidate) => candidate !== term)];
      const titleMatch = candidates.some((candidate) => titleWords.has(candidate));
      const taskMatch = candidates.some((candidate) => taskWords.has(candidate));
      const detailMatch = candidates.some((candidate) => descriptionWords.has(candidate));
      if (titleMatch || taskMatch || detailMatch) {
        points += titleMatch ? 3 : taskMatch ? 2 : 1;
        matchedTerms.push(term);
        reasons.push((titleMatch ? 'Occupation title' : taskMatch ? 'Typical tasks' : 'Occupation description') + ' includes ' + term);
      }
    }
    let negativePenalty = 0;
    const avoidConflicts: string[] = [];
    for (const term of negativeTerms) {
      const synonymGroup = CAREER_SYNONYMS.find((group) => group.includes(term)) ?? [];
      const candidates = [term, ...synonymGroup.filter((candidate) => candidate !== term)];
      const titleMatch = candidates.some((candidate) => titleWords.has(candidate));
      const taskMatch = candidates.some((candidate) => taskWords.has(candidate));
      const detailMatch = candidates.some((candidate) => descriptionWords.has(candidate));
      if (titleMatch || taskMatch || detailMatch) {
        negativePenalty += titleMatch ? 18 : taskMatch ? 12 : 7;
        avoidConflicts.push((titleMatch ? 'Occupation title' : taskMatch ? 'Typical tasks' : 'Occupation description') + ' includes a type of work you said you would rather avoid: ' + term);
      }
    }
    const baseScore = Math.round((points / Math.max(1, terms.length * 3)) * 100);
    const score = Math.max(0, baseScore - Math.min(65, negativePenalty));
    if (matchedTerms.length >= 2) {
      const occupationMarket = market.get(profile.soc);
      results.push({
        soc: profile.soc, onetCode: profile.code, title: profile.title, matchScore: score,
        description: profile.description, matchedTerms: matchedTerms.slice(0, 8),
        reasons: reasons.slice(0, 4), avoidConflicts: avoidConflicts.slice(0, 3),
        medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
        annualMeanWage: occupationMarket?.annualMeanWage ?? null,
        growthPercent: occupationMarket?.growthPercent ?? null,
        annualOpenings: occupationMarket?.annualOpenings ?? null,
        typicalEducation: occupationMarket?.typicalEducation ?? null,
        sampleTask: occupationTasks[0] ?? null
      });
    }
  }
  return results.sort((left, right) => right.matchScore - left.matchScore || left.title.localeCompare(right.title))
    .slice(0, Math.max(1, Math.min(20, Math.floor(limit))));
}

export interface RelatedCareer {
  soc: string;
  onetCode: string;
  title: string;
  medianAnnualWage: number | null;
  annualMeanWage: number | null;
  growthPercent: number | null;
}

export interface CareerDetail extends CareerMatch {
  jobZone: number | null;
  description: string;
  tasks: Array<{ text: string; type: string }>;
  relatedCareers: RelatedCareer[];
  assessmentMatch: (Pick<CareerMatch, 'matchScore' | 'interestScore' | 'interestCorrelation' | 'jobZone' | 'educationFit' | 'workValueFit' | 'highlights'> & { interestFit: CareerInterestFit | null }) | null;
  marketReferencePeriod: string | null;
  marketPublishedAt: string | null;
  marketFetchedAt: string | null;
  marketStale: boolean;
  marketRefreshFailed: boolean;
  blsSourceUrl: string;
  onetSourceUrl: string;
}

export function getCareerDetail(occupationCode: string): CareerDetail | null {
  if (!/^\d{2}-\d{4}(?:\.\d{2})?$/.test(occupationCode)) return null;
  const client = getDatabase().sqlite;
  const profile = /^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)
    ? client.prepare("SELECT o.code,o.title,o.description,j.job_zone AS jobZone FROM onet_occupations o LEFT JOIN onet_occupation_job_zones j ON j.occupation_code=o.code WHERE o.code=? LIMIT 1").get(occupationCode) as { code: string; title: string; description: string; jobZone: number | null } | undefined
    : client.prepare("SELECT o.code,o.title,o.description,j.job_zone AS jobZone FROM onet_occupations o LEFT JOIN onet_occupation_job_zones j ON j.occupation_code=o.code WHERE substr(o.code,1,7)=? ORDER BY CASE WHEN o.code LIKE '%.00' THEN 0 ELSE 1 END,o.code LIMIT 1").get(occupationCode) as { code: string; title: string; description: string; jobZone: number | null } | undefined;
  if (!profile) return null;
  const soc = profile.code.slice(0, 7);
  const tasks = client.prepare(`
    SELECT task_text AS text,task_type AS type FROM onet_occupation_tasks
    WHERE occupation_code=?
    ORDER BY CASE WHEN lower(task_type)='core' THEN 0 ELSE 1 END,task_id
    LIMIT 8
  `).all(profile.code) as Array<{ text: string; type: string }>;
  const snapshot = readMarketSnapshot();
  const occupationMarket = marketBySoc(snapshot).get(soc);
  const assessment = getLatestCareerAssessment();
  const assessmentMatch = assessment?.matches.find((item) => item.onetCode === profile.code) ?? assessment?.matches.find((item) => item.soc === soc && !item.onetCode);
  const relatedRows = client.prepare(`
    SELECT related_code AS code,related_title AS title,relatedness_tier AS tier,position
    FROM onet_related_occupations WHERE occupation_code=?
    ORDER BY CASE lower(relatedness_tier) WHEN 'primary-short' THEN 0 WHEN 'primary-long' THEN 1 ELSE 2 END,position
    LIMIT 12
  `).all(profile.code) as Array<{ code: string; title: string; tier: string; position: number }>;
  const market = marketBySoc(snapshot);
  const relatedCareers = relatedRows.map((item) => {
    const relatedSoc = item.code.slice(0, 7), relatedMarket = market.get(relatedSoc);
    return { soc: relatedSoc, onetCode: item.code, title: item.title, medianAnnualWage: relatedMarket?.medianAnnualWage ?? null, annualMeanWage: relatedMarket?.annualMeanWage ?? null, growthPercent: relatedMarket?.growthPercent ?? null };
  }).filter((item, index, list) => item.soc !== soc && list.findIndex((candidate) => candidate.soc === item.soc) === index).slice(0, 8);
  const match: CareerMatch = {
    soc, onetCode: profile.code, title: profile.title,
    matchScore: assessmentMatch?.matchScore ?? 0,
    interestScore: assessmentMatch?.interestScore ?? 0,
    interestCorrelation: assessmentMatch?.interestCorrelation ?? null,
    interestFit: assessmentMatch?.interestFit ?? null,
    jobZone: profile.jobZone,
    educationFit: assessmentMatch?.educationFit ?? 0,
    medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
    annualMeanWage: occupationMarket?.annualMeanWage ?? null,
    workValueFit: assessmentMatch?.workValueFit ?? null,
    growthPercent: occupationMarket?.growthPercent ?? null,
    annualOpenings: occupationMarket?.annualOpenings ?? null,
    typicalEducation: occupationMarket?.typicalEducation ?? null,
    relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
    typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
    highlights: assessmentMatch?.highlights ?? []
  };
  return {
    ...match,
    jobZone: profile.jobZone,
    description: profile.description,
    tasks,
    relatedCareers,
    assessmentMatch: assessmentMatch ? { matchScore: assessmentMatch.matchScore, interestScore: assessmentMatch.interestScore, interestCorrelation: assessmentMatch.interestCorrelation ?? null, interestFit: assessmentMatch.interestFit ?? null, jobZone: profile.jobZone, educationFit: assessmentMatch.educationFit, workValueFit: assessmentMatch.workValueFit, highlights: assessmentMatch.highlights } : null,
    marketReferencePeriod: snapshot?.employmentReferencePeriod ?? null,
    marketPublishedAt: snapshot?.projectionsPublishedAt ?? null,
    marketFetchedAt: snapshot?.fetchedAt ?? null,
    marketStale: snapshot?.stale ?? true,
    marketRefreshFailed: Boolean(snapshot?.lastError),
    blsSourceUrl: snapshot?.projectionsSourceUrl ?? 'https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm',
    onetSourceUrl: 'https://www.onetonline.org/link/summary/' + encodeURIComponent(profile.code)
  };
}
