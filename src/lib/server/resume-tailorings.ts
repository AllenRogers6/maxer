import { createHash, randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { getVersionedDocumentRevision, listVersionedDocumentRevisions, persistVersionedDocumentRevision, VersionedDocumentError } from './versioned-documents.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { getConfirmedResumeProfile } from './resumes.js';
import { normalizeJobDescription, parseJobContent, parseJobRequirements, type ParsedJobContent, type ParsedJobRequirements } from '#lib/job-content.js';
import { normalizeMatchingText as normalizeSearchText, containsMatchingPhrase as containsPhrase, skillEquivalentPhrases as skillPhrases, splitSkillList as splitSkills, meaningfulMatchingTokens, matchesRequirementPhrase, scoreRequirementEvidence, type RequirementSignal } from './resume-matching.js';
import { buildStructuredResumeEntries, normalizeStructuredResumeProfile } from './structured-resume.js';
import { recordProgressEvent } from './gamification.js';

export interface TailoringJob {
  id: string;
  title: string;
  employerName: string;
  locationText: string | null;
  descriptionText: string | null;
  manualUrl: string | null;
}

export interface TailoredResumeContent {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  targetTitle: string;
  targetEmployer: string;
  summary: string;
  skills: string;
  experience: string;
  education: string;
  certifications: string;
  city?: string; state?: string; postalCode?: string; country?: string;
  linkedinUrl?: string; portfolioUrl?: string; githubUrl?: string; otherLinks?: string;
  projects?: string; volunteerExperience?: string; awards?: string; languages?: string;
}

export interface TailoringExperienceEvidence {
  text: string;
  sourceEntryId?: string;
  relevanceScore: number;
  matchedRequirements: string[];
  priority: number;
}

export interface TailoringRequirementCoverage {
  requirement: string;
  category: 'required' | 'responsibility' | 'experience' | 'education' | 'certification' | 'skill' | 'preferred' | 'eligibility';
  supported: boolean;
  status?: 'supported' | 'not_supported' | 'unknown';
  evidence: string[];
  evidenceLinks?: Array<{ evidenceId: string; section: string; bullet: string; sourceHash: string }>;
}

export interface TailoringAnalysis {
  matchedSkills: string[];
  otherProfileSkills: string[];
  jobTermsNotFoundInProfile: string[];
  experienceEvidence: TailoringExperienceEvidence[];
  requirementCoverage: TailoringRequirementCoverage[];
  hasJobDescription: boolean;
  requirements: ParsedJobRequirements;
  parserVersion?: string;
  intensity?: 'standard' | 'extreme';
  template?: 'ats' | 'modern' | 'compact' | 'executive';
  evidenceGraph?: Array<{ requirement: string; status: 'supported' | 'not_supported' | 'unknown'; evidence: Array<{ evidenceId: string; section: string; bullet: string; sourceHash: string }> }>;
  changeBudget?: { limitPercent: number; totalItems: number; changedItems: number; percent: number; withinBudget: boolean; skillsBefore: string; skillsAfter: string; experienceBefore: string; experienceAfter: string };
}

export interface ResumeTailoring {
  id: string;
  jobId: string;
  jobTitle: string;
  employerName: string;
  status: 'draft' | 'confirmed';
  version: number;
  content: TailoredResumeContent;
  analysis: TailoringAnalysis;
  createdAt: string;
  updatedAt: string;
  stale: { profileChanged: boolean; jobChanged: boolean; sourceSnapshotPurged: boolean; isStale: boolean };
}

interface TailoringRow {
  id: string;
  job_posting_id: string;
  source_profile_json: string;
  job_snapshot_json: string;
  content_json: string;
  analysis_json: string;
  status: 'draft' | 'confirmed';
  created_at: string;
  updated_at: string;
  version: number;
}

export interface ResumeTailoringRevision {
  id: string;
  documentId: string;
  version: number;
  status: 'draft' | 'confirmed';
  content: TailoredResumeContent;
  changeNote: string | null;
  createdAt: string;
}

interface ResumeTailoringRevisionRow {
  id: string;
  documentId: string;
  version: number;
  status: 'draft' | 'confirmed';
  content_json: string;
  change_note: string | null;
  created_at: string;
}

const TAILORING_SELECT = `SELECT r.*, COALESCE((SELECT MAX(version) FROM resume_tailoring_revisions v WHERE v.resume_tailoring_id = r.id), 1) AS version FROM resume_tailorings r`;

export class ResumeTailoringError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ResumeTailoringError';
  }
}

function getJob(id: string): TailoringJob {
  const row = getDatabase().sqlite.prepare(
    'SELECT id, title, employer_name AS employerName, location_text AS locationText, description_text AS descriptionText, manual_url AS manualUrl FROM job_postings WHERE id = ?'
  ).get(id) as TailoringJob | undefined;
  if (!row) throw new ResumeTailoringError('Job not found.', 404);
  return { ...row, descriptionText: normalizeJobDescription(row.descriptionText) };
}

