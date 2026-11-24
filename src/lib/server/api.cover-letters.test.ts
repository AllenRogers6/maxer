import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { POST as generateLetter } from '../../routes/api/jobs/[id]/cover-letter/+server.js';
import { PUT as saveLetter } from '../../routes/api/cover-letters/[id]/+server.js';
import { GET as exportLetter } from '../../routes/api/cover-letters/[id]/export/+server.js';
import { POST as restoreLetter } from '../../routes/api/cover-letters/[id]/revisions/[version]/restore/+server.js';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';
import { getCoverLetter, getCoverLetterEvidence } from './cover-letters.js';
import { extractPdfText } from './resume-parsing.js';
import { buildStructuredResumeEntries } from './structured-resume.js';


function readDocxEntry(archive: Buffer, wanted: string): string {
  let offset = 0;
  while (offset + 30 < archive.length && archive.readUInt32LE(offset) === 0x04034b50) {
    const method = archive.readUInt16LE(offset + 8);
    const compressedSize = archive.readUInt32LE(offset + 18);
    const nameLength = archive.readUInt16LE(offset + 26);
    const extraLength = archive.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = archive.subarray(nameStart, nameStart + nameLength).toString('utf8');
    const dataStart = nameStart + nameLength + extraLength;
    const compressed = archive.subarray(dataStart, dataStart + compressedSize);
    if (name === wanted) {
      if (method === 0) return compressed.toString('utf8');
      if (method === 8) return inflateRawSync(compressed).toString('utf8');
      throw new Error('Unsupported DOCX ZIP compression method.');
    }
    offset = dataStart + compressedSize;
  }
  throw new Error('DOCX entry not found: ' + wanted);
}

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, options: { ownerId?: number | null; body?: BodyInit } = {}): never {
  const url = new URL(path, 'http://127.0.0.1:4173');
  return {
    locals: { ownerId: options.ownerId === undefined ? 1 : options.ownerId },
    request: new Request(url, options.body === undefined ? { method } : { method, body: options.body }),
    params: { id: path.split('/').filter(Boolean)[2] ?? '', version: path.split('/').filter(Boolean)[4] ?? '' },
    url,
    cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
  } as never;
}

