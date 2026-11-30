import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob } from '#lib/server/jobs.js';
import { POST as uploadResume, GET as listResumes } from './resumes/+server.js';
import { GET as downloadResume, DELETE as deleteResume } from './resumes/[id]/+server.js';
import { GET as previewResume } from './resumes/[id]/preview/+server.js';
import { POST as extractResumeProfileRoute, PUT as confirmExtractedResumeProfileRoute } from './resumes/[id]/extract/+server.js';
import { POST as createCoverLetter } from './jobs/[id]/cover-letter/+server.js';
import { PUT as updateCoverLetter } from './cover-letters/[id]/+server.js';
import { GET as exportCoverLetter } from './cover-letters/[id]/export/+server.js';
import { POST as restoreCoverLetter } from './cover-letters/[id]/revisions/[version]/restore/+server.js';
import { POST as createTailoring } from './jobs/[id]/tailor/+server.js';
import { PUT as updateTailoring } from './resume-tailorings/[id]/+server.js';
import { POST as createPagePlan } from './resume-tailorings/[id]/page-plan/+server.js';
import { GET as getEvidenceGraph } from './resume-tailorings/[id]/evidence-graph/+server.js';
import { GET as previewTailoring } from './resume-tailorings/[id]/preview/+server.js';
import { GET as lintTailoring } from './resume-tailorings/[id]/ats-lint/+server.js';
import { GET as exportTailoring } from './resume-tailorings/[id]/export/+server.js';
import { POST as restoreTailoring } from './resume-tailorings/[id]/revisions/[version]/restore/+server.js';
import { PUT as updateProfile } from './profile/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, body?: unknown, params: Record<string, string> = {}, requestOverride?: Request): never {
  const url = new URL(path, 'http://127.0.0.1');
  const request = requestOverride ?? new Request(url, {
    method,
    ...(body === undefined ? {} : {
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  });
  return {
    locals: { ownerId: 1, requestId: 'document-lifecycle-api-contract-test' },
    params,
    url,
    request
  } as never;
}

function assertSuccessful(response: Response, label: string): void {
  expect(response.status, label + ' status').toBeGreaterThanOrEqual(200);
  expect(response.status, label + ' status').toBeLessThan(300);
}

function syntheticResumePdf(): Buffer {
  const stream = [
    'BT', '/F1 12 Tf', '50 740 Td',
    '(Maxer API Extraction User) Tj',
    '0 -18 Td', '(extraction@example.test) Tj',
    '0 -18 Td', '(612-555-0100) Tj',
    '0 -18 Td', '(Minneapolis, MN) Tj',
    '0 -36 Td', '(Professional Summary) Tj',
    '0 -18 Td', '(Troubleshoot software issues and document verified resolutions.) Tj',
    '0 -36 Td', '(Skills) Tj',
    '0 -18 Td', '(Troubleshooting, SQL, testing, documentation) Tj',
    '0 -36 Td', '(Experience) Tj',
    '0 -18 Td', '(Reproduced issues and verified fixes.) Tj',
    '0 -36 Td', '(Education) Tj',
    '0 -18 Td', '(Associate degree coursework) Tj',
    'ET'
  ].join('\n');
  const streamLength = Buffer.byteLength(stream, 'ascii');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + streamLength + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(pdf, 'ascii'));
    pdf += (index + 1) + ' 0 obj\n' + objects[index] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(pdf, 'ascii');
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  return Buffer.from(pdf, 'ascii');
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-document-lifecycle-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  database.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('resume and generated-document API lifecycle', () => {
  it('uploads, lists, downloads, and deletes a synthetic PDF resume', async () => {
    const form = new FormData();
    const bytes = syntheticResumePdf();
    const fileBuffer = new ArrayBuffer(bytes.length);
    new Uint8Array(fileBuffer).set(bytes);
    form.set('file', new Blob([fileBuffer], { type: 'application/pdf' }), 'api-contract-resume.pdf');
    const uploadUrl = 'http://127.0.0.1/api/resumes';
    const uploaded = await uploadResume(event(
      'POST',
      uploadUrl,
      undefined,
      {},
      new Request(uploadUrl, { method: 'POST', body: form })
    ));
    expect(uploaded.status).toBe(201);
    const document = (await uploaded.json() as { resume: { id: string; filename: string; sizeBytes: number } }).resume;
    expect(document).toMatchObject({ filename: 'api-contract-resume.pdf', sizeBytes: bytes.length });
    const listed = await listResumes(event('GET', '/api/resumes'));
    assertSuccessful(listed, 'resumes GET');
    expect((await listed.json() as { resumes: Array<{ id: string }> }).resumes)
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: document.id })]));

    const downloaded = await downloadResume(event('GET', '/api/resumes/' + document.id, undefined, { id: document.id }));
    assertSuccessful(downloaded, 'resume download GET');
    expect(downloaded.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await downloaded.arrayBuffer())).toEqual(bytes);
    const preview = await previewResume(event('GET', '/api/resumes/' + document.id + '/preview', undefined, { id: document.id }));
    assertSuccessful(preview, 'uploaded resume PDF preview GET');
    expect(preview.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await preview.arrayBuffer())).toEqual(bytes);

    const extracted = await extractResumeProfileRoute(event(
      'POST',
      '/api/resumes/' + document.id + '/extract',
      undefined,
      { id: document.id }
    ));
    assertSuccessful(extracted, 'resume text extraction POST');
    const extraction = (await extracted.json() as {
      extraction: { format: string; pageCount: number | null; characterCount: number; profile: Record<string, string> };
    }).extraction;
    expect(extraction).toMatchObject({ format: 'PDF', pageCount: 1 });
    expect(extraction.characterCount).toBeGreaterThan(100);
    expect(extraction.profile).toMatchObject({
      fullName: 'Maxer API Extraction User',
      email: 'extraction@example.test',
      phone: '612-555-0100',
      location: 'Minneapolis, MN'
    });
    expect(extraction.profile.summary).toContain('verified resolutions');
    expect(extraction.profile.skills).toContain('SQL');

    const confirmedProfile = await confirmExtractedResumeProfileRoute(event(
      'PUT',
      '/api/resumes/' + document.id + '/extract',
      { reviewed: true, ...extraction.profile },
      { id: document.id }
    ));
    assertSuccessful(confirmedProfile, 'reviewed resume profile confirmation PUT');
    expect(await confirmedProfile.json()).toMatchObject({ ok: true, confirmed: true });

    assertSuccessful(await deleteResume(event('DELETE', '/api/resumes/' + document.id, undefined, { id: document.id })), 'resume DELETE');
    expect((await listResumes(event('GET', '/api/resumes'))).status).toBe(200);
  });

  it('parses and confirms only existing uploaded resumes through schema-valid requests', async () => {
    const missingId = '00000000-0000-4000-8000-000000000099';
    const extraction = await extractResumeProfileRoute(event(
      'POST',
      '/api/resumes/' + missingId + '/extract',
      undefined,
      { id: missingId }
    ));
    expect(extraction.status).toBe(404);

    const confirmation = await confirmExtractedResumeProfileRoute(event(
      'PUT',
      '/api/resumes/' + missingId + '/extract',
      {
        reviewed: true,
        fullName: 'API Contract Extraction User',
        email: 'extraction@example.test',
        phone: '6125550100',
        phoneCountry: '',
        location: 'Minneapolis, MN',
        summary: 'Troubleshoot software problems and document clear solutions.',
        skills: 'Troubleshooting, testing, documentation',
        experience: 'Reproduced issues and verified fixes.',
        education: 'Associate degree coursework',
        certifications: '',
        city: 'Minneapolis',
        state: 'Minnesota',
        postalCode: '55401',
        country: 'United States'
      },
      { id: missingId }
    ));
    expect(confirmation.status).toBe(404);
  });

  it('creates, confirms, exports, and restores a versioned cover letter', async () => {
    const profile = await updateProfile(event('PUT', '/api/profile', {
      reviewed: true,
      fullName: 'API Contract Document User',
      email: 'documents@example.test',
      phone: '6125550100',
      location: 'Minneapolis, MN',
      summary: 'A careful technical support professional who documents and resolves software problems.',
      skills: 'Troubleshooting, documentation, software testing, customer support',
      experience: 'Resolved technical issues and documented repeatable fixes.',
      education: 'High school diploma',
      certifications: '',
      city: 'Minneapolis',
      state: 'Minnesota',
      postalCode: '55401',
      country: 'United States',
      linkedinUrl: '',
      portfolioUrl: '',
      githubUrl: '',
      otherLinks: '',
      projects: '',
      volunteerExperience: '',
      awards: '',
      languages: '',
      applicationSource: 'api-document-lifecycle-test'
    }));
    assertSuccessful(profile, 'confirmed profile PUT');
    expect((await profile.json()).confirmed).toBe(true);

    const job = addManualJob({
      title: 'Technical Support Engineer',
      employerName: 'Synthetic Document API Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.lever.co/api-document-contract/support-engineer',
      descriptionText: 'Troubleshoot software systems, reproduce customer issues, document resolutions, test fixes, and improve support workflows.'
    });

    const created = await createCoverLetter(event(
      'POST',
      '/api/jobs/' + job.id + '/cover-letter',
      { tone: 'formal', targetWords: 250 },
      { id: job.id }
    ));
    expect(created.status).toBe(201);
    const letter = (await created.json() as { coverLetter: { id: string; version: number } }).coverLetter;
    expect(letter.version).toBe(1);

    const content = {
      fullName: 'API Contract Document User',
      email: 'documents@example.test',
      phone: '6125550100',
      location: 'Minneapolis, MN',
      recipient: 'Hiring Manager',
      subject: 'Technical Support Engineer application',
      greeting: 'Dear Hiring Manager,',
      opening: 'I am applying for the Technical Support Engineer role.',
      body: 'I investigate software issues, test repeatable fixes, and document clear resolutions for users and engineering teams.',
      closing: 'I would welcome the opportunity to contribute those skills to your support organization.',
      signOff: 'Sincerely,'
    };
    const confirmed = await updateCoverLetter(event('PUT', '/api/cover-letters/' + letter.id, {
      content,
      status: 'confirmed',
      expectedVersion: 1,
      reviewed: true
    }, { id: letter.id }));
    assertSuccessful(confirmed, 'cover letter confirmation PUT');
    expect((await confirmed.json() as { coverLetter: { status: string; version: number } }).coverLetter)
      .toMatchObject({ status: 'confirmed', version: 2 });

    const exported = await exportCoverLetter(event(
      'GET',
      '/api/cover-letters/' + letter.id + '/export?format=txt',
      undefined,
      { id: letter.id }
    ));
    assertSuccessful(exported, 'cover letter text export GET');
    expect(await exported.text()).toContain('Technical Support Engineer application');

    const restored = await restoreCoverLetter(event(
      'POST',
      '/api/cover-letters/' + letter.id + '/revisions/1/restore',
      undefined,
      { id: letter.id, version: '1' }
    ));
    assertSuccessful(restored, 'cover letter revision restore POST');
    expect((await restored.json() as { coverLetter: { status: string } }).coverLetter.status).toBe('draft');
  });

  it('creates, plans, confirms, exports, and restores a tailored resume', async () => {
    const profile = await updateProfile(event('PUT', '/api/profile', {
      reviewed: true,
      fullName: 'API Contract Tailoring User',
      email: 'tailoring@example.test',
      phone: '',
      location: 'Minneapolis, MN',
      summary: 'Software support professional focused on troubleshooting and reliable documentation.',
      skills: 'Troubleshooting, software testing, SQL, documentation, customer support',
      experience: 'Investigated support cases, tested application behavior, and wrote clear resolution notes.',
      education: 'Associate degree coursework',
      certifications: '',
      city: 'Minneapolis',
      state: 'Minnesota',
      postalCode: '55401',
      country: 'United States',
      linkedinUrl: '',
      portfolioUrl: '',
      githubUrl: '',
      otherLinks: '',
      projects: 'Built a local job tracking application and automated regression checks.',
      volunteerExperience: '',
      awards: '',
      languages: '',
      applicationSource: 'api-document-lifecycle-test'
    }));
    assertSuccessful(profile, 'tailoring profile PUT');

    const job = addManualJob({
      title: 'Software Support Specialist',
      employerName: 'Synthetic Resume Tailoring Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.lever.co/api-tailoring-contract/software-support',
      descriptionText: 'Provide technical support, troubleshoot software defects, reproduce issues, query SQL databases, test fixes, and document solutions.'
    });
    const created = await createTailoring(event(
      'POST',
      '/api/jobs/' + job.id + '/tailor',
      { intensity: 'standard', template: 'modern' },
      { id: job.id }
    ));
    expect(created.status).toBe(201);
    const tailoring = (await created.json() as { tailoring: { id: string; version: number; content: Record<string, unknown> } }).tailoring;
    expect(tailoring.version).toBe(1);

    const planned = await createPagePlan(event(
      'POST',
      '/api/resume-tailorings/' + tailoring.id + '/page-plan',
      { targetPages: 1, template: 'modern' },
      { id: tailoring.id }
    ));
    assertSuccessful(planned, 'tailored resume page-plan POST');
    expect((await planned.json() as { plan: unknown }).plan).toBeTruthy();

    const content = {
      fullName: 'API Contract Tailoring User',
      email: 'tailoring@example.test',
      phone: '',
      location: 'Minneapolis, MN',
      targetTitle: 'Software Support Specialist',
      targetEmployer: 'Synthetic Resume Tailoring Employer',
      summary: 'Troubleshoot software issues, test fixes, and document clear resolutions.',
      skills: 'Troubleshooting, software testing, SQL, documentation, customer support',
      experience: 'Investigated support cases, reproduced software issues, tested fixes, and recorded verified resolutions.',
      education: 'Associate degree coursework',
      certifications: '',
      city: 'Minneapolis',
      state: 'Minnesota',
      postalCode: '55401',
      country: 'United States',
      linkedinUrl: '',
      portfolioUrl: '',
      githubUrl: '',
      otherLinks: '',
      projects: 'Built a local job tracking application and automated regression checks.',
      volunteerExperience: '',
      awards: '',
      languages: ''
    };
    const confirmed = await updateTailoring(event('PUT', '/api/resume-tailorings/' + tailoring.id, {
      content,
      status: 'confirmed',
      expectedVersion: 1,
      reviewed: true
    }, { id: tailoring.id }));
    assertSuccessful(confirmed, 'tailored resume confirmation PUT');
    expect((await confirmed.json() as { tailoring: { status: string; version: number } }).tailoring)
      .toMatchObject({ status: 'confirmed', version: 2 });

    const evidence = await getEvidenceGraph(event(
      'GET',
      '/api/resume-tailorings/' + tailoring.id + '/evidence-graph',
      undefined,
      { id: tailoring.id }
    ));
    assertSuccessful(evidence, 'tailored resume evidence graph GET');
    expect((await evidence.json() as { count: number }).count).toBeGreaterThanOrEqual(0);

    const preview = await previewTailoring(event(
      'GET',
      '/api/resume-tailorings/' + tailoring.id + '/preview',
      undefined,
      { id: tailoring.id }
    ));
    assertSuccessful(preview, 'tailored resume PDF preview GET');
    expect(preview.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await preview.arrayBuffer()).subarray(0, 4).toString('ascii')).toBe('%PDF');

    const atsLint = await lintTailoring(event(
      'GET',
      '/api/resume-tailorings/' + tailoring.id + '/ats-lint?template=ats',
      undefined,
      { id: tailoring.id }
    ));
    assertSuccessful(atsLint, 'tailored resume ATS lint GET');
    expect((await atsLint.json() as { report: unknown }).report).toBeTruthy();

    const exported = await exportTailoring(event(
      'GET',
      '/api/resume-tailorings/' + tailoring.id + '/export?format=txt',
      undefined,
      { id: tailoring.id }
    ));
    assertSuccessful(exported, 'tailored resume text export GET');
    expect(await exported.text()).toContain('Software Support Specialist');

    const restored = await restoreTailoring(event(
      'POST',
      '/api/resume-tailorings/' + tailoring.id + '/revisions/1/restore',
      undefined,
      { id: tailoring.id, version: '1' }
    ));
    assertSuccessful(restored, 'tailored resume revision restore POST');
    expect((await restored.json() as { tailoring: { status: string } }).tailoring.status).toBe('draft');
  });
});
