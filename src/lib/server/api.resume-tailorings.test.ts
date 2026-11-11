import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { POST as createTailoring } from '../../routes/api/jobs/[id]/tailor/+server.js';
import { PUT as saveTailoring } from '../../routes/api/resume-tailorings/[id]/+server.js';
import { GET as exportTailoring } from '../../routes/api/resume-tailorings/[id]/export/+server.js';
import { POST as restoreTailoring } from '../../routes/api/resume-tailorings/[id]/revisions/[version]/restore/+server.js';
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
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-tailoring-'));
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

describe('job-specific resume tailoring', () => {
  it('requires authentication and a confirmed profile', async () => {
    const jobId = randomUUID();
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      "INSERT INTO job_postings (id, canonical_key, title, employer_name, description_text, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
    ).run(jobId, 'tailor-auth-' + jobId, 'Customer Service Associate', 'Example Co', 'Customer service and data entry required.', now, now);

    expect((await createTailoring(event('POST', '/api/jobs/' + jobId + '/tailor', { ownerId: null }))).status).toBe(401);
    expect((await createTailoring(event('POST', '/api/jobs/' + jobId + '/tailor'))).status).toBe(409);
  });

  it('ranks only confirmed skills, flags unsupported terms, requires review, and exports confirmed text', async () => {
    const jobId = randomUUID();
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      "INSERT INTO job_postings (id, canonical_key, title, employer_name, description_text, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, 'active', ?, ?)"
    ).run(jobId, 'tailor-main-' + jobId, 'Customer Service Associate', 'Example Co', 'We need customer service, scheduling, data entry, Microsoft Excel, and a positive attitude.', now, now);
    getDatabase().sqlite.prepare(
      'INSERT INTO resume_profiles (id, source_resume_id, profile_json, confirmed_at) VALUES (1, NULL, ?, ?)'
    ).run(JSON.stringify(profile), now);

    const generated = await createTailoring(event('POST', '/api/jobs/' + jobId + '/tailor'));
    expect(generated.status).toBe(201);
    const generatedBody = await generated.json() as {
      tailoring: {
        id: string;
        status: string;
        content: { summary: string; skills: string; experience: string; education: string; certifications: string };
        analysis: { matchedSkills: string[]; jobTermsNotFoundInProfile: string[] };
      };
    };
    expect(generatedBody.tailoring.status).toBe('draft');
    expect(generatedBody.tailoring.analysis.matchedSkills).toEqual(expect.arrayContaining(['Customer service', 'Scheduling', 'Microsoft Excel']));
    expect(generatedBody.tailoring.analysis.jobTermsNotFoundInProfile).toContain('data entry');
    expect(generatedBody.tailoring.content.skills.split('\n').slice(0, 3)).toEqual(['Customer service', 'Microsoft Excel', 'Scheduling']);
    expect(generatedBody.tailoring.content.experience).toBe(profile.experience);
    expect(generatedBody.tailoring.content.education).toBe(profile.education);
    expect(generatedBody.tailoring.content.certifications).toBe(profile.certifications);
    expect(generatedBody.tailoring.content.skills).not.toContain('data entry');

    const confirmedWithoutReview = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: generatedBody.tailoring.content, status: 'confirmed' })
    }));
    expect(confirmedWithoutReview.status).toBe(400);

    const confirmed = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: generatedBody.tailoring.content, status: 'confirmed', reviewed: true })
    }));
    expect(confirmed.status).toBe(200);
    const confirmedBody = await confirmed.json() as { tailoring: { status: string } };
    expect(confirmedBody.tailoring.status).toBe('confirmed');

    const exported = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export'));
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-disposition')).toContain('Customer-Service-Associate-resume.txt');
    const text = await exported.text();
    expect(text).toContain('WORK EXPERIENCE');
    expect(text).toContain('Retail Associate - Northstar Market');
    expect(text).toContain('CERTIFICATIONS AND LICENSES');
    expect(text).toContain('CPR and First Aid');

    const changedContent = { ...generatedBody.tailoring.content, summary: generatedBody.tailoring.content.summary + '\nAdditional customer-facing experience.' };
    const savedDraft = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: changedContent, status: 'draft', changeNote: 'Added a verified customer-service example' })
    }));
    expect((await savedDraft.json() as { tailoring: { version: number } }).tailoring.version).toBe(3);

    const reconfirmed = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: changedContent, status: 'confirmed', reviewed: true })
    }));
    expect((await reconfirmed.json() as { tailoring: { version: number; status: string } }).tailoring).toMatchObject({ version: 4, status: 'confirmed' });

    const restored = await restoreTailoring(event('POST', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/revisions/1/restore'));
    expect(restored.status).toBe(200);
    const restoredBody = await restored.json() as { tailoring: { version: number; status: string; content: { summary: string } } };
    expect(restoredBody.tailoring).toMatchObject({ version: 5, status: 'draft' });
    expect(restoredBody.tailoring.content.summary).toBe(generatedBody.tailoring.content.summary);

    const blockedLatestExport = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export'));
    expect(blockedLatestExport.status).toBe(409);
    const revisionCount = getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM resume_tailoring_revisions WHERE resume_tailoring_id = ?'
    ).get(generatedBody.tailoring.id) as { count: number };
    expect(revisionCount.count).toBe(5);

    const unchangedSave = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: restoredBody.tailoring.content, status: 'draft' })
    }));
    expect((await unchangedSave.json() as { tailoring: { version: number } }).tailoring.version).toBe(5);
  });
});
