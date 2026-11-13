import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { getConfirmedResumeProfile } from './resumes.js';
import { normalizeJobDescription, parseJobRequirements, type ParsedJobRequirements } from '#lib/job-content.js';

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
  relevanceScore: number;
  matchedRequirements: string[];
  priority: number;
}

export interface TailoringRequirementCoverage {
  requirement: string;
  category: 'required' | 'responsibility' | 'experience' | 'education' | 'certification' | 'skill' | 'preferred';
  supported: boolean;
  evidence: string[];
}

export interface TailoringAnalysis {
  matchedSkills: string[];
  otherProfileSkills: string[];
  jobTermsNotFoundInProfile: string[];
  experienceEvidence: TailoringExperienceEvidence[];
  requirementCoverage: TailoringRequirementCoverage[];
  hasJobDescription: boolean;
  requirements: ParsedJobRequirements;
  intensity?: 'standard' | 'extreme';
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

const JOB_TERM_CATALOGUE = [
  'customer service', 'customer support', 'client support', 'communication', 'written communication',
  'verbal communication', 'problem solving', 'troubleshooting', 'time management', 'attention to detail',
  'data entry', 'Microsoft Excel', 'Microsoft Word', 'Microsoft Outlook', 'Microsoft 365',
  'Google Workspace', 'Google Sheets', 'scheduling', 'calendar management', 'cash handling',
  'point of sale', 'POS', 'inventory management', 'order processing', 'order fulfillment',
  'record keeping', 'documentation', 'teamwork', 'leadership', 'conflict resolution',
  'CRM', 'Salesforce', 'Zendesk', 'ServiceNow', 'Jira', 'Slack', 'Microsoft Teams',
  'bookkeeping', 'billing', 'payroll', 'warehouse operations', 'forklift operation',
  'SQL', 'Python', 'JavaScript', 'TypeScript', 'React', 'Java', 'C++', 'Go',
  'Linux', 'Git', 'Docker', 'Kubernetes', 'AWS', 'Azure', 'Google Cloud',
  'REST API', 'CI/CD', 'networking', 'cybersecurity', 'incident response',
  'SIEM', 'identity and access management', 'project management', 'quality assurance',
  'HIPAA', 'OSHA', 'CPR', 'First Aid', 'CDL'
] as const;

const SKILL_EQUIVALENTS: Record<string, string[]> = {
  'customer service': ['customer support', 'client service', 'client support', 'guest services'],
  'microsoft excel': ['excel', 'spreadsheets', 'spreadsheet software'],
  'scheduling': ['appointment scheduling', 'calendar management', 'staff scheduling'],
  'point of sale': ['pos', 'point-of-sale', 'cash register', 'payment processing'],
  'data entry': ['data processing', 'record entry', 'database updates'],
  'troubleshooting': ['issue resolution', 'technical support', 'problem solving'],
  'inventory management': ['stock control', 'inventory control', 'stock management'],
  'order processing': ['order fulfillment', 'order management'],
  'communication': ['written communication', 'verbal communication', 'customer communication'],
  'project management': ['project coordination', 'project planning']
};

function normalizeSearchText(value: string): string {
  return value.normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function containsPhrase(haystack: string, phrase: string): boolean {
  const normalizedHaystack = ' ' + normalizeSearchText(haystack) + ' ';
  const normalizedPhrase = ' ' + normalizeSearchText(phrase) + ' ';
  return normalizedPhrase.trim().length > 0 && normalizedHaystack.includes(normalizedPhrase);
}

function splitSkills(value: string): string[] {
  return [...new Set(value.split(/\r?\n|[,;|]/).map((item) => item.trim()).filter(Boolean))].slice(0, 80);
}

function getJob(id: string): TailoringJob {
  const row = getDatabase().sqlite.prepare(
    'SELECT id, title, employer_name AS employerName, location_text AS locationText, description_text AS descriptionText, manual_url AS manualUrl FROM job_postings WHERE id = ?'
  ).get(id) as TailoringJob | undefined;
  if (!row) throw new ResumeTailoringError('Job not found.', 404);
  return { ...row, descriptionText: normalizeJobDescription(row.descriptionText) };
}

function skillPhrases(skill: string): string[] {
  const normalized = normalizeSearchText(skill);
  const aliases = SKILL_EQUIVALENTS[normalized] ?? [];
  return [skill, ...aliases];
}

function phraseMatchesAny(text: string, phrases: string[]): boolean {
  return phrases.some((phrase) => containsPhrase(text, phrase));
}

type RequirementSignal = { text: string; weight: number };

function scoreExperienceLine(value: string, signals: RequirementSignal[]): { score: number; matched: string[] } {
  const tokens = new Set(normalizeSearchText(value).split(' ').filter((token) => token.length > 2));
  const matched: string[] = [];
  let score = 0;
  for (const signal of signals) {
    const phraseTokens = normalizeSearchText(signal.text).split(' ').filter((token) => token.length > 2);
    if (!phraseTokens.length) continue;
    const overlap = phraseTokens.filter((token) => tokens.has(token)).length / phraseTokens.length;
    const exact = containsPhrase(value, signal.text);
    if (exact || overlap >= 0.6) {
      matched.push(signal.text);
      score += signal.weight * (exact ? 1 : overlap);
    }
  }
  return { score, matched: [...new Set(matched)].slice(0, 8) };
}

function tailorExperienceOrder(experience: string, requirements: ParsedJobRequirements): {
  text: string;
  evidence: TailoringExperienceEvidence[];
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
  let bulletRun: Array<{ originalIndex: number; prefix: string; text: string; score: number; matched: string[] }> = [];
  const flush = () => {
    if (!bulletRun.length) return;
    const ranked = bulletRun.map((item) => ({ ...item })).sort((left, right) =>
      right.score - left.score || left.originalIndex - right.originalIndex
    );
    for (const item of ranked) output.push(item.prefix + item.text);
    for (const item of ranked) evidence.push({
      text: item.text,
      relevanceScore: Math.round(item.score * 100) / 100,
      matchedRequirements: item.matched,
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
    const text = bullet[2]!.trim();
    const scored = scoreExperienceLine(text, signals);
    bulletRun.push({ originalIndex, prefix: bullet[1]!, text, score: scored.score, matched: scored.matched });
  });
  flush();
  return { text: output.join('\n'), evidence: evidence.slice(0, 80) };
}

function buildRequirementCoverage(
  requirements: ParsedJobRequirements,
  profile: ExtractedResumeProfile,
  matchedSkills: string[],
  experienceEvidence: TailoringExperienceEvidence[]
): TailoringRequirementCoverage[] {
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
    { values: requirements.preferred, category: 'preferred' }
  ];
  const result: TailoringRequirementCoverage[] = [];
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
    result.push({ requirement, category: group.category, supported: evidence.length > 0, evidence });
  }
  return result.slice(0, 120);
}

function buildContent(job: TailoringJob, profile: ExtractedResumeProfile, intensity: 'standard' | 'extreme'): { content: TailoredResumeContent; analysis: TailoringAnalysis } {
  const jobText = [job.title, job.descriptionText ?? ''].join('\n');
  const requirements = parseJobRequirements(job.descriptionText);
  const requiredText = [
    ...requirements.required, ...requirements.experience,
    ...requirements.education, ...requirements.certifications, ...requirements.skills
  ].join('\n');
  const preferredText = requirements.preferred.join('\n');
  const skills = splitSkills(profile.skills);
  const jobTokens = new Set(normalizeSearchText(jobText).split(' ').filter((token) => token.length > 2));
  const skillScore = (skill: string): number => {
    const phrases = skillPhrases(skill);
    if (phraseMatchesAny(jobText, phrases)) return 1;
    const overlap = phrases.map((phrase) => {
      const tokens = normalizeSearchText(phrase).split(' ').filter((token) => token.length > 2);
      return tokens.length ? tokens.filter((token) => jobTokens.has(token)).length / tokens.length : 0;
    });
    return Math.max(0, ...overlap);
  };
  const requiredMatch = (skill: string) => phraseMatchesAny(requiredText, skillPhrases(skill));
  const preferredMatch = (skill: string) => phraseMatchesAny(preferredText, skillPhrases(skill));
  const matchThreshold = intensity === 'extreme' ? 0.35 : 0.65;
  const matchedSkills = skills.filter((skill) => skillScore(skill) >= matchThreshold)
    .sort((left, right) =>
      Number(requiredMatch(right)) - Number(requiredMatch(left)) ||
      Number(preferredMatch(right)) - Number(preferredMatch(left)) ||
      skillScore(right) - skillScore(left)
    );
  const otherProfileSkills = skills.filter((skill) => !matchedSkills.includes(skill));
  const tailoredExperience = tailorExperienceOrder(profile.experience, requirements);
  const profileText = [
    profile.summary, profile.skills, profile.experience, profile.education,
    profile.certifications, profile.projects ?? '', profile.volunteerExperience ?? '',
    profile.awards ?? '', profile.languages ?? ''
  ].join('\n');
  const jobTermsNotFoundInProfile = JOB_TERM_CATALOGUE
    .filter((term) => containsPhrase(jobText, term) && !containsPhrase(profileText, term))
    .slice(0, 20);
  const summary = profile.summary.trim();
  const tailoredSummary = summary && matchedSkills.length
    ? summary + '\n\nRelevant confirmed skills for this role: ' + matchedSkills.slice(0, intensity === 'extreme' ? 10 : 6).join(', ') + '.'
    : summary;

  return {
    content: {
      fullName: profile.fullName,
      email: profile.email,
      phone: profile.phone,
      location: profile.location,
      targetTitle: job.title,
      targetEmployer: job.employerName,
      summary: tailoredSummary,
      skills: [...matchedSkills, ...otherProfileSkills].join('\n'),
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
      requirementCoverage: buildRequirementCoverage(requirements, profile, matchedSkills, tailoredExperience.evidence),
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
      requirements: storedAnalysis.requirements ?? parseJobRequirements(snapshot.descriptionText)
    } as TailoringAnalysis,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function getTailoringJob(id: string): TailoringJob {
  return getJob(id);
}

export function createResumeTailoring(jobId: string, intensity: 'standard' | 'extreme' = 'standard'): ResumeTailoring {
  const job = getJob(jobId);
  const profile = getConfirmedResumeProfile();
  if (!profile) throw new ResumeTailoringError('Confirm a resume profile before tailoring it to a job.', 409);
  const result = buildContent(job, profile, intensity);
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
  const client = getDatabase().sqlite;
  client.transaction(() => {
    const contentJson = JSON.stringify(result.content);
    client.prepare(
      'INSERT INTO resume_tailorings (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, job.id, sourceProfile, jobSnapshot, contentJson, JSON.stringify(result.analysis), 'draft', timestamp, timestamp);
    client.prepare(
      'INSERT INTO resume_tailoring_revisions (id, resume_tailoring_id, version, status, content_json, change_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)'
    ).run(randomUUID(), id, 'draft', contentJson, 'Generated from confirmed resume profile', timestamp);
  })();
  return getResumeTailoring(id);
}

export function listResumeTailorings(jobId: string): ResumeTailoring[] {
  const rows = getDatabase().sqlite.prepare(
    TAILORING_SELECT + ' WHERE r.job_posting_id = ? ORDER BY r.created_at DESC LIMIT 20'
  ).all(jobId) as TailoringRow[];
  return rows.map(parseRow);
}

export function getResumeTailoring(id: string): ResumeTailoring {
  const row = getDatabase().sqlite.prepare(TAILORING_SELECT + ' WHERE r.id = ?').get(id) as TailoringRow | undefined;
  if (!row) throw new ResumeTailoringError('Tailored resume not found.', 404);
  return parseRow(row);
}

export function updateResumeTailoring(
  id: string,
  content: TailoredResumeContent,
  status: 'draft' | 'confirmed',
  changeNote?: string | null
): ResumeTailoring {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  return client.transaction(() => {
    const current = client.prepare('SELECT content_json, status FROM resume_tailorings WHERE id = ?').get(id) as { content_json: string; status: string } | undefined;
    if (!current) throw new ResumeTailoringError('Tailored resume not found.', 404);
    const contentJson = JSON.stringify(content);
    if (current.content_json === contentJson && current.status === status) return getResumeTailoring(id);
    const versionRow = client.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM resume_tailoring_revisions WHERE resume_tailoring_id = ?').get(id) as { version: number };
    const version = versionRow.version + 1;
    const note = changeNote?.trim().slice(0, 200) || (status === 'confirmed' ? 'Confirmed after review' : 'Saved draft changes');
    client.prepare(
      'INSERT INTO resume_tailoring_revisions (id, resume_tailoring_id, version, status, content_json, change_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(randomUUID(), id, version, status, contentJson, note, timestamp);
    client.prepare('UPDATE resume_tailorings SET content_json = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(contentJson, status, timestamp, id);
    return getResumeTailoring(id);
  })();
}

export function listResumeTailoringRevisions(jobId: string): ResumeTailoringRevision[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT v.id, v.resume_tailoring_id AS documentId, v.version, v.status, v.content_json, v.change_note, v.created_at FROM resume_tailoring_revisions v JOIN resume_tailorings r ON r.id = v.resume_tailoring_id WHERE r.job_posting_id = ? ORDER BY v.created_at DESC, v.version DESC LIMIT 100'
  ).all(jobId) as ResumeTailoringRevisionRow[];
  return rows.map((row) => ({
    id: row.id,
    documentId: row.documentId,
    version: row.version,
    status: row.status,
    content: JSON.parse(row.content_json) as TailoredResumeContent,
    changeNote: row.change_note,
    createdAt: row.created_at
  }));
}

export function getResumeTailoringRevision(id: string, version: number): ResumeTailoring {
  const tailoring = getResumeTailoring(id);
  const row = getDatabase().sqlite.prepare(
    'SELECT status, content_json FROM resume_tailoring_revisions WHERE resume_tailoring_id = ? AND version = ?'
  ).get(id, version) as { status: 'draft' | 'confirmed'; content_json: string } | undefined;
  if (!row) throw new ResumeTailoringError('Resume revision not found.', 404);
  return { ...tailoring, status: row.status, version, content: JSON.parse(row.content_json) as TailoredResumeContent };
}

export function restoreResumeTailoringRevision(id: string, version: number): ResumeTailoring {
  const row = getDatabase().sqlite.prepare(
    'SELECT content_json FROM resume_tailoring_revisions WHERE resume_tailoring_id = ? AND version = ?'
  ).get(id, version) as { content_json: string } | undefined;
  if (!row) throw new ResumeTailoringError('Resume revision not found.', 404);
  return updateResumeTailoring(
    id,
    JSON.parse(row.content_json) as TailoredResumeContent,
    'draft',
    'Restored from version ' + version + ' as a new draft'
  );
}

export function renderTailoredResumeText(tailoring: ResumeTailoring): string {
  if (tailoring.status !== 'confirmed') {
    throw new ResumeTailoringError('Confirm this tailored resume before downloading it.', 409);
  }
  const content = tailoring.content;
  const sections = [
    content.fullName,
    [content.email, content.phone, content.location].filter(Boolean).join(' | '),
    '',
    content.targetTitle + ' | ' + content.targetEmployer,
    '',
    'PROFESSIONAL SUMMARY',
    content.summary,
    '',
    'SKILLS',
    content.skills,
    '',
    'WORK EXPERIENCE',
    content.experience,
    '',
    'EDUCATION',
    content.education,
    '',
    'CERTIFICATIONS AND LICENSES',
    content.certifications,
    'PROJECTS AND SELECTED WORK',
    content.projects ?? '',
    'VOLUNTEER EXPERIENCE',
    content.volunteerExperience ?? '',
    'AWARDS AND HONORS',
    content.awards ?? '',
    'LANGUAGES',
    content.languages ?? '',
    'PROFESSIONAL LINKS',
    [content.linkedinUrl, content.portfolioUrl, content.githubUrl, content.otherLinks].filter(Boolean).join('\n')
  ];
  return sections.join('\n').trim() + '\n';
}