function meaningfulTokens(value: string): string[] {
  return meaningfulMatchingTokens(value);
}

function matchesSkillPhrase(text: string, phrase: string): boolean {
  return matchesRequirementPhrase(text, phrase);
}

function phraseMatchesAny(text: string, phrases: string[]): boolean {
  return phrases.some((phrase) => matchesSkillPhrase(text, phrase));
}

function scoreExperienceLine(value: string, signals: RequirementSignal[]): { score: number; matched: string[] } {
  return scoreRequirementEvidence(value, signals);
}

function tailorExperienceOrder(experience: string, requirements: ParsedJobRequirements, sourceIds = new Map<string, string>(), moveBudget = 0): {
  text: string;
  evidence: TailoringExperienceEvidence[];
  reorderedCount: number;
  totalBulletCount: number;
} {
  const signals: RequirementSignal[] = [
    ...requirements.required.map((text) => ({ text, weight: 5 })),
    ...requirements.experience.map((text) => ({ text, weight: 4 })),
    ...requirements.responsibilities.map((text) => ({ text, weight: 3 })),
    ...requirements.skills.map((text) => ({ text, weight: 3 })),
    ...requirements.education.map((text) => ({ text, weight: 2 })),
    ...requirements.certifications.map((text) => ({ text, weight: 2 })),
    ...requirements.preferred.map((text) => ({ text, weight: 1 }))
  ];
  const output: string[] = [];
  const evidence: TailoringExperienceEvidence[] = [];
  let reorderedCount = 0;
  let remainingMoves = Math.max(0, Math.trunc(moveBudget));
  let totalBulletCount = 0;
  let bulletRun: Array<{ originalIndex: number; prefix: string; text: string; score: number; matched: string[] }> = [];
  const flush = () => {
    if (!bulletRun.length) return;
    const ranked = bulletRun.map((item) => ({ ...item })).sort((left, right) =>
      right.score - left.score || left.originalIndex - right.originalIndex
    );
    const moved = ranked.filter((item, index) => item.originalIndex !== bulletRun[index]?.originalIndex && item.score > 0).slice(0, remainingMoves);
    remainingMoves -= moved.length;
    const movedIds = new Set(moved.map((item) => item.originalIndex));
    const boundedOrder = [...moved, ...bulletRun.filter((item) => !movedIds.has(item.originalIndex))];
    reorderedCount += moved.length;
    for (const item of boundedOrder) output.push(item.prefix + item.text);
    for (const item of boundedOrder) evidence.push({
      text: item.text,
      relevanceScore: Math.round(item.score * 100) / 100,
      matchedRequirements: item.matched,
      ...(sourceIds.has(normalizeSearchText(item.text)) ? { sourceEntryId: sourceIds.get(normalizeSearchText(item.text))! } : {}),
      priority: evidence.length + 1
    });
    bulletRun = [];
  };
  experience.split(/\r?\n/).forEach((line, originalIndex) => {
    const bullet = /^(\s*[•●▪◦*-]\s+)(.+)$/.exec(line);
    if (!bullet) {
      flush();
      output.push(line);
      return;
    }
    totalBulletCount += 1;
    const text = bullet[2]!.trim();
    const scored = scoreExperienceLine(text, signals);
    bulletRun.push({ originalIndex, prefix: bullet[1]!, text, score: scored.score, matched: scored.matched });
  });
  flush();
  return { text: output.join('\n'), evidence: evidence.slice(0, 80), reorderedCount, totalBulletCount };
}

function degreeLevel(value: string): number {
  const normalized = normalizeSearchText(value);
  if (/\b(?:doctorate|doctoral|phd|doctor of)\b/.test(normalized)) return 5;
  if (/\b(?:masters degree|master degree|master of|mba|m s|m a|m s c)\b/.test(normalized)) return 4;
  if (/\b(?:bachelors degree|bachelor degree|bachelor of|b s|b a|b s c)\b/.test(normalized)) return 3;
  if (/\b(?:associates degree|associate degree|associate of|a a|a s)\b/.test(normalized)) return 2;
  if (/\b(?:high school|ged)\b/.test(normalized)) return 1;
  return 0;
}

type EmploymentInterval = { start: number; end: number; evidence: string };