const profile = {
  fullName: 'Jordan Taylor',
  email: 'jordan@example.com',
  phone: '612-555-0100',
  location: 'Minneapolis, MN',
  summary: 'Customer service professional with retail and front-desk experience.',
  skills: 'Customer service\nMicrosoft Excel\nScheduling\nPoint of Sale',
  experience: 'Retail Associate - Northstar Market\n2023 - Present\nAssisted customers and processed transactions.',
  education: 'High School Diploma - Northstar High School',
  certifications: 'CPR and First Aid'
};

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-cover-letter-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => deleteWorkspaceData());

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('job-specific cover letters', () => {
  it('requires authentication and a confirmed profile', async () => {
    const jobId = randomUUID();
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      "INSERT INTO job_postings (id, canonical_key, title, employer_name, description_text, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
    ).run(jobId, 'cover-auth-' + jobId, 'Customer Support Associate', 'Example Co', 'Customer service and data entry required.', now, now);
    expect((await generateLetter(event('POST', '/api/jobs/' + jobId + '/cover-letter', { ownerId: null }))).status).toBe(401);
    expect((await generateLetter(event('POST', '/api/jobs/' + jobId + '/cover-letter'))).status).toBe(409);
  });

  it('generates only supported facts, requires explicit review, and exports confirmed text', async () => {
    const jobId = randomUUID();
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      "INSERT INTO job_postings (id, canonical_key, title, employer_name, description_text, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
    ).run(jobId, 'cover-main-' + jobId, 'Customer Support Associate', 'Example Co', 'Required: Customer service, scheduling, Data entry, and Microsoft Excel.', now, now);
    getDatabase().sqlite.prepare(
      'INSERT INTO resume_profiles (id, source_resume_id, profile_json, confirmed_at) VALUES (1, NULL, ?, ?)'
    ).run(JSON.stringify(profile), now);

    const evidenceCards = getCoverLetterEvidence(jobId);
    expect(evidenceCards.length).toBeGreaterThanOrEqual(2);
    const selectedEvidenceIds = evidenceCards.slice(0, 2).map((item) => item.id);
    const generated = await generateLetter(event('POST', '/api/jobs/' + jobId + '/cover-letter', {
      body: JSON.stringify({ evidenceEntryIds: selectedEvidenceIds })
    }));
    expect(generated.status).toBe(201);
    const generatedBody = await generated.json() as {
      coverLetter: {
        id: string;
        status: string;
        content: { fullName: string; subject: string; opening: string; body: string };
        analysis: { matchedSkills: string[]; jobTermsNotFoundInProfile: string[]; evidenceMap: Array<{requirement:string;evidence:string;source:string;sourceEntryId?:string}>; availableEvidence: Array<{id:string;requirement:string;evidence:string;source:string}>; selectedEvidenceIds: string[] };
      };
    };
    expect(generatedBody.coverLetter.status).toBe('draft');
    expect(generatedBody.coverLetter.content.fullName).toBe(profile.fullName);
    expect(generatedBody.coverLetter.content.opening).toContain('Customer Support Associate');
    expect(generatedBody.coverLetter.content.body).toContain(profile.summary);
    expect(generatedBody.coverLetter.content.body).toContain('Customer service');
    expect(generatedBody.coverLetter.content.body).not.toContain('Data entry');
    expect(generatedBody.coverLetter.content.body).not.toContain('confirmed profile');
    expect(generatedBody.coverLetter.analysis.matchedSkills).toContain('Customer service');
    expect(generatedBody.coverLetter.analysis.jobTermsNotFoundInProfile).toContain('Data entry');
    const structuredEvidenceIds = new Set(buildStructuredResumeEntries(profile).map((entry) => entry.id));
    expect(generatedBody.coverLetter.analysis.evidenceMap.length).toBeGreaterThan(0);
    expect(generatedBody.coverLetter.analysis.selectedEvidenceIds).toEqual(selectedEvidenceIds);
    expect(generatedBody.coverLetter.analysis.availableEvidence.map((item) => item.id)).toEqual(expect.arrayContaining(selectedEvidenceIds));
    expect(generatedBody.coverLetter.analysis.evidenceMap.every((item) => item.sourceEntryId && structuredEvidenceIds.has(item.sourceEntryId))).toBe(true);

    const blockedExport = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export'));
    expect(blockedExport.status).toBe(409);
    const unreviewed = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: generatedBody.coverLetter.content, status: 'confirmed', expectedVersion: 1 })
    }));
    expect(unreviewed.status).toBe(400);

    const reviewed = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: generatedBody.coverLetter.content, status: 'confirmed', reviewed: true, expectedVersion: 1 })
    }));
    expect(reviewed.status).toBe(200);
    expect((await reviewed.json() as { coverLetter: { status: string } }).coverLetter.status).toBe('confirmed');
    const staleTabSave = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: generatedBody.coverLetter.content, status: 'draft', expectedVersion: 1 })
    }));
    expect(staleTabSave.status).toBe(409);

    const exported = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export'));
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-disposition')).toContain('Customer-Support-Associate-cover-letter.txt');
    const text = await exported.text();
    expect(text).toContain('Dear Hiring Team,');
    expect(text).toContain(profile.summary);
    expect(text).toContain('Sincerely');

    const unauthenticated = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export?format=docx', { ownerId: null }));
    expect(unauthenticated.status).toBe(401);
    const pdf = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export?format=pdf'));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    const pdfBytes = Buffer.from(await pdf.arrayBuffer());
    expect(pdfBytes.subarray(0, 8).toString('ascii')).toBe('%PDF-1.7');
    const extractedPdfText = (await extractPdfText(pdfBytes)).text;
    expect(extractedPdfText).toContain('Dear Hiring Team');
    expect(extractedPdfText).toContain(profile.summary);
    const docx = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export?format=docx'));
    expect(docx.status).toBe(200);
    expect(docx.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const docxBytes = Buffer.from(await docx.arrayBuffer());
    expect(docxBytes.readUInt32LE(0)).toBe(0x04034b50);
    const documentXml = readDocxEntry(docxBytes, 'word/document.xml');
    expect(documentXml).toContain('Dear Hiring Team');
    expect(documentXml).toContain(profile.summary);

    const changedContent = { ...generatedBody.coverLetter.content, body: generatedBody.coverLetter.content.body + '\n\nA verified example from my customer-facing work.' };
    const savedDraft = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: changedContent, status: 'draft', expectedVersion: 2, changeNote: 'Added a verified customer-service example' })
    }));
    expect((await savedDraft.json() as { coverLetter: { version: number } }).coverLetter.version).toBe(3);

    const reconfirmed = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: changedContent, status: 'confirmed', reviewed: true, expectedVersion: 3 })
    }));
    expect((await reconfirmed.json() as { coverLetter: { version: number; status: string } }).coverLetter).toMatchObject({ version: 4, status: 'confirmed' });
    const historicalDocx = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export?format=docx&version=4'));
    expect(historicalDocx.status).toBe(200);
    const draftRevisionExport = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export?format=pdf&version=1'));
    expect(draftRevisionExport.status).toBe(409);

    const restored = await restoreLetter(event('POST', '/api/cover-letters/' + generatedBody.coverLetter.id + '/revisions/1/restore'));
    expect(restored.status).toBe(200);
    const restoredBody = await restored.json() as { coverLetter: { version: number; status: string; content: { body: string } } };
    expect(restoredBody.coverLetter).toMatchObject({ version: 5, status: 'draft' });
    expect(restoredBody.coverLetter.content.body).toBe(generatedBody.coverLetter.content.body);

    const blockedLatestExport = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export'));
    expect(blockedLatestExport.status).toBe(409);
    const revisionCount = getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM cover_letter_revisions WHERE cover_letter_id = ?'
    ).get(generatedBody.coverLetter.id) as { count: number };
    expect(revisionCount.count).toBe(5);

    getDatabase().sqlite.prepare('UPDATE resume_profiles SET profile_json = ? WHERE id = 1')
      .run(JSON.stringify({ ...profile, summary: profile.summary + ' Updated profile.' }));
    expect(getCoverLetter(generatedBody.coverLetter.id).stale.profileChanged).toBe(true);
    getDatabase().sqlite.prepare('UPDATE job_postings SET description_text = ? WHERE id = ?')
      .run('Updated requirements: customer service and scheduling.', jobId);
    expect(getCoverLetter(generatedBody.coverLetter.id).stale.jobChanged).toBe(true);
  }, 15000);
  it('supports conversational tone, target length, HTML cleanup, and named recipients', async () => {
    const jobId = randomUUID();
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      "INSERT INTO job_postings (id, canonical_key, title, employer_name, description_text, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
    ).run(jobId, 'cover-options-' + jobId, 'Customer Support Associate', 'Example Co',
      '<h2>Requirements</h2><ul><li>Customer service</li><li>Scheduling</li></ul><p>Hiring Manager: Jane Smith</p>', now, now);
    getDatabase().sqlite.prepare(
      'INSERT INTO resume_profiles (id, source_resume_id, profile_json, confirmed_at) VALUES (1, NULL, ?, ?)'
    ).run(JSON.stringify(profile), now);

    const generated = await generateLetter(event('POST', '/api/jobs/' + jobId + '/cover-letter', {
      body: JSON.stringify({ tone: 'conversational', targetWords: 250 })
    }));
    expect(generated.status).toBe(201);
    const result = await generated.json() as { coverLetter: {
      content: { greeting: string; opening: string; body: string; recipient: string };
      analysis: { tone: string; targetWords: number; wordCount: number; belowTarget: boolean; matchedSkills: string[] };
    } };
    expect(result.coverLetter.content.recipient).toBe('Jane Smith');
    expect(result.coverLetter.content.greeting).toBe('Hello Jane Smith,');
    expect(result.coverLetter.content.opening).not.toContain('I am writing to apply');
    expect(result.coverLetter.content.body).not.toContain('<li>');
    expect(result.coverLetter.analysis).toMatchObject({
      tone: 'conversational', targetWords: 250, belowTarget: true
    });
    expect(result.coverLetter.analysis.wordCount).toBeLessThan(250);
    expect(result.coverLetter.analysis.matchedSkills).toContain('Customer service');
  });

});
