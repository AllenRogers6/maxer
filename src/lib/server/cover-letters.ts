import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { getConfirmedResumeProfile } from './resumes.js';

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

const JOB_TERMS = [
  'customer service', 'customer support', 'communication', 'written communication',
  'verbal communication', 'problem solving', 'time management', 'attention to detail',
  'data entry', 'Microsoft Excel', 'Microsoft Word', 'Microsoft Outlook',
  'Google Workspace', 'scheduling', 'calendar management', 'cash handling',
  'point of sale', 'inventory management', 'order processing', 'record keeping',
  'documentation', 'teamwork', 'leadership', 'conflict resolution',
  'CRM', 'Salesforce', 'SQL', 'Python', 'JavaScript', 'project management'
] as const;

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
  return row;
}

function generateContent(job: CoverLetterJob, profile: ExtractedResumeProfile): { content: CoverLetterContent; analysis: CoverLetterAnalysis } {
  const posting = [job.title, job.descriptionText ?? ''].join('\n');
  const profileText = [profile.summary, profile.skills, profile.experience, profile.education, profile.certifications].join('\n');
  const matchedSkills = splitSkills(profile.skills).filter((skill) => includesPhrase(posting, skill));
  const missingTerms = JOB_TERMS.filter((term) => includesPhrase(posting, term) && !includesPhrase(profileText, term)).slice(0, 20);
  const paragraphs = [
    profile.summary.trim(),
    matchedSkills.length
      ? 'The skills in my confirmed profile that most closely align with this position include ' + matchedSkills.join(', ') + '.'
      : ''
  ].filter(Boolean);

  return {
    content: {
      fullName: profile.fullName,
      email: profile.email,
      phone: profile.phone,
      location: profile.location,
      recipient: 'Hiring Manager',
      subject: 'Application for ' + job.title,
      greeting: 'Dear Hiring Manager,',
      opening: 'I am writing to apply for the ' + job.title + ' position at ' + job.employerName + '.',
      body: paragraphs.join('\n\n'),
      closing: 'Thank you for your time and consideration. I would welcome the opportunity to discuss my background and fit for this position.',
      signOff: 'Sincerely,\n' + profile.fullName
    },
    analysis: {
      matchedSkills,
      jobTermsNotFoundInProfile: missingTerms,
      hasJobDescription: Boolean(job.descriptionText?.trim()),
      hasProfileSummary: Boolean(profile.summary.trim())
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
    updatedAt: row.updated_at
  };
}

export function getCoverLetterJob(jobId: string): CoverLetterJob {
  return getJob(jobId);
}

export function createCoverLetter(jobId: string): CoverLetterRecord {
  const job = getJob(jobId);
  const profile = getConfirmedResumeProfile();
  if (!profile) throw new CoverLetterError('Confirm a resume profile before generating a cover letter.', 409);
  const generated = generateContent(job, profile);
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  const snapshot = JSON.stringify({ id: job.id, title: job.title, employerName: job.employerName, descriptionText: job.descriptionText });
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

export function listCoverLetters(jobId: string): CoverLetterRecord[] {
  const rows = getDatabase().sqlite.prepare(
    COVER_LETTER_SELECT + ' WHERE c.job_posting_id = ? ORDER BY c.created_at DESC LIMIT 20'
  ).all(jobId) as CoverLetterRow[];
  return rows.map(parseRow);
}

export function getCoverLetter(id: string): CoverLetterRecord {
  const row = getDatabase().sqlite.prepare(COVER_LETTER_SELECT + ' WHERE c.id = ?').get(id) as CoverLetterRow | undefined;
  if (!row) throw new CoverLetterError('Cover letter not found.', 404);
  return parseRow(row);
}

export function updateCoverLetter(
  id: string,
  content: CoverLetterContent,
  status: 'draft' | 'confirmed',
  changeNote?: string | null
): CoverLetterRecord {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  return client.transaction(() => {
    const current = client.prepare('SELECT content_json, status FROM cover_letters WHERE id = ?').get(id) as { content_json: string; status: string } | undefined;
    if (!current) throw new CoverLetterError('Cover letter not found.', 404);
    const contentJson = JSON.stringify(content);
    if (current.content_json === contentJson && current.status === status) return getCoverLetter(id);
    const versionRow = client.prepare('SELECT COALESCE(MAX(version), 0) AS version FROM cover_letter_revisions WHERE cover_letter_id = ?').get(id) as { version: number };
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