function parseDatePoint(value: string, isEnd: boolean): number | null {
  const normalized = value.trim().toLowerCase();
  if (/^(?:present|current|now)$/.test(normalized)) {
    const now = new Date();
    return now.getUTCFullYear() * 12 + now.getUTCMonth();
  }
  const monthNames: Record<string, number> = {
    jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2, apr: 3, april: 3,
    may: 4, jun: 5, june: 5, jul: 6, july: 6, aug: 7, august: 7,
    sep: 8, sept: 8, september: 8, oct: 9, october: 9, nov: 10, november: 10,
    dec: 11, december: 11
  };
  const monthYear = normalized.match(/^([a-z]+)\s+(\d{4})$/);
  if (monthYear && monthNames[monthYear[1]!] !== undefined) return Number(monthYear[2]) * 12 + monthNames[monthYear[1]!]!;
  const numericMonthYear = normalized.match(/^(\d{1,2})[/-](\d{4})$/);
  if (numericMonthYear) {
    const month = Number(numericMonthYear[1]);
    return month >= 1 && month <= 12 ? Number(numericMonthYear[2]) * 12 + month - 1 : null;
  }
  const year = normalized.match(/^(19|20)\d{2}$/);
  if (year) return Number(normalized) * 12;
  return null;
}

function extractEmploymentIntervals(experience: string): EmploymentInterval[] {
  const lines = experience.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const datePoint = '(?:[A-Za-z]{3,9}\\s+\\d{4}|\\d{1,2}[/-]\\d{4}|(?:19|20)\\d{2}|present|current|now)';
  const dateRange = new RegExp('^(' + datePoint + ')\\s*(?:-|–|—|to)\\s*(' + datePoint + ')$', 'i');
  const matches = lines.map((line, index) => ({ line, index, match: dateRange.exec(line) })).filter((item) => item.match);
  return matches.map((item, index) => {
    const previous = lines[item.index - 1] ?? '';
    const nextStart = matches[index + 1]?.index ?? lines.length;
    const details = lines.slice(item.index + 1, nextStart).join(' ');
    const start = parseDatePoint(item.match![1]!, false);
    const end = parseDatePoint(item.match![2]!, true);
    return start !== null && end !== null && end >= start
      ? { start, end, evidence: [previous, details].filter(Boolean).join(' ') }
      : null;
  }).filter((item): item is EmploymentInterval => item !== null);
}

function totalEmploymentMonths(intervals: EmploymentInterval[]): number {
  const ordered = [...intervals].sort((a, b) => a.start - b.start || a.end - b.end);
  let total = 0;
  let start: number | null = null;
  let end: number | null = null;
  for (const interval of ordered) {
    if (start === null || end === null) {
      start = interval.start; end = interval.end;
    } else if (interval.start <= end + 1) {
      end = Math.max(end, interval.end);
    } else {
      total += end - start + 1;
      start = interval.start; end = interval.end;
    }
  }
  if (start !== null && end !== null) total += end - start + 1;
  return total;
}

function experienceRequirementStatus(
  parsed: ParsedJobContent,
  profile: ExtractedResumeProfile,
  requirement: string
): { status: TailoringRequirementCoverage['status']; evidence: string[] } | null {
  const source = parsed.experienceRequirements.find((item) =>
    normalizeSearchText(item.raw) === normalizeSearchText(requirement) ||
    normalizeSearchText(requirement).includes(normalizeSearchText(item.raw))
  );
  if (!source) return null;
  const intervals = extractEmploymentIntervals(profile.experience);
  if (!intervals.length) return { status: 'unknown', evidence: [] };
  const subject = source.subject?.replace(/\s+(?:work\s+)?experience$/i, '').trim();
  const subjectIntervals = subject
    ? intervals.filter((interval) => skillPhrases(subject).some((phrase) => containsPhrase(interval.evidence, phrase)))
    : intervals;
  if (subject && !subjectIntervals.length) return { status: 'unknown', evidence: [] };
  const months = totalEmploymentMonths(subjectIntervals);
  const requiredMonths = source.unit === 'years' ? source.min * 12 : source.min;
  if (months >= requiredMonths) {
    return {
      status: 'supported',
      evidence: ['At least ' + (months / 12).toFixed(1) + ' years based on dated experience entries.']
    };
  }
  return {
    status: 'unknown',
    evidence: ['Dated entries show approximately ' + (months / 12).toFixed(1) + ' years; undated or unclassified experience may change this total.']
  };
}

function educationRequirementStatus(
  parsed: ParsedJobContent,
  profile: ExtractedResumeProfile,
  requirement: string
): TailoringRequirementCoverage['status'] | null {
  const source = parsed.educationRequirements.find((item) =>
    normalizeSearchText(item.raw) === normalizeSearchText(requirement) ||
    normalizeSearchText(requirement).includes(normalizeSearchText(item.raw))
  );
  if (!source) return null;
  if (source.level === 'professional' || source.level === 'unspecified') return 'unknown';
  const levelMap = { 'high-school': 1, associate: 2, bachelor: 3, master: 4, doctorate: 5 } as const;
  const requiredLevel = levelMap[source.level];
  const candidateLevel = degreeLevel(profile.education);
  if (!candidateLevel) return 'unknown';
  if (candidateLevel < requiredLevel) return 'not_supported';
  if (source.field && !containsPhrase(profile.education, source.field)) return 'unknown';
  return 'supported';
}

