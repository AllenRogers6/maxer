import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { getConfirmedResumeProfile } from './resumes.js';
import { normalizeJobDescription, parseJobRequirements } from '#lib/job-content.js';

export interface CoverLetterContent {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  recipient: string;
  subject: string;
  greeting: string;
  opening: string;
  body: string;
  closing: string;
  signOff: string;
}

export interface CoverLetterAnalysis {
  matchedSkills: string[];
  jobTermsNotFoundInProfile: string[];
  hasJobDescription: boolean;
  hasProfileSummary: boolean;
  tone?: 'formal' | 'conversational';
  targetWords?: 250 | 300 | 350;
  wordCount?: number;
  belowTarget?: boolean;
}

export interface CoverLetterOptions {
  tone: 'formal' | 'conversational';
  targetWords: 250 | 300 | 350;
}

export interface CoverLetterRecord {
  id: string;
  jobId: string;
  jobTitle: string;
  employerName: string;
  status: 'draft' | 'confirmed';
  version: number;
  content: CoverLetterContent;
  analysis: CoverLetterAnalysis;
  createdAt: string;
  updatedAt: string;
  stale: { profileChanged: boolean; jobChanged: boolean; sourceSnapshotPurged: boolean; isStale: boolean };
}

interface CoverLetterRow {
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

export interface CoverLetterRevision {
  id: string;
  documentId: string;
  version: number;
  status: 'draft' | 'confirmed';
  content: CoverLetterContent;
  changeNote: string | null;
  createdAt: string;
}

interface CoverLetterRevisionRow {
  id: string;
  documentId: string;
  version: number;
  status: 'draft' | 'confirmed';
  content_json: string;
  change_note: string | null;
  created_at: string;
}

const COVER_LETTER_SELECT = `SELECT c.*, COALESCE((SELECT MAX(version) FROM cover_letter_revisions v WHERE v.cover_letter_id = c.id), 1) AS version FROM cover_letters c`;

interface CoverLetterJob {
  id: string;
  title: string;
  employerName: string;
  locationText: string | null;
  descriptionText: string | null;
}

export class CoverLetterError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'CoverLetterError';
  }
}

