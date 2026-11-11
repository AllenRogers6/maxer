import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { POST as generateLetter } from '../../routes/api/jobs/[id]/cover-letter/+server.js';
import { PUT as saveLetter } from '../../routes/api/cover-letters/[id]/+server.js';
import { GET as exportLetter } from '../../routes/api/cover-letters/[id]/export/+server.js';
import { POST as restoreLetter } from '../../routes/api/cover-letters/[id]/revisions/[version]/restore/+server.js';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';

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
    ).run(jobId, 'cover-main-' + jobId, 'Customer Support Associate', 'Example Co', 'Customer service, scheduling, data entry, and Microsoft Excel are required.', now, now);
    getDatabase().sqlite.prepare(
      'INSERT INTO resume_profiles (id, source_resume_id, profile_json, confirmed_at) VALUES (1, NULL, ?, ?)'
    ).run(JSON.stringify(profile), now);

    const generated = await generateLetter(event('POST', '/api/jobs/' + jobId + '/cover-letter'));
    expect(generated.status).toBe(201);
    const generatedBody = await generated.json() as {
      coverLetter: {
        id: string;
        status: string;
        content: { fullName: string; subject: string; opening: string; body: string };
        analysis: { matchedSkills: string[]; jobTermsNotFoundInProfile: string[] };
      };
    };
    expect(generatedBody.coverLetter.status).toBe('draft');
    expect(generatedBody.coverLetter.content.fullName).toBe(profile.fullName);
    expect(generatedBody.coverLetter.content.opening).toContain('Customer Support Associate');
    expect(generatedBody.coverLetter.content.body).toContain(profile.summary);
    expect(generatedBody.coverLetter.content.body).toContain('Customer service');
    expect(generatedBody.coverLetter.content.body).not.toContain('data entry');
    expect(generatedBody.coverLetter.analysis.matchedSkills).toContain('Customer service');
    expect(generatedBody.coverLetter.analysis.jobTermsNotFoundInProfile).toContain('data entry');

    const blockedExport = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export'));
    expect(blockedExport.status).toBe(409);
    const unreviewed = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: generatedBody.coverLetter.content, status: 'confirmed' })
    }));
    expect(unreviewed.status).toBe(400);

    const reviewed = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: generatedBody.coverLetter.content, status: 'confirmed', reviewed: true })
    }));
    expect(reviewed.status).toBe(200);
    expect((await reviewed.json() as { coverLetter: { status: string } }).coverLetter.status).toBe('confirmed');

    const exported = await exportLetter(event('GET', '/api/cover-letters/' + generatedBody.coverLetter.id + '/export'));
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-disposition')).toContain('Customer-Support-Associate-cover-letter.txt');
    const text = await exported.text();
    expect(text).toContain('Dear Hiring Manager,');
    expect(text).toContain(profile.summary);
    expect(text).toContain('Sincerely');

    const changedContent = { ...generatedBody.coverLetter.content, body: generatedBody.coverLetter.content.body + '\n\nA verified example from my customer-facing work.' };
    const savedDraft = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: changedContent, status: 'draft', changeNote: 'Added a verified customer-service example' })
    }));
    expect((await savedDraft.json() as { coverLetter: { version: number } }).coverLetter.version).toBe(3);

    const reconfirmed = await saveLetter(event('PUT', '/api/cover-letters/' + generatedBody.coverLetter.id, {
      body: JSON.stringify({ content: changedContent, status: 'confirmed', reviewed: true })
    }));
    expect((await reconfirmed.json() as { coverLetter: { version: number; status: string } }).coverLetter).toMatchObject({ version: 4, status: 'confirmed' });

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
  });
});