function buildRequirementCoverage(
  parsed: ParsedJobContent,
  profile: ExtractedResumeProfile,
  matchedSkills: string[],
  experienceEvidence: TailoringExperienceEvidence[],
  structuredEntries: ReturnType<typeof buildStructuredResumeEntries>
): TailoringRequirementCoverage[] {
  const requirements: ParsedJobRequirements = parsed;
  const sections = [
    { value: profile.summary, label: 'Summary' },
    { value: profile.experience, label: 'Experience' },
    { value: profile.education, label: 'Education' },
    { value: profile.certifications, label: 'Certifications' },
    { value: profile.projects ?? '', label: 'Projects' },
    { value: profile.volunteerExperience ?? '', label: 'Volunteer experience' }
  ];
  const groups: Array<{ values: string[]; category: TailoringRequirementCoverage['category'] }> = [
    { values: requirements.required, category: 'required' },
    { values: requirements.responsibilities, category: 'responsibility' },
    { values: requirements.experience, category: 'experience' },
    { values: requirements.education, category: 'education' },
    { values: requirements.certifications, category: 'certification' },
    { values: requirements.skills, category: 'skill' },
    { values: requirements.preferred, category: 'preferred' },
    {
      values: [...new Set(parsed.items
        .filter((item) => item.category === 'visaSponsorship' || item.category === 'clearance')
        .map((item) => item.text))],
      category: 'eligibility'
    }
  ];
  const result: TailoringRequirementCoverage[] = [];
  const normalizedCertifications = normalizeSearchText(profile.certifications);
  const certNames = new Set(parsed.extractedSkills.map((skill) => normalizeSearchText(skill.name)));
  for (const group of groups) for (const requirement of group.values) {
    const directEvidence = sections.filter((section) =>
      normalizeSearchText(requirement).length >= 3 && containsPhrase(section.value, requirement)
    ).map((section) => section.label);
    const skillEvidence = matchedSkills.filter((skill) =>
      skillPhrases(skill).some((phrase) => containsPhrase(requirement, phrase) || containsPhrase(phrase, requirement))
    ).map((skill) => 'Skill: ' + skill);
    const bulletEvidence = experienceEvidence.filter((item) => item.matchedRequirements.includes(requirement))
      .slice(0, 3).map((item) => item.text);
    const evidence = [...directEvidence, ...skillEvidence, ...bulletEvidence];
    const unknownRequirement = /\b(?:work authorization|authorized to work|right to work|visa sponsorship|security clearance|citizenship|background check|drug test|eligible to work)\b/i.test(requirement);
    const yearsResult = experienceRequirementStatus(parsed, profile, requirement);
    const educationStatus = educationRequirementStatus(parsed, profile, requirement);
    const certificationStatus = group.category === 'certification' || group.category === 'required'
      ? (/certification|license|certified|certificate/i.test(requirement)
        ? (containsPhrase(normalizedCertifications, requirement) || certNames.has(normalizeSearchText(requirement))
          ? 'supported' : 'not_supported')
        : undefined)
      : undefined;
    const degreeStatus = educationStatus ?? undefined;
    const status: TailoringRequirementCoverage['status'] = unknownRequirement
      ? 'unknown'
      : yearsResult?.status ?? degreeStatus ?? certificationStatus ?? (evidence.length ? 'supported' : 'not_supported');
    const statusEvidence = yearsResult?.evidence ?? [];
    const evidenceLinks = status === 'supported' ? structuredEntries.filter((entry) => {
      const text = [entry.title ?? '', entry.organization ?? '', entry.sourceText, entry.value].filter(Boolean).join(' ');
      if (entry.entryType === 'experience' || !text.trim()) return false;
      if (group.category === 'skill') return entry.entryType === 'skill' &&
        skillPhrases(entry.sourceText).some((phrase) => containsPhrase(requirement, phrase) || containsPhrase(phrase, requirement));
      return containsPhrase(text, requirement) || matchesRequirementPhrase(text, requirement) ||
        experienceEvidence.some((item) => item.sourceEntryId === entry.id && item.matchedRequirements.includes(requirement));
    }).slice(0, 12).map((entry) => ({
      evidenceId: entry.id,
      section: entry.section,
      bullet: entry.sourceText,
      sourceHash: entry.evidenceHash
    })) : [];
    result.push({ requirement, category: group.category, supported: status === 'supported', status, evidence: [...evidence, ...statusEvidence], evidenceLinks });
  }
  return result.slice(0, 120);
}

