import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { POST as createTailoring } from '../../routes/api/jobs/[id]/tailor/+server.js';
import { PUT as saveTailoring } from '../../routes/api/resume-tailorings/[id]/+server.js';
import { GET as exportTailoring } from '../../routes/api/resume-tailorings/[id]/export/+server.js';
import { GET as atsLint } from '../../routes/api/resume-tailorings/[id]/ats-lint/+server.js';
import { GET as evidenceReport } from '../../routes/api/resume-tailorings/[id]/evidence-report/+server.js';
import { POST as restoreTailoring } from '../../routes/api/resume-tailorings/[id]/revisions/[version]/restore/+server.js';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';
import { getResumeTailoring } from './resume-tailorings.js';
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
  experience: [
    'Retail Associate - Northstar Market',
    '2023 - Present',
    '• Assisted customers and processed transactions.',
    '• Updated inventory and restocked merchandise.',
    '• Answered customer questions at the service desk.'
  ].join('\n'),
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
    ).run(jobId, 'tailor-main-' + jobId, 'Customer Service Associate', 'Example Co', [
      'Required:',
      '• Customer service',
      '• Scheduling',
      '• Data entry',
      '• Microsoft Excel',
      '• 7+ years of Python experience',
      "• Bachelor's degree in computer science",
      '• AWS certification',
      'Preferred:',
      '• Salesforce',
      'Responsibilities:',
      '• Resolve customer questions',
      '• Work authorization'
    ].join('\n'), now, now);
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
        analysis: {
          matchedSkills: string[];
          jobTermsNotFoundInProfile: string[];
          experienceEvidence: Array<{text:string; relevanceScore:number; matchedRequirements:string[]; priority:number; sourceEntryId?:string}>;
          requirementCoverage: Array<{requirement:string;category:string;supported:boolean;status?: 'supported' | 'not_supported' | 'unknown';evidence:string[]}>;
          requirements: { required: string[]; preferred: string[]; responsibilities: string[] };
          parserVersion?: string;
          evidenceGraph: Array<{requirement:string;status:string;evidence:Array<{evidenceId:string;section:string;bullet:string;sourceHash:string}>}>;
          changeBudget: {limitPercent:number;totalItems:number;changedItems:number;percent:number;withinBudget:boolean};
        };
      };
    };
    expect(generatedBody.tailoring.status).toBe('draft');
    expect(generatedBody.tailoring.analysis.matchedSkills).toEqual(expect.arrayContaining(['Customer service', 'Scheduling', 'Microsoft Excel']));
    expect(generatedBody.tailoring.analysis.jobTermsNotFoundInProfile).toContain('Data entry');
    expect(generatedBody.tailoring.analysis.requirements.required).toEqual(expect.arrayContaining(['Customer service', 'Scheduling', 'Data entry', 'Microsoft Excel']));
    expect(generatedBody.tailoring.analysis.requirements.preferred).toEqual(['Salesforce']);
    expect(generatedBody.tailoring.analysis.requirements.responsibilities).toEqual(['Resolve customer questions']);
    expect(generatedBody.tailoring.content.skills.split('\n').slice(0, 3)).toEqual(['Customer service', 'Microsoft Excel', 'Scheduling']);
    const experience = generatedBody.tailoring.content.experience;
    expect(experience).toContain('Retail Associate - Northstar Market\n2023 - Present');
    expect(experience.indexOf('Answered customer questions at the service desk.'))
      .toBeLessThan(experience.indexOf('Assisted customers and processed transactions.'));
    expect(experience.indexOf('Assisted customers and processed transactions.'))
      .toBeLessThan(experience.indexOf('Updated inventory and restocked merchandise.'));
    expect(generatedBody.tailoring.analysis.experienceEvidence[0]).toMatchObject({
      text: 'Answered customer questions at the service desk.',
      priority: 1
    });
    const evidenceEntry = buildStructuredResumeEntries(profile).find((entry) =>
      entry.entryType === 'experience_bullet' && entry.sourceText.includes('Answered customer questions')
    );
    expect(evidenceEntry?.id).toBe(generatedBody.tailoring.analysis.experienceEvidence[0]?.sourceEntryId);
    expect(generatedBody.tailoring.analysis.requirementCoverage.find((item) =>
      item.requirement === 'Resolve customer questions'
    )?.supported).toBe(true);
    expect(generatedBody.tailoring.analysis.requirementCoverage.find((item) =>
      item.requirement === 'Work authorization'
    )).toMatchObject({ supported: false, status: 'unknown' });
    expect(generatedBody.tailoring.analysis.requirementCoverage.find((item) =>
      item.requirement === '7+ years of Python experience'
    )?.status).toBe('unknown');
    expect(generatedBody.tailoring.analysis.requirementCoverage.find((item) =>
      item.requirement === "Bachelor's degree in computer science"
    )).toMatchObject({ supported: false, status: 'not_supported' });
    expect(generatedBody.tailoring.analysis.requirementCoverage.find((item) =>
      item.requirement === 'AWS certification'
    )).toMatchObject({ supported: false, status: 'not_supported' });
    expect(generatedBody.tailoring.analysis.parserVersion).toBeTruthy();
    expect(generatedBody.tailoring.analysis.changeBudget.withinBudget).toBe(true);
    expect(generatedBody.tailoring.analysis.changeBudget.percent).toBeLessThanOrEqual(20);
    expect(generatedBody.tailoring.analysis.evidenceGraph.some((item) => item.requirement === 'Resolve customer questions' && item.evidence.length > 0)).toBe(true);
    const initialCacheCount = (getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_cache').get() as {count:number}).count;
    expect(initialCacheCount).toBe(1);
    await createTailoring(event('POST', '/api/jobs/' + jobId + '/tailor', { body: JSON.stringify({intensity:'standard',template:'modern'}) }));
    expect((getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_cache').get() as {count:number}).count).toBe(1);
    await createTailoring(event('POST', '/api/jobs/' + jobId + '/tailor', { body: JSON.stringify({intensity:'standard',template:'ats'}) }));
    expect((getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_cache').get() as {count:number}).count).toBe(2);
    expect(generatedBody.tailoring.content.education).toBe(profile.education);
    expect(generatedBody.tailoring.content.certifications).toBe(profile.certifications);
    expect(generatedBody.tailoring.content.skills).not.toContain('Data entry');

    const confirmedWithoutReview = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: generatedBody.tailoring.content, status: 'confirmed', expectedVersion: 1 })
    }));
    expect(confirmedWithoutReview.status).toBe(400);

    const confirmed = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: generatedBody.tailoring.content, status: 'confirmed', reviewed: true, expectedVersion: 1 })
    }));
    expect(confirmed.status).toBe(200);
    const confirmedBody = await confirmed.json() as { tailoring: { status: string } };
    expect(confirmedBody.tailoring.status).toBe('confirmed');
    const staleTabSave = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: generatedBody.tailoring.content, status: 'draft', expectedVersion: 1 })
    }));
    expect(staleTabSave.status).toBe(409);

    const exported = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export'));
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-disposition')).toContain('Customer-Service-Associate-resume.txt');
    const text = await exported.text();
    expect(text).toContain('WORK EXPERIENCE');
    expect(text).toContain('Retail Associate - Northstar Market');
    expect(text).toContain('CERTIFICATIONS AND LICENSES');
    expect(text).toContain('CPR and First Aid');
    const traceability = await evidenceReport(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/evidence-report?format=csv'));
    expect(traceability.status).toBe(200);
    expect(traceability.headers.get('content-type')).toContain('text/csv');
    const traceabilityCsv = await traceability.text();
    expect(traceabilityCsv).toContain('evidence_id');
    expect(traceabilityCsv).toContain(evidenceEntry!.id);
    const ats = await atsLint(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/ats-lint'));
    expect(ats.status).toBe(200);
    const atsBody = await ats.json() as {report:{score:number;extractedText:string;embeddedFonts:boolean;unicodeMapping:boolean}};
    expect(atsBody.report.score).toBeGreaterThanOrEqual(90);
    expect(atsBody.report.extractedText).toContain('WORK EXPERIENCE');
    expect(atsBody.report.embeddedFonts).toBe(true);
    expect(atsBody.report.unicodeMapping).toBe(true);

    const unauthenticated = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=pdf', { ownerId: null }));
    expect(unauthenticated.status).toBe(401);
    const pdf = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=pdf'));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toContain('.pdf"');
    const pdfBytes = Buffer.from(await pdf.arrayBuffer());
    expect(pdfBytes.subarray(0, 8).toString('ascii')).toBe('%PDF-1.7');
    expect((await extractPdfText(pdfBytes)).text).toContain('Jordan Taylor');
    const atsPdf = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=pdf&template=ats'));
    const executivePdf = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=pdf&template=executive'));
    expect(atsPdf.status).toBe(200);
    expect(executivePdf.status).toBe(200);
    expect(Buffer.compare(Buffer.from(await atsPdf.arrayBuffer()), Buffer.from(await executivePdf.arrayBuffer()))).not.toBe(0);
    const docx = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=docx'));
    expect(docx.status).toBe(200);
    expect(docx.headers.get('content-type')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
    const docxBytes = Buffer.from(await docx.arrayBuffer());
    expect(docxBytes.readUInt32LE(0)).toBe(0x04034b50);
    const documentXml = readDocxEntry(docxBytes, 'word/document.xml');
    expect(documentXml).toContain('Jordan Taylor');
    expect(documentXml).toContain('Retail Associate - Northstar Market');
    const executiveDocx = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=docx&template=executive'));
    expect(executiveDocx.status).toBe(200);
    const executiveStyles = readDocxEntry(Buffer.from(await executiveDocx.arrayBuffer()), 'word/styles.xml');
    expect(executiveStyles).toContain('w:color w:val="40516D"');
    const badFormat = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=html'));
    expect(badFormat.status).toBe(400);

    const changedContent = { ...generatedBody.tailoring.content, summary: generatedBody.tailoring.content.summary + '\nAdditional customer-facing experience.' };
    const savedDraft = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: changedContent, status: 'draft', expectedVersion: 2, changeNote: 'Added a verified customer-service example' })
    }));
    const savedDraftBody = await savedDraft.json() as { tailoring: { version: number; analysis: { requirementCoverage: Array<{requirement: string; supported: boolean; status?: 'supported' | 'not_supported' | 'unknown'}>; jobTermsNotFoundInProfile: string[] } } };
    expect(savedDraftBody.tailoring.version).toBe(3);
    expect(savedDraftBody.tailoring.analysis.requirementCoverage.find((item) => item.requirement === 'Data entry'))
      .toMatchObject({ supported: false, status: 'not_supported' });
    expect(savedDraftBody.tailoring.analysis.jobTermsNotFoundInProfile).toContain('Data entry');

    const reconfirmed = await saveTailoring(event('PUT', '/api/resume-tailorings/' + generatedBody.tailoring.id, {
      body: JSON.stringify({ content: changedContent, status: 'confirmed', reviewed: true, expectedVersion: 3 })
    }));
    expect((await reconfirmed.json() as { tailoring: { version: number; status: string } }).tailoring).toMatchObject({ version: 4, status: 'confirmed' });
    const historicalPdf = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=pdf&version=4'));
    expect(historicalPdf.status).toBe(200);
    const draftRevisionExport = await exportTailoring(event('GET', '/api/resume-tailorings/' + generatedBody.tailoring.id + '/export?format=pdf&version=1'));
    expect(draftRevisionExport.status).toBe(409);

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
      body: JSON.stringify({ content: restoredBody.tailoring.content, status: 'draft', expectedVersion: 5 })
    }));
    expect((await unchangedSave.json() as { tailoring: { version: number } }).tailoring.version).toBe(5);

    getDatabase().sqlite.prepare('UPDATE resume_profiles SET profile_json = ? WHERE id = 1')
      .run(JSON.stringify({ ...profile, summary: profile.summary + ' Updated profile.' }));
    expect(getResumeTailoring(generatedBody.tailoring.id).stale.profileChanged).toBe(true);
    getDatabase().sqlite.prepare('UPDATE job_postings SET description_text = ? WHERE id = ?')
      .run('Updated requirements: customer service and scheduling.', jobId);
    expect(getResumeTailoring(generatedBody.tailoring.id).stale.jobChanged).toBe(true);

  }, 20_000);
});
