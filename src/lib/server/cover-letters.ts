import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { getVersionedDocumentRevision, listVersionedDocumentRevisions, persistVersionedDocumentRevision, VersionedDocumentError } from './versioned-documents.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { getConfirmedResumeProfile } from './resumes.js';
import { normalizeJobDescription, parseJobRequirements } from '#lib/job-content.js';
import { containsMatchingPhrase as includesPhrase, findMissingRequirementTerms, matchProfileSkills, rankRequirementEvidence } from './resume-matching.js';
import { buildStructuredResumeEntries, normalizeStructuredResumeProfile } from './structured-resume.js';
import { recordProgressEvent } from './gamification.js';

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

interface CoverLetterAnalysis {
  matchedSkills: string[];
  jobTermsNotFoundInProfile: string[];
  hasJobDescription: boolean;
  hasProfileSummary: boolean;
  tone?: 'formal' | 'conversational';
  targetWords?: 250 | 300 | 350;
  wordCount?: number;
  belowTarget?: boolean;
  priorityRequirements?: string[];
  evidenceParagraphs?: string[];
  evidenceMap?: Array<{ requirement: string; evidence: string; source: string; sourceEntryId?: string }>;
  availableEvidence?: Array<{ id: string; requirement: string; evidence: string; source: string }>;
  selectedEvidenceIds?: string[];
}