function buildContent(job: TailoringJob, profile: ExtractedResumeProfile, intensity: 'standard' | 'extreme'): { content: TailoredResumeContent; analysis: TailoringAnalysis } {
  profile = normalizeStructuredResumeProfile(profile);
  const structuredEntries = buildStructuredResumeEntries(profile);
  const sourceIds = new Map(structuredEntries.filter((entry) => entry.entryType === 'experience_bullet')
    .map((entry) => [normalizeSearchText(entry.sourceText.replace(/^\s*[•●▪◦*-]\s+/, '')), entry.id]));
  const jobText = [job.title, job.descriptionText ?? ''].join('\n');
  const parsedJob = parseJobContent(job.descriptionText, { title: job.title });
  const requirements: ParsedJobRequirements = parsedJob;
  const requiredText = [
    ...requirements.required, ...requirements.experience,
    ...requirements.education, ...requirements.certifications, ...requirements.skills
  ].join('\n');
  const preferredText = requirements.preferred.join('\n');
  const skills = splitSkills(profile.skills);
  const jobTokens = new Set(meaningfulTokens(jobText));
  const skillScore = (skill: string): number => {
    const phrases = skillPhrases(skill);
    if (phraseMatchesAny(jobText, phrases)) return 1;
    const overlap = phrases.map((phrase) => {
      const tokens = [...new Set(meaningfulTokens(phrase))];
      if (!tokens.length) return 0;
      const matched = tokens.filter((token) => jobTokens.has(token));
      if (tokens.length > 1 && matched.length < 2) return 0;
      return matched.length / tokens.length;
    });
    return Math.max(0, ...overlap);
  };
  const requiredMatch = (skill: string) => phraseMatchesAny(requiredText, skillPhrases(skill));
  const preferredMatch = (skill: string) => phraseMatchesAny(preferredText, skillPhrases(skill));
  const matchThreshold = intensity === 'extreme' ? 0.45 : 0.72;
  const rankedSkills = skills.filter((skill) => skillScore(skill) >= matchThreshold)
    .sort((left, right) =>
      Number(requiredMatch(right)) - Number(requiredMatch(left)) ||
      Number(preferredMatch(right)) - Number(preferredMatch(left)) ||
      skillScore(right) - skillScore(left)
    );
  const totalExperienceBullets = (profile.experience.match(/^\s*[•●▪◦*-]\s+.+$/gm) ?? []).length;
  const totalChangeBudget = Math.floor((skills.length + totalExperienceBullets) * 0.2);
  const skillMoveLimit = Math.min(Math.floor(skills.length * 0.2), totalChangeBudget);
  const promotedSkills = rankedSkills.filter((skill, index) => skills.indexOf(skill) !== index).slice(0, skillMoveLimit);
  const promotedSet = new Set(promotedSkills);
  const orderedSkills = [...promotedSkills, ...skills.filter((skill) => !promotedSet.has(skill))];
  const matchedSkills = orderedSkills.filter((skill) => skillScore(skill) >= matchThreshold);
  const otherProfileSkills = orderedSkills.filter((skill) => !matchedSkills.includes(skill));
  const tailoredExperience = tailorExperienceOrder(profile.experience, requirements, sourceIds, totalChangeBudget - promotedSkills.length);
  const profileText = [
    profile.summary, profile.skills, profile.experience, profile.education,
    profile.certifications, profile.projects ?? '', profile.volunteerExperience ?? '',
    profile.awards ?? '', profile.languages ?? ''
  ].join('\n');
  const parsedTerms = [...requirements.required, ...requirements.responsibilities, ...requirements.experience, ...requirements.education, ...requirements.certifications, ...requirements.skills, ...requirements.preferred];
  const jobTermsNotFoundInProfile = [...new Set(parsedTerms)]
    .filter((term) => !containsPhrase(profileText, term) && !skills.some((skill) => skillPhrases(skill).some((phrase) => containsPhrase(term, phrase))))
    .slice(0, 20);
  const tailoredSummary = profile.summary.trim();

  const requirementCoverage = buildRequirementCoverage(parsedJob, profile, matchedSkills, tailoredExperience.evidence, structuredEntries);
  return {
    content: {
      fullName: profile.fullName,
      email: profile.email,
      phone: profile.phone,
      location: profile.location,
      targetTitle: job.title,
      targetEmployer: job.employerName,
      summary: tailoredSummary,
      skills: orderedSkills.join('\n'),
      experience: tailoredExperience.text,
      education: profile.education,
      certifications: profile.certifications,
      city: profile.city ?? '', state: profile.state ?? '', postalCode: profile.postalCode ?? '', country: profile.country ?? '',
      linkedinUrl: profile.linkedinUrl ?? '', portfolioUrl: profile.portfolioUrl ?? '', githubUrl: profile.githubUrl ?? '', otherLinks: profile.otherLinks ?? '',
      projects: profile.projects ?? '', volunteerExperience: profile.volunteerExperience ?? '', awards: profile.awards ?? '', languages: profile.languages ?? ''
    },
    analysis: {
      matchedSkills,
      otherProfileSkills,
      jobTermsNotFoundInProfile,
      experienceEvidence: tailoredExperience.evidence,
      requirementCoverage,
      evidenceGraph: requirementCoverage.map((item) => ({
        requirement: item.requirement,
        status: item.status ?? (item.supported ? 'supported' : 'not_supported'),
        evidence: item.evidenceLinks ?? []
      })),
      changeBudget: {
        limitPercent: 20,
        totalItems: skills.length + tailoredExperience.totalBulletCount,
        changedItems: promotedSkills.length + tailoredExperience.reorderedCount,
        percent: skills.length + tailoredExperience.totalBulletCount
          ? Math.round((promotedSkills.length + tailoredExperience.reorderedCount) / (skills.length + tailoredExperience.totalBulletCount) * 1000) / 10
          : 0,
        withinBudget: promotedSkills.length + tailoredExperience.reorderedCount <= Math.floor((skills.length + tailoredExperience.totalBulletCount) * 0.2),
        skillsBefore: skills.join('\n'),
        skillsAfter: orderedSkills.join('\n'),
        experienceBefore: profile.experience,
        experienceAfter: tailoredExperience.text
      },
      parserVersion: parsedJob.parserVersion,
      hasJobDescription: Boolean(job.descriptionText?.trim()),
      requirements,
      intensity
    }
  };
}