function normalize(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function includesPhrase(value: string, phrase: string): boolean {
  const haystack = ' ' + normalize(value) + ' ';
  const needle = ' ' + normalize(phrase) + ' ';
  return needle.trim().length > 0 && haystack.includes(needle);
}

function splitSkills(value: string): string[] {
  return [...new Set(value.split(/\r?\n|[,;|]/).map((item) => item.trim()).filter(Boolean))].slice(0, 80);
}

function getJob(jobId: string): CoverLetterJob {
  const row = getDatabase().sqlite.prepare(
    'SELECT id, title, employer_name AS employerName, location_text AS locationText, description_text AS descriptionText FROM job_postings WHERE id = ?'
  ).get(jobId) as CoverLetterJob | undefined;
  if (!row) throw new CoverLetterError('Job not found.', 404);
  return { ...row, descriptionText: normalizeJobDescription(row.descriptionText) };
}

function generateContent(job: CoverLetterJob, profile: ExtractedResumeProfile, options: CoverLetterOptions): { content: CoverLetterContent; analysis: CoverLetterAnalysis } {
  const posting = [job.title, job.descriptionText ?? ''].join('\n');
  const profileText = [
    profile.summary, profile.skills, profile.experience, profile.education, profile.certifications,
    profile.projects ?? '', profile.volunteerExperience ?? '', profile.awards ?? '', profile.languages ?? ''
  ].join('\n');
  const requirements = parseJobRequirements(job.descriptionText);
  const parsedRequirements = [...new Set([
    ...requirements.required, ...requirements.responsibilities, ...requirements.experience,
    ...requirements.education, ...requirements.certifications, ...requirements.skills, ...requirements.preferred
  ])];
  const equivalents: Record<string, string[]> = {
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
  const skillAliases = (skill: string) => {
    const key = normalize(skill);
    const reverse = Object.entries(equivalents).filter(([canonical, aliases]) =>
      canonical === key || aliases.some((alias) => normalize(alias) === key)
    );
    return [...new Set([skill, ...reverse.flatMap(([canonical, aliases]) => [canonical, ...aliases])])];
  };
  const skills = splitSkills(profile.skills);
  const matchedSkills = skills.filter((skill) =>
    skillAliases(skill).some((alias) => includesPhrase(posting, alias))
  );
  const missingTerms = parsedRequirements
    .filter((term) => !includesPhrase(profileText, term) &&
      !skills.some((skill) => skillAliases(skill).some((alias) => includesPhrase(term, alias))))
    .slice(0, 30);
  const requirementPhrases = parsedRequirements.filter((requirement) => includesPhrase(profileText, requirement));
  const experienceLines = profile.experience.split(/\r?\n/)
    .map((line) => line.replace(/^\s*[•●▪◦*-]\s+/, '').trim())
    .filter((line) => line.length > 24 && !/^(?:19|20)\d{2}\s*[-–—]/.test(line) &&
      !/^(?:present|current)$/i.test(line));
  const evidenceLines = experienceLines.map((line) => ({
    text: line,
    score: [...requirementPhrases, ...matchedSkills].filter((phrase) => includesPhrase(line, phrase)).length
  })).filter((item) => item.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, options.targetWords === 250 ? 2 : options.targetWords === 300 ? 3 : 4)
    .map((item) => item.text);
  const summary = profile.summary.trim();
  const skillsParagraph = matchedSkills.length
    ? (options.tone === 'formal' ? 'My relevant strengths include ' : 'I can bring strengths in ') + matchedSkills.slice(0, 5).join(', ') + '.'
    : '';
  const bodyParagraphs = [summary, ...evidenceLines, skillsParagraph].filter(Boolean);
  const topRequirements = parsedRequirements.slice(0, 2);
  const opening = matchedSkills.length
    ? (options.tone === 'formal'
      ? 'I am interested in the ' + job.title + ' position at ' + job.employerName + ' because it aligns with my background in ' + matchedSkills.slice(0, 2).join(' and ') + '.'
      : 'The ' + job.title + ' role at ' + job.employerName + ' caught my attention because it connects with my background in ' + matchedSkills.slice(0, 2).join(' and ') + '.')
    : topRequirements.length
      ? 'The ' + job.title + ' opportunity at ' + job.employerName + ' caught my attention because of its focus on ' + topRequirements.join(' and ') + '.'
      : 'I am interested in the ' + job.title + ' opportunity at ' + job.employerName + ' and would welcome consideration.';
  const namedRecipient = (job.descriptionText ?? '').match(/(?:reports to|hiring manager|contact person)\s*[:\-]\s*([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+){1,2})/u)?.[1];
  const recipient = namedRecipient ?? 'Hiring Team';
  const greeting = namedRecipient ? (options.tone === 'formal' ? 'Dear ' : 'Hello ') + namedRecipient + ',' : (options.tone === 'formal' ? 'Dear Hiring Team,' : 'Hello Hiring Team,');
  const closing = options.tone === 'formal'
    ? 'Thank you for your consideration. I would welcome the opportunity to discuss how my background relates to the position.'
    : 'Thank you for your time. I would appreciate the opportunity to discuss the role and how my experience may be relevant.';
  const wordCount = [opening, ...bodyParagraphs, closing].join(' ').trim().split(/\s+/).filter(Boolean).length;

  return {
    content: {
      fullName: profile.fullName,
      email: profile.email,
      phone: profile.phone,
      location: profile.location,
      recipient,
      subject: 'Application for ' + job.title,
      greeting,
      opening,
      body: bodyParagraphs.join('\n\n'),
      closing,
      signOff: 'Sincerely,\n' + profile.fullName
    },
    analysis: {
      matchedSkills,
      jobTermsNotFoundInProfile: missingTerms,
      hasJobDescription: Boolean(job.descriptionText?.trim()),
      hasProfileSummary: Boolean(profile.summary.trim()),
      tone: options.tone,
      targetWords: options.targetWords,
      wordCount,
      belowTarget: wordCount < options.targetWords
    }
  };
}

function parseRow(row: CoverLetterRow): CoverLetterRecord {
  const snapshot = JSON.parse(row.job_snapshot_json) as { title: string; employerName: string };
  return {
    id: row.id,
    jobId: row.job_posting_id,
    jobTitle: snapshot.title,
    employerName: snapshot.employerName,
    status: row.status,
    version: row.version,
    content: JSON.parse(row.content_json) as CoverLetterContent,
    analysis: JSON.parse(row.analysis_json) as CoverLetterAnalysis,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    stale: { profileChanged: false, jobChanged: false, sourceSnapshotPurged: false, isStale: false }
  };
}

export function getCoverLetterJob(jobId: string): CoverLetterJob {
  return getJob(jobId);
}

export function createCoverLetter(jobId: string, options: CoverLetterOptions = { tone: 'formal', targetWords: 300 }): CoverLetterRecord {
  const job = getJob(jobId);
  const profile = getConfirmedResumeProfile();
  if (!profile) throw new CoverLetterError('Confirm a resume profile before generating a cover letter.', 409);
  const generated = generateContent(job, profile, options);
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  const snapshot = JSON.stringify({ id: job.id, title: job.title, employerName: job.employerName, locationText: job.locationText, descriptionText: job.descriptionText });
  const client = getDatabase().sqlite;
  client.transaction(() => {
    const contentJson = JSON.stringify(generated.content);
    client.prepare(
      'INSERT INTO cover_letters (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(id, job.id, JSON.stringify(profile), snapshot, contentJson, JSON.stringify(generated.analysis), 'draft', timestamp, timestamp);
    client.prepare(
      'INSERT INTO cover_letter_revisions (id, cover_letter_id, version, status, content_json, change_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)'
    ).run(randomUUID(), id, 'draft', contentJson, 'Generated from confirmed resume profile', timestamp);
  })();
  return getCoverLetter(id);
}

const COVER_PROFILE_FIELDS = [
  'fullName', 'email', 'phone', 'location', 'summary', 'skills', 'experience',
  'education', 'certifications', 'city', 'state', 'postalCode', 'country',
  'linkedinUrl', 'portfolioUrl', 'githubUrl', 'otherLinks', 'projects',
  'volunteerExperience', 'awards', 'languages'
] as const;

function coverProfileFingerprint(profile: ExtractedResumeProfile): string {
  const value = profile as unknown as Record<string, unknown>;
  return JSON.stringify(COVER_PROFILE_FIELDS.map((field) => [field, String(value[field] ?? '')]));
}

function attachCoverLetterStaleness(letter: CoverLetterRecord, row: CoverLetterRow): CoverLetterRecord {
  const originalProfile = JSON.parse(row.source_profile_json) as Partial<ExtractedResumeProfile>;
  const sourceSnapshotPurged = !originalProfile.fullName;
  const currentProfile = getConfirmedResumeProfile();
  const profileChanged = sourceSnapshotPurged || !currentProfile ||
    coverProfileFingerprint(originalProfile as ExtractedResumeProfile) !== coverProfileFingerprint(currentProfile);
  const snapshot = JSON.parse(row.job_snapshot_json) as {
    title: string; employerName: string; locationText?: string | null; descriptionText?: string | null;
  };
  let jobChanged = false;
  try {
    const currentJob = getJob(row.job_posting_id);
    jobChanged = snapshot.title !== currentJob.title ||
      snapshot.employerName !== currentJob.employerName ||
      (snapshot.locationText ?? '') !== (currentJob.locationText ?? '') ||
      normalizeJobDescription(snapshot.descriptionText) !== normalizeJobDescription(currentJob.descriptionText);
  } catch {
    jobChanged = true;
  }
  return { ...letter, stale: { profileChanged, jobChanged, sourceSnapshotPurged, isStale: profileChanged || jobChanged } };
}

export function listCoverLetters(jobId: string): CoverLetterRecord[] {
  const rows = getDatabase().sqlite.prepare(
    COVER_LETTER_SELECT + ' WHERE c.job_posting_id = ? ORDER BY c.created_at DESC LIMIT 20'
  ).all(jobId) as CoverLetterRow[];
  return rows.map((row) => attachCoverLetterStaleness(parseRow(row), row));
}

export function getCoverLetter(id: string): CoverLetterRecord {
  const row = getDatabase().sqlite.prepare(COVER_LETTER_SELECT + ' WHERE c.id = ?').get(id) as CoverLetterRow | undefined;
  if (!row) throw new CoverLetterError('Cover letter not found.', 404);
  return attachCoverLetterStaleness(parseRow(row), row);
}

export function updateCoverLetter(
  id: string,
  content: CoverLetterContent,
  status: 'draft' | 'confirmed',
  expectedVersion: number,
  changeNote?: string | null
): CoverLetterRecord {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  return client.transaction(() => {
    const current = client.prepare('SELECT content_json, status FROM cover_letters WHERE id = ?').get(id) as { content_json: string; status: string } | undefined;
    if (!current) throw new CoverLetterError('Cover letter not found.', 404);
    const sourceProfile = client.prepare('SELECT source_profile_json FROM cover_letters WHERE id = ?').get(id) as { source_profile_json: string };
    if (sourceProfile.source_profile_json === '{}') {
      const profile = getConfirmedResumeProfile();
      if (!profile) throw new CoverLetterError('A confirmed resume profile is required to update this letter after purging its source snapshot.', 409);
    }
    const versionRow = client.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM cover_letter_revisions WHERE cover_letter_id = ?').get(id) as { version: number };
    if (versionRow.version !== expectedVersion) throw new CoverLetterError('This cover letter changed in another tab. Reload the latest version before saving.', 409);
    const contentJson = JSON.stringify(content);
    if (current.content_json === contentJson && current.status === status) return getCoverLetter(id);
    const version = versionRow.version + 1;
    const note = changeNote?.trim().slice(0, 200) || (status === 'confirmed' ? 'Confirmed after review' : 'Saved draft changes');
    client.prepare(
      'INSERT INTO cover_letter_revisions (id, cover_letter_id, version, status, content_json, change_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(randomUUID(), id, version, status, contentJson, note, timestamp);
    client.prepare('UPDATE cover_letters SET content_json = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(contentJson, status, timestamp, id);
    return getCoverLetter(id);
  })();
}

export function listCoverLetterRevisions(jobId: string): CoverLetterRevision[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT v.id, v.cover_letter_id AS documentId, v.version, v.status, v.content_json, v.change_note, v.created_at FROM cover_letter_revisions v JOIN cover_letters c ON c.id = v.cover_letter_id WHERE c.job_posting_id = ? ORDER BY v.created_at DESC, v.version DESC LIMIT 100'
  ).all(jobId) as CoverLetterRevisionRow[];
  return rows.map((row) => ({
    id: row.id,
    documentId: row.documentId,
    version: row.version,
    status: row.status,
    content: JSON.parse(row.content_json) as CoverLetterContent,
    changeNote: row.change_note,
    createdAt: row.created_at
  }));
}

export function getCoverLetterRevision(id: string, version: number): CoverLetterRecord {
  const letter = getCoverLetter(id);
  const row = getDatabase().sqlite.prepare(
    'SELECT status, content_json FROM cover_letter_revisions WHERE cover_letter_id = ? AND version = ?'
  ).get(id, version) as { status: 'draft' | 'confirmed'; content_json: string } | undefined;
  if (!row) throw new CoverLetterError('Cover-letter revision not found.', 404);
  return { ...letter, status: row.status, version, content: JSON.parse(row.content_json) as CoverLetterContent };
}

export function restoreCoverLetterRevision(id: string, version: number): CoverLetterRecord {
  const row = getDatabase().sqlite.prepare(
    'SELECT content_json FROM cover_letter_revisions WHERE cover_letter_id = ? AND version = ?'
  ).get(id, version) as { content_json: string } | undefined;
  if (!row) throw new CoverLetterError('Cover-letter revision not found.', 404);
  return updateCoverLetter(
    id,
    JSON.parse(row.content_json) as CoverLetterContent,
    'draft',
    getCoverLetter(id).version,
    'Restored from version ' + version + ' as a new draft'
  );
}

export function renderCoverLetterText(letter: CoverLetterRecord): string {
  if (letter.status !== 'confirmed') throw new CoverLetterError('Confirm this cover letter before downloading it.', 409);
  const content = letter.content;
  const contact = [content.email, content.phone, content.location].filter(Boolean).join(' | ');
  return [
    content.fullName, contact, '', content.recipient, '', content.subject, '',
    content.greeting, '', content.opening, '', content.body, '', content.closing, '', content.signOff
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
}
