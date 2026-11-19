import { randomUUID } from 'node:crypto';
import {
  calculateInterestProfile,
  educationLevelValue,
  educationRequirementLevel,
  maximumEducationForTraining,
  pearsonInterestMatch,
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
}
interface OccupationProfile {
  code: string;
  soc: string;
  title: string;
  description: string;
  interests: CareerInterestProfile;
}
export interface CareerMatch {
  soc: string;
  onetCode: string;
  title: string;
  matchScore: number;
  interestScore: number;
  educationFit: number;
  medianAnnualWage: number | null;
  growthPercent: number | null;
  annualOpenings: number | null;
  typicalEducation: string | null;
  relatedWorkExperience: string | null;
  typicalOnTheJobTraining: string | null;
  highlights: string[];
}
export interface SavedCareerAssessment {
  id: string;
  createdAt: string;
  answers: CareerAssessmentAnswers;
  interests: CareerInterestProfile;
  matches: CareerMatch[];
}
export interface CareerDataStatus {
  ready: boolean;
  occupations: number;
  interestProfiles: number;
  tasks: number;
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
      stale: Boolean(row.last_error) || !Number.isFinite(refreshAt) || Date.now() > refreshAt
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
    SELECT o.code,o.title,o.description,i.interest_code AS interestCode,i.interest_score AS interestScore
    FROM onet_occupations o
    INNER JOIN onet_career_interests i ON i.occupation_code=o.code
    WHERE o.code LIKE '%.00'
    ORDER BY o.code
  `).all() as Array<{ code: string; title: string; description: string; interestCode: string; interestScore: number }>;
  const grouped = new Map<string, OccupationProfile>();
  for (const row of rows) {
    const soc = row.code.slice(0, 7);
    if (!/^\d{2}-\d{4}$/.test(soc) || !interestCodes.includes(row.interestCode as typeof interestCodes[number])) continue;
    let occupation = grouped.get(soc);
    if (!occupation) {
      occupation = { code: row.code, soc, title: row.title, description: row.description, interests: {} as CareerInterestProfile };
      grouped.set(soc, occupation);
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

function highlightsFor(
  profile: OccupationProfile,
  person: CareerInterestProfile,
  market: MarketOccupation | undefined,
  education: number
): string[] {
  const strongest = [...interestCodes].sort((a, b) => person[b] - person[a]).slice(0, 2);
  const strongestLabels: Record<string, string> = { R: 'hands-on', I: 'investigative', A: 'creative', S: 'people-focused', E: 'leadership', C: 'organized' };
  const highlights = ['Your strongest interests include ' + strongest.map((code) => strongestLabels[code]).join(' and ') + ' work.'];
  const occupationStrengths = [...interestCodes].sort((a, b) => profile.interests[b] - profile.interests[a]).slice(0, 2);
  if (strongest.some((code) => occupationStrengths.includes(code))) highlights.push('The occupation profile emphasizes activities that overlap with your top interests.');
  if (market?.medianAnnualWage) highlights.push('National median pay is $' + Math.round(market.medianAnnualWage).toLocaleString('en-US') + ' a year.');
  if (market?.growthPercent !== null && market?.growthPercent !== undefined) highlights.push('Employment is projected to change by ' + market.growthPercent.toFixed(1) + '% from 2025 to 2035.');
  if (education >= 85) highlights.push('The typical education entry point is compatible with your current education or stated training plans.');
  return highlights.slice(0, 4);
}

function rankCareerMatches(answers: CareerAssessmentAnswers, limit = 20): CareerMatch[] {
  const person = calculateInterestProfile(answers.ratings);
  const profiles = readOccupationProfiles();
  if (profiles.length < 300) throw new Error('Career interest data is still being prepared. Start the Maxer worker and try again after the O*NET career data sync finishes.');
  const snapshot = readMarketSnapshot();
  const market = marketBySoc(snapshot);
  const maximumOpenings = Math.max(1, ...[...market.values()].map((item) => item.annualOpenings));
  return profiles.map((profile) => {
    const occupationMarket = market.get(profile.soc);
    const interestScore = pearsonInterestMatch(person, profile.interests);
    const fit = educationFit(answers, occupationMarket?.typicalEducation);
    const priority = priorityScore(answers, occupationMarket, maximumOpenings);
    const interestWeight = answers.priority === 'interest' ? 0.78 : answers.priority === 'shorter-training' ? 0.55 : 0.63;
    const educationWeight = answers.priority === 'shorter-training' ? 0.2 : 0.1;
    const priorityWeight = 1 - interestWeight - educationWeight;
    const matchScore = Math.round(interestScore * interestWeight + fit * educationWeight + priority * priorityWeight);
    return {
      soc: profile.soc,
      onetCode: profile.code,
      title: profile.title,
      matchScore,
      interestScore,
      educationFit: fit,
      medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
      growthPercent: occupationMarket?.growthPercent ?? null,
      annualOpenings: occupationMarket?.annualOpenings ?? null,
      typicalEducation: occupationMarket?.typicalEducation ?? null,
      relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
      typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
      highlights: highlightsFor(profile, person, occupationMarket, fit)
    };
  }).sort((a, b) => b.matchScore - a.matchScore || b.interestScore - a.interestScore || a.title.localeCompare(b.title)).slice(0, limit);
}

export function getCareerDataStatus(): CareerDataStatus {
  const client = getDatabase().sqlite;
  const occupations = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupations').get() as { count: number }).count;
  const interestProfiles = (client.prepare('SELECT COUNT(*) AS count FROM onet_career_interests').get() as { count: number }).count;
  const tasks = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_tasks').get() as { count: number }).count;
  const market = readMarketSnapshot();
  return { ready: occupations >= 800 && interestProfiles >= 4000, occupations, interestProfiles, tasks, marketDataAvailable: Boolean(market?.occupations?.length), marketDataStale: market?.stale ?? true };
}

export function getLatestCareerAssessment(): SavedCareerAssessment | null {
  const row = getDatabase().sqlite.prepare('SELECT id,answers_json AS answers,interest_profile_json AS interests,matches_json AS matches,created_at AS createdAt FROM career_assessments ORDER BY created_at DESC LIMIT 1').get() as { id: string; answers: string; interests: string; matches: string; createdAt: string } | undefined;
  if (!row) return null;
  try {
    return {
      id: row.id,
      createdAt: row.createdAt,
      answers: JSON.parse(row.answers) as CareerAssessmentAnswers,
      interests: JSON.parse(row.interests) as CareerInterestProfile,
      matches: JSON.parse(row.matches) as CareerMatch[]
    };
  } catch {
    return null;
  }
}

export function saveCareerAssessment(answers: CareerAssessmentAnswers): SavedCareerAssessment {
  const interests = calculateInterestProfile(answers.ratings);
  const matches = rankCareerMatches(answers);
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.transaction(() => {
    client.prepare('INSERT INTO career_assessments(id,answers_json,interest_profile_json,matches_json,created_at) VALUES(?,?,?,?,?)')
      .run(id, JSON.stringify(answers), JSON.stringify(interests), JSON.stringify(matches), createdAt);
    client.prepare('DELETE FROM career_assessments WHERE id NOT IN (SELECT id FROM career_assessments ORDER BY created_at DESC LIMIT 10)').run();
  })();
  return { id, createdAt, answers, interests, matches };
}

export interface RelatedCareer {
  soc: string;
  title: string;
  medianAnnualWage: number | null;
  growthPercent: number | null;
}

export interface CareerDetail extends CareerMatch {
  description: string;
  tasks: Array<{ text: string; type: string }>;
  relatedCareers: RelatedCareer[];
  assessmentMatch: Pick<CareerMatch, 'matchScore' | 'interestScore' | 'highlights'> | null;
  marketReferencePeriod: string | null;
  marketPublishedAt: string | null;
  marketFetchedAt: string | null;
  marketStale: boolean;
  blsSourceUrl: string;
  onetSourceUrl: string;
}

export function getCareerDetail(soc: string): CareerDetail | null {
  if (!/^\d{2}-\d{4}$/.test(soc)) return null;
  const client = getDatabase().sqlite;
  const profile = client.prepare("SELECT code,title,description FROM onet_occupations WHERE substr(code,1,7)=? ORDER BY CASE WHEN code LIKE '%.00' THEN 0 ELSE 1 END,code LIMIT 1")
    .get(soc) as { code: string; title: string; description: string } | undefined;
  if (!profile) return null;
  const tasks = client.prepare(`
    SELECT task_text AS text,task_type AS type FROM onet_occupation_tasks
    WHERE occupation_code=?
    ORDER BY CASE WHEN lower(task_type)='core' THEN 0 ELSE 1 END,task_id
    LIMIT 8
  `).all(profile.code) as Array<{ text: string; type: string }>;
  const snapshot = readMarketSnapshot();
  const occupationMarket = marketBySoc(snapshot).get(soc);
  const assessment = getLatestCareerAssessment();
  const assessmentMatch = assessment?.matches.find((item) => item.soc === soc);
  const relatedRows = client.prepare(`
    SELECT related_code AS code,related_title AS title,relatedness_tier AS tier,position
    FROM onet_related_occupations WHERE occupation_code=?
    ORDER BY CASE lower(relatedness_tier) WHEN 'primary-short' THEN 0 WHEN 'primary-long' THEN 1 ELSE 2 END,position
    LIMIT 12
  `).all(profile.code) as Array<{ code: string; title: string; tier: string; position: number }>;
  const market = marketBySoc(snapshot);
  const relatedCareers = relatedRows.map((item) => {
    const relatedSoc = item.code.slice(0, 7), relatedMarket = market.get(relatedSoc);
    return { soc: relatedSoc, title: item.title, medianAnnualWage: relatedMarket?.medianAnnualWage ?? null, growthPercent: relatedMarket?.growthPercent ?? null };
  }).filter((item, index, list) => item.soc !== soc && list.findIndex((candidate) => candidate.soc === item.soc) === index).slice(0, 8);
  const match: CareerMatch = {
    soc, onetCode: profile.code, title: profile.title,
    matchScore: assessmentMatch?.matchScore ?? 0,
    interestScore: assessmentMatch?.interestScore ?? 0,
    educationFit: assessmentMatch?.educationFit ?? 0,
    medianAnnualWage: occupationMarket?.medianAnnualWage ?? null,
    growthPercent: occupationMarket?.growthPercent ?? null,
    annualOpenings: occupationMarket?.annualOpenings ?? null,
    typicalEducation: occupationMarket?.typicalEducation ?? null,
    relatedWorkExperience: occupationMarket?.relatedWorkExperience ?? null,
    typicalOnTheJobTraining: occupationMarket?.typicalOnTheJobTraining ?? null,
    highlights: assessmentMatch?.highlights ?? []
  };
  return {
    ...match,
    description: profile.description,
    tasks,
    relatedCareers,
    assessmentMatch: assessmentMatch ? { matchScore: assessmentMatch.matchScore, interestScore: assessmentMatch.interestScore, highlights: assessmentMatch.highlights } : null,
    marketReferencePeriod: snapshot?.employmentReferencePeriod ?? null,
    marketPublishedAt: snapshot?.projectionsPublishedAt ?? null,
    marketFetchedAt: snapshot?.fetchedAt ?? null,
    marketStale: snapshot?.stale ?? true,
    blsSourceUrl: snapshot?.projectionsSourceUrl ?? 'https://www.bls.gov/emp/tables/occupational-projections-and-characteristics.htm',
    onetSourceUrl: 'https://www.onetonline.org/link/summary/' + encodeURIComponent(profile.code)
  };
}