export interface CoverLetterOptions {
  tone: 'formal' | 'conversational';
  targetWords: 250 | 300 | 350;
  evidenceEntryIds?: string[];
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

function getJob(jobId: string): CoverLetterJob {
  const row = getDatabase().sqlite.prepare(
    'SELECT id, title, employer_name AS employerName, location_text AS locationText, description_text AS descriptionText FROM job_postings WHERE id = ?'
  ).get(jobId) as CoverLetterJob | undefined;
  if (!row) throw new CoverLetterError('Job not found.', 404);
  return { ...row, descriptionText: normalizeJobDescription(row.descriptionText) };
}

export function buildCoverLetterEvidenceParagraphs(
  evidence: ReadonlyArray<{ requirement: string; evidence: string; source: string }>
): string[] {
  return evidence.slice(0, 2).map((item, index) => {
    const source = item.source === 'education' ? 'education'
      : item.source === 'certifications' ? 'certifications'
      : item.source === 'skills' ? 'skills'
      : 'experience';
    const proof = item.evidence.trim().replace(/[.!?]+$/, '');
    return index === 0
      ? 'The clearest match for ' + item.requirement + ' is reflected in my ' + source + ': ' + proof + '.'
      : 'I can also address ' + item.requirement + ' through my ' + source + ': ' + proof + '.';
  });
}

function expandEnumeratedRequirement(value: string): string[] {
  const parts = value.split(/,\s*/);
  const last = parts[parts.length - 1] ?? '';
  if (parts.length < 3 || !/^(?:and|or)\s+/i.test(last)) return [value];
  parts[parts.length - 1] = last.replace(/^(?:and|or)\s+/i, '');
  return parts.map((part) => part.replace(/[.!?;]+$/, '').trim()).filter(Boolean);
}

function generateContent(job: CoverLetterJob, profile: ExtractedResumeProfile, options: CoverLetterOptions): { content: CoverLetterContent; analysis: CoverLetterAnalysis } {
  profile = normalizeStructuredResumeProfile(profile);
  const structuredEntries = buildStructuredResumeEntries(profile);
  const posting = [job.title, job.descriptionText ?? ''].join('\n');
  const profileText = [
    profile.summary, profile.skills, profile.experience, profile.education, profile.certifications,
    profile.projects ?? '', profile.volunteerExperience ?? '', profile.awards ?? '', profile.languages ?? ''
  ].join('\n');
  const requirements = parseJobRequirements(job.descriptionText);
  const parsedRequirements = [...new Set([
    ...requirements.required, ...requirements.responsibilities, ...requirements.experience,
    ...requirements.education, ...requirements.certifications, ...requirements.skills, ...requirements.preferred
  ].flatMap(expandEnumeratedRequirement))];
  const matchedSkills = matchProfileSkills(profile.skills, posting);
  const missingTerms = findMissingRequirementTerms(parsedRequirements, profileText, profile.skills);
  const weightedRequirements = [
    ...requirements.required.flatMap((requirementText) => expandEnumeratedRequirement(requirementText).map((expandedText) => ({ text: expandedText, weight: 5 }))),
    ...requirements.experience.flatMap((requirementText) => expandEnumeratedRequirement(requirementText).map((expandedText) => ({ text: expandedText, weight: 4 }))),
    ...requirements.responsibilities.flatMap((requirementText) => expandEnumeratedRequirement(requirementText).map((expandedText) => ({ text: expandedText, weight: 4 }))),
    ...requirements.skills.flatMap((requirementText) => expandEnumeratedRequirement(requirementText).map((expandedText) => ({ text: expandedText, weight: 3 }))),
    ...requirements.education.flatMap((requirementText) => expandEnumeratedRequirement(requirementText).map((expandedText) => ({ text: expandedText, weight: 2 }))),
    ...requirements.certifications.flatMap((requirementText) => expandEnumeratedRequirement(requirementText).map((expandedText) => ({ text: expandedText, weight: 2 }))),
    ...requirements.preferred.flatMap((requirementText) => expandEnumeratedRequirement(requirementText).map((expandedText) => ({ text: expandedText, weight: 1 })))
  ].filter((item, index, all) => all.findIndex((candidate) => includesPhrase(candidate.text, item.text) &&
    includesPhrase(item.text, candidate.text)) === index);
  const evidenceSources = structuredEntries.flatMap((entry) => {
    const source = entry.entryType === 'experience_bullet' ? 'experience'
      : entry.section === 'skills' ? 'skills'
      : entry.section === 'education' ? 'education'
      : entry.section === 'certifications' ? 'certifications'
      : entry.section === 'projects' ? 'projects'
      : entry.section === 'volunteer' ? 'volunteer'
      : null;
    if (!source || entry.entryType === 'experience') return [];
    const text = entry.entryType === 'experience_bullet'
      ? entry.sourceText.replace(/^\s*[•●▪◦*-]\s+/, '').trim()
      : entry.value;
    return text ? [{ id: entry.id, text, source }] : [];
  });
  const mappedEvidence = rankRequirementEvidence(weightedRequirements, evidenceSources);
  const availableEvidence = mappedEvidence.flatMap((item) => {
    const id = item.id;
    return id && includesPhrase(item.text, item.requirement)
      ? [{ id, requirement: item.requirement, evidence: item.text, source: item.source }]
      : [];
  }).filter((item, index, all) => all.findIndex((candidate) => candidate.id === item.id) === index)
    .slice(0, 12);
  let selectedEvidence = availableEvidence.slice(0, 2).flatMap((card) => {
    const evidence = mappedEvidence.find((item) => item.id === card.id && includesPhrase(item.text, item.requirement));
    return evidence ? [evidence] : [];
  });
  if (options.evidenceEntryIds !== undefined) {
    const ids = options.evidenceEntryIds;
    if (ids.length < 2 || ids.length > 3 || new Set(ids).size !== ids.length) {
      throw new CoverLetterError('Choose two or three different evidence cards.', 400);
    }
    const selected = ids.map((id) => mappedEvidence.find((item) => item.id === id && includesPhrase(item.text, item.requirement)));
    if (selected.some((item) => !item)) {
      throw new CoverLetterError('One or more selected evidence cards are no longer supported by the confirmed profile.', 409);
    }
    selectedEvidence = selected.filter((item): item is NonNullable<typeof item> => Boolean(item));
  }
  const priorityRequirements = selectedEvidence.map((item) => item.requirement);
  const evidenceParagraphs = buildCoverLetterEvidenceParagraphs(selectedEvidence.map((item) => ({
    requirement: item.requirement,
    evidence: item.text,
    source: item.source
  })));
  const summary = profile.summary.trim();
  const summaryIsRedundant = selectedEvidence.some((item) =>
    includesPhrase(item.text, summary) || (includesPhrase(summary, item.text) && item.text.length >= summary.length * 0.7)
  );
  const bodyParagraphs = [
    ...(summary && !summaryIsRedundant ? [summary] : []),
    ...evidenceParagraphs
  ];
  const opening = priorityRequirements.length
    ? (options.tone === 'formal'
      ? 'I am applying for the ' + job.title + ' position at ' + job.employerName + '. The posting places particular emphasis on ' + priorityRequirements.join(' and ') + ', which is what drew me to this opportunity.'
      : 'The ' + job.title + ' role at ' + job.employerName + ' caught my attention because it focuses on ' + priorityRequirements.join(' and ') + '.')
    : matchedSkills.length
      ? (options.tone === 'formal'
        ? 'I am applying for the ' + job.title + ' position at ' + job.employerName + '. My background includes ' + matchedSkills.slice(0, 2).join(' and ') + ', which are relevant to this role.'
        : 'I am interested in the ' + job.title + ' role at ' + job.employerName + '. I would bring experience with ' + matchedSkills.slice(0, 2).join(' and ') + '.')
      : 'I am interested in the ' + job.title + ' opportunity at ' + job.employerName + ' and would welcome consideration.';
  const namedRecipient = (job.descriptionText ?? '').match(/(?:reports to|hiring manager|contact person)\s*[:-]\s*([A-Z][\p{L}'-]+(?:\s+[A-Z][\p{L}'-]+){1,2})/iu)?.[1];
  const recipient = namedRecipient ?? 'Hiring Team';
  const greeting = namedRecipient ? (options.tone === 'formal' ? 'Dear ' : 'Hello ') + namedRecipient + ',' : (options.tone === 'formal' ? 'Dear Hiring Team,' : 'Hello Hiring Team,');
  const closing = options.tone === 'formal'
    ? 'Thank you for considering my application. I would welcome a conversation about contributing to ' + job.employerName + "'s " + job.title + ' team.'
    : 'Thank you for reviewing my application. I would be glad to discuss how I could contribute to ' + job.employerName + "'s " + job.title + ' team.';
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
      belowTarget: wordCount < options.targetWords,
      priorityRequirements,
      evidenceParagraphs,
      availableEvidence,
      selectedEvidenceIds: selectedEvidence.flatMap((item) => item.id ? [item.id] : []),
      evidenceMap: selectedEvidence.map((item) => ({
        requirement: item.requirement,
        evidence: item.text,
        source: item.source,
        ...(item.id ? { sourceEntryId: item.id } : {})
      }))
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

export function getCoverLetterEvidence(jobId: string): Array<{ id: string; requirement: string; evidence: string; source: string }> {
  const profile = getConfirmedResumeProfile();
  if (!profile) return [];
  return generateContent(getJob(jobId), profile, { tone: 'formal', targetWords: 300 }).analysis.availableEvidence ?? [];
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
  recordProgressEvent('cover_letter_created', 'cover-letter-job:' + jobId);
  return getCoverLetter(id);
}

const COVER_PROFILE_FIELDS = [
  'fullName', 'email', 'phone', 'location', 'summary', 'skills', 'experience',
  'education', 'certifications', 'city', 'state', 'postalCode', 'country',
  'linkedinUrl', 'portfolioUrl', 'githubUrl', 'otherLinks', 'projects',
  'volunteerExperience', 'awards', 'languages'
] as const;

function coverProfileFingerprint(profile: ExtractedResumeProfile): string {
  return JSON.stringify(COVER_PROFILE_FIELDS.map((field) => [field, String(profile[field] ?? '')]));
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

export function listCoverLetters(jobId?: string): CoverLetterRecord[] {
  const query = COVER_LETTER_SELECT +
    (jobId ? ' WHERE c.job_posting_id = ?' : '') +
    ' ORDER BY c.created_at DESC, c.id DESC LIMIT ' + (jobId ? '20' : '500');
  const rows = (jobId
    ? getDatabase().sqlite.prepare(query).all(jobId)
    : getDatabase().sqlite.prepare(query).all()) as CoverLetterRow[];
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
    const current = client.prepare('SELECT source_profile_json FROM cover_letters WHERE id = ?').get(id) as { source_profile_json: string } | undefined;
    if (!current) throw new CoverLetterError('Cover letter not found.', 404);
    if (current.source_profile_json === '{}') {
      const profile = getConfirmedResumeProfile();
      if (!profile) throw new CoverLetterError('A confirmed resume profile is required to update this letter after purging its source snapshot.', 409);
    }
    const contentJson = JSON.stringify(content);
    try {
      persistVersionedDocumentRevision(client, {
        kind: 'cover_letter', documentId: id, contentJson, status, expectedVersion,
        ...(changeNote === undefined ? {} : { changeNote }), timestamp
      });
    } catch (error) {
      if (error instanceof VersionedDocumentError) throw new CoverLetterError(error.message, error.status);
      throw error;
    }
    return getCoverLetter(id);
  })();
}