function parseRow(row: TailoringRow): ResumeTailoring {
  const snapshot = JSON.parse(row.job_snapshot_json) as { title: string; employerName: string; descriptionText?: string | null };
  const storedAnalysis = JSON.parse(row.analysis_json) as Partial<TailoringAnalysis>;
  return {
    id: row.id,
    jobId: row.job_posting_id,
    jobTitle: snapshot.title,
    employerName: snapshot.employerName,
    status: row.status,
    version: row.version,
    content: JSON.parse(row.content_json) as TailoredResumeContent,
    analysis: {
      ...storedAnalysis,
      experienceEvidence: storedAnalysis.experienceEvidence ?? [],
      requirementCoverage: storedAnalysis.requirementCoverage ?? [],
      requirements: storedAnalysis.requirements ?? parseJobRequirements(snapshot.descriptionText),
      parserVersion: storedAnalysis.parserVersion ?? parseJobContent(snapshot.descriptionText, { title: snapshot.title }).parserVersion
    } as TailoringAnalysis,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stale: { profileChanged: false, jobChanged: false, sourceSnapshotPurged: false, isStale: false }
  };
}

export function getTailoringJob(id: string): TailoringJob {
  return getJob(id);
}

export function createResumeTailoring(jobId: string, intensity: 'standard' | 'extreme' = 'standard', status: 'draft' | 'confirmed' = 'draft', template: 'ats' | 'modern' | 'compact' | 'executive' = 'modern'): ResumeTailoring {
  const job = getJob(jobId);
  const profile = getConfirmedResumeProfile();
  if (!profile) throw new ResumeTailoringError('Confirm a resume profile before tailoring it to a job.', 409);
  const client = getDatabase().sqlite;
  const profileHash = createHash('sha256').update(profileSnapshotFingerprint(profile)).digest('hex');
  const postingHash = createHash('sha256').update(JSON.stringify(job)).digest('hex');
  const cacheKey = createHash('sha256').update([profileHash, postingHash, template, intensity, 'resume-tailoring-v2'].join(':')).digest('hex');
  const now = new Date().toISOString();
  client.prepare('DELETE FROM resume_tailoring_cache WHERE profile_hash <> ?').run(profileHash);
  const cached = client.prepare('SELECT result_json FROM resume_tailoring_cache WHERE cache_key = ?').get(cacheKey) as { result_json: string } | undefined;
  let result: ReturnType<typeof buildContent>;
  let cacheHit = false;
  if (cached) {
    try {
      result = JSON.parse(cached.result_json) as ReturnType<typeof buildContent>;
      cacheHit = true;
      client.prepare('UPDATE resume_tailoring_cache SET last_used_at = ? WHERE cache_key = ?').run(now, cacheKey);
    } catch {
      result = buildContent(job, profile, intensity);
    }
  } else {
    result = buildContent(job, profile, intensity);
  }
  result.analysis.template = template;
  if (!cacheHit) {
    client.prepare('INSERT INTO resume_tailoring_cache (cache_key,profile_hash,posting_hash,template,intensity,result_json,created_at,last_used_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(cache_key) DO UPDATE SET result_json=excluded.result_json,last_used_at=excluded.last_used_at')
      .run(cacheKey, profileHash, postingHash, template, intensity, JSON.stringify(result), now, now);
    client.prepare('DELETE FROM resume_tailoring_cache WHERE cache_key NOT IN (SELECT cache_key FROM resume_tailoring_cache ORDER BY last_used_at DESC LIMIT 100)').run();
  }
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  const sourceProfile = JSON.stringify(profile);
  const jobSnapshot = JSON.stringify({
    id: job.id,
    title: job.title,
    employerName: job.employerName,
    locationText: job.locationText,
    descriptionText: job.descriptionText,
    manualUrl: job.manualUrl
  });
  client.transaction(() => {
    const contentJson = JSON.stringify(result.content);
    client.prepare(
      'INSERT INTO resume_tailorings (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, job.id, sourceProfile, jobSnapshot, contentJson, JSON.stringify(result.analysis), status, timestamp, timestamp);
    client.prepare(
      'INSERT INTO resume_tailoring_revisions (id, resume_tailoring_id, version, status, content_json, change_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)'
    ).run(randomUUID(), id, status, contentJson, status === 'confirmed' ? 'Automatically confirmed from the Auto Apply preference' : 'Generated from confirmed resume profile', timestamp);
  })();
  recordProgressEvent('resume_tailored', 'resume-tailored-job:' + jobId);
  return getResumeTailoring(id);
}

const PROFILE_STALENESS_FIELDS = [
  'fullName', 'email', 'phone', 'location', 'summary', 'skills', 'experience',
  'education', 'certifications', 'city', 'state', 'postalCode', 'country',
  'linkedinUrl', 'portfolioUrl', 'githubUrl', 'otherLinks', 'projects',
  'volunteerExperience', 'awards', 'languages'
] as const;

function profileSnapshotFingerprint(profile: ExtractedResumeProfile): string {
  const value = profile as unknown as Record<string, unknown>;
  return JSON.stringify(PROFILE_STALENESS_FIELDS.map((field) => [field, String(value[field] ?? '')]));
}

function attachStaleness(record: ResumeTailoring, row: TailoringRow): ResumeTailoring {
  const originalProfile = JSON.parse(row.source_profile_json) as Partial<ExtractedResumeProfile>;
  const sourceSnapshotPurged = !originalProfile.fullName;
  const currentProfile = getConfirmedResumeProfile();
  const profileChanged = sourceSnapshotPurged || !currentProfile ||
    profileSnapshotFingerprint(originalProfile as ExtractedResumeProfile) !== profileSnapshotFingerprint(currentProfile);
  let jobChanged = false;
  try {
    const originalJob = JSON.parse(row.job_snapshot_json) as TailoringJob;
    const currentJob = getJob(row.job_posting_id);
    jobChanged = originalJob.title !== currentJob.title ||
      originalJob.employerName !== currentJob.employerName ||
      normalizeJobDescription(originalJob.descriptionText) !== normalizeJobDescription(currentJob.descriptionText) ||
      (originalJob.locationText ?? '') !== (currentJob.locationText ?? '') ||
      (originalJob.manualUrl ?? '') !== (currentJob.manualUrl ?? '');
  } catch {
    jobChanged = true;
  }
  return { ...record, stale: { profileChanged, jobChanged, sourceSnapshotPurged, isStale: profileChanged || jobChanged } };
}

export function listResumeTailorings(jobId: string): ResumeTailoring[] {
  const rows = getDatabase().sqlite.prepare(
    TAILORING_SELECT + ' WHERE r.job_posting_id = ? ORDER BY r.created_at DESC LIMIT 20'
  ).all(jobId) as TailoringRow[];
  return rows.map((row) => attachStaleness(parseRow(row), row));
}

export function getResumeTailoring(id: string): ResumeTailoring {
  const row = getDatabase().sqlite.prepare(TAILORING_SELECT + ' WHERE r.id = ?').get(id) as TailoringRow | undefined;
  if (!row) throw new ResumeTailoringError('Tailored resume not found.', 404);
  return attachStaleness(parseRow(row), row);
}

export function updateResumeTailoring(
  id: string,
  content: TailoredResumeContent,
  status: 'draft' | 'confirmed',
  expectedVersion: number,
  changeNote?: string | null
): ResumeTailoring {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  return client.transaction(() => {
    const current = client.prepare('SELECT source_profile_json, job_snapshot_json, analysis_json FROM resume_tailorings WHERE id = ?').get(id) as { source_profile_json: string; job_snapshot_json: string; analysis_json: string } | undefined;
    if (!current) throw new ResumeTailoringError('Tailored resume not found.', 404);
    const contentJson = JSON.stringify(content);
    let revision: { version: number; changed: boolean };
    try {
      revision = persistVersionedDocumentRevision(client, {
        kind: 'resume_tailoring', documentId: id, contentJson, status, expectedVersion,
        ...(changeNote === undefined ? {} : { changeNote }), timestamp
      });
    } catch (error) {
      if (error instanceof VersionedDocumentError) throw new ResumeTailoringError(error.message, error.status);
      throw error;
    }
    if (!revision.changed) return getResumeTailoring(id);
    const storedProfile = JSON.parse(current.source_profile_json) as Partial<ExtractedResumeProfile>;
    const profile = storedProfile.fullName ? storedProfile as ExtractedResumeProfile : getConfirmedResumeProfile();
    if (!profile) throw new ResumeTailoringError('A confirmed resume profile is required to recalculate coverage after purging the stored snapshot.', 409);
    const job = JSON.parse(current.job_snapshot_json) as TailoringJob;
    const priorAnalysis = JSON.parse(current.analysis_json) as Partial<TailoringAnalysis>;
    const analysisProfile: ExtractedResumeProfile = {
      ...profile, fullName: content.fullName, email: content.email, phone: content.phone, location: content.location,
      summary: content.summary, skills: content.skills, experience: content.experience, education: content.education,
      certifications: content.certifications, projects: content.projects ?? '',
      volunteerExperience: content.volunteerExperience ?? '', awards: content.awards ?? '', languages: content.languages ?? ''
    };
    const analysis = buildContent({ ...job, descriptionText: normalizeJobDescription(job.descriptionText) }, analysisProfile, priorAnalysis.intensity ?? 'standard').analysis;
    const analysisJson = JSON.stringify(analysis);
    client.prepare('UPDATE resume_tailorings SET analysis_json = ? WHERE id = ?')
      .run(analysisJson, id);
    return getResumeTailoring(id);
  })();
}

function readResumeTailoringRevision(id: string, version: number) {
  try {
    return getVersionedDocumentRevision(getDatabase().sqlite, 'resume_tailoring', id, version);
  } catch (error) {
    if (error instanceof VersionedDocumentError) {
      const message = error.status === 404 ? 'Resume revision not found.' : error.message;
      throw new ResumeTailoringError(message, error.status);
    }
    throw error;
  }
}

export function listResumeTailoringRevisions(jobId: string): ResumeTailoringRevision[] {
  return listVersionedDocumentRevisions(getDatabase().sqlite, 'resume_tailoring', jobId).map((row) => ({
    id: row.id,
    documentId: row.documentId,
    version: row.version,
    status: row.status,
    content: JSON.parse(row.contentJson) as TailoredResumeContent,
    changeNote: row.changeNote,
    createdAt: row.createdAt
  }));
}

export function getResumeTailoringRevision(id: string, version: number): ResumeTailoring {
  const tailoring = getResumeTailoring(id);
  const row = readResumeTailoringRevision(id, version);
  return { ...tailoring, status: row.status, version, content: JSON.parse(row.contentJson) as TailoredResumeContent };
}

export function restoreResumeTailoringRevision(id: string, version: number): ResumeTailoring {
  const row = readResumeTailoringRevision(id, version);
  return updateResumeTailoring(
    id,
    JSON.parse(row.contentJson) as TailoredResumeContent,
    'draft',
    getResumeTailoring(id).version,
    'Restored from version ' + version + ' as a new draft'
  );
}

export function renderTailoredResumeText(tailoring: ResumeTailoring): string {
  if (tailoring.status !== 'confirmed') throw new ResumeTailoringError('Confirm this tailored resume before downloading it.', 409);
  const content = tailoring.content;
  const sections = [
    content.fullName,
    [content.email, content.phone, content.location].filter(Boolean).join(' | '),
    [content.targetTitle, content.targetEmployer].filter(Boolean).join(' | ')
  ].filter(Boolean);
  const addSection = (heading: string, value: string) => {
    if (value.trim()) sections.push('', heading, value.trim());
  };
  addSection('PROFESSIONAL SUMMARY', content.summary);
  addSection('SKILLS', content.skills);
  addSection('WORK EXPERIENCE', content.experience);
  addSection('EDUCATION', content.education);
  addSection('CERTIFICATIONS AND LICENSES', content.certifications);
  addSection('PROJECTS AND SELECTED WORK', content.projects ?? '');
  addSection('VOLUNTEER EXPERIENCE', content.volunteerExperience ?? '');
  addSection('AWARDS AND HONORS', content.awards ?? '');
  addSection('LANGUAGES', content.languages ?? '');
  addSection('PROFESSIONAL LINKS', [content.linkedinUrl, content.portfolioUrl, content.githubUrl, content.otherLinks].filter(Boolean).join('\n'));
  return sections.join('\n').trim() + '\n';
}
