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
}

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
  getDatabase().sqlite.prepare(
    'INSERT INTO cover_letters (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, job.id, JSON.stringify(profile), snapshot, JSON.stringify(generated.content), JSON.stringify(generated.analysis), 'draft', timestamp, timestamp);
  return getCoverLetter(id);
}

export function listCoverLetters(jobId: string): CoverLetterRecord[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT * FROM cover_letters WHERE job_posting_id = ? ORDER BY created_at DESC LIMIT 20'
  ).all(jobId) as CoverLetterRow[];
  return rows.map(parseRow);
}

export function getCoverLetter(id: string): CoverLetterRecord {
  const row = getDatabase().sqlite.prepare('SELECT * FROM cover_letters WHERE id = ?').get(id) as CoverLetterRow | undefined;
  if (!row) throw new CoverLetterError('Cover letter not found.', 404);
  return parseRow(row);
}

export function updateCoverLetter(id: string, content: CoverLetterContent, status: 'draft' | 'confirmed'): CoverLetterRecord {
  const timestamp = new Date().toISOString();
  const result = getDatabase().sqlite.prepare(
    'UPDATE cover_letters SET content_json = ?, status = ?, updated_at = ? WHERE id = ?'
  ).run(JSON.stringify(content), status, timestamp, id);
  if (result.changes !== 1) throw new CoverLetterError('Cover letter not found.', 404);
  return getCoverLetter(id);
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