function readCoverLetterRevision(id: string, version: number) {
  try {
    return getVersionedDocumentRevision(getDatabase().sqlite, 'cover_letter', id, version);
  } catch (error) {
    if (error instanceof VersionedDocumentError) {
      const message = error.status === 404 ? 'Cover-letter revision not found.' : error.message;
      throw new CoverLetterError(message, error.status);
    }
    throw error;
  }
}

export function listCoverLetterRevisions(jobId: string): CoverLetterRevision[] {
  return listVersionedDocumentRevisions(getDatabase().sqlite, 'cover_letter', jobId).map((row) => ({
    id: row.id,
    documentId: row.documentId,
    version: row.version,
    status: row.status,
    content: JSON.parse(row.contentJson) as CoverLetterContent,
    changeNote: row.changeNote,
    createdAt: row.createdAt
  }));
}

export function getCoverLetterRevision(id: string, version: number): CoverLetterRecord {
  const letter = getCoverLetter(id);
  const row = readCoverLetterRevision(id, version);
  return { ...letter, status: row.status, version, content: JSON.parse(row.contentJson) as CoverLetterContent };
}

export function restoreCoverLetterRevision(id: string, version: number): CoverLetterRecord {
  const row = readCoverLetterRevision(id, version);
  return updateCoverLetter(
    id,
    JSON.parse(row.contentJson) as CoverLetterContent,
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
