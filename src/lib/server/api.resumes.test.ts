import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { GET as listResumes, POST as uploadResume } from '../../routes/api/resumes/+server.js';
import { DELETE as deleteResume, GET as downloadResume } from '../../routes/api/resumes/[id]/+server.js';
import { POST as extractResume, PUT as confirmProfile } from '../../routes/api/resumes/[id]/extract/+server.js';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';
import { GET as getManualProfile, PUT as updateManualProfile } from '../../routes/api/profile/+server.js';
import { confirmResumeProfile, getConfirmedResumeProfile, listResumeDocuments, MAX_RESUME_BYTES, updateConfirmedResumeProfile } from './resumes.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, options: { ownerId?: number | null; body?: BodyInit } = {}): never {
  const url = new URL(path, 'http://127.0.0.1:4173');
  return {
    locals: { ownerId: options.ownerId === undefined ? 1 : options.ownerId },
    request: new Request(url, options.body === undefined ? { method } : { method, body: options.body }),
    params: { id: path.split('/').filter(Boolean)[2] ?? '' },
    url,
    cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
  } as never;
}

function streamedUpload(ownerId: number | null, chunks: Uint8Array[], headers: HeadersInit = {}): never {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    }
  });
  return {
    locals: { ownerId },
    request: { headers: new Headers(headers), body, url: 'http://127.0.0.1/api/resumes' }
  } as never;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function makeMultiPagePdf(pageCount: number): ArrayBuffer {
  const pageIds = Array.from({ length: pageCount }, (_, index) => 3 + index * 2);
  const fontId = 3 + pageCount * 2;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [' + pageIds.map((id) => id + ' 0 R').join(' ') + '] /Count ' + pageCount + ' >>'
  ];
  for (let index = 0; index < pageCount; index += 1) {
    const pageId = pageIds[index]!;
    const contentId = pageId + 1;
    const stream = 'BT /F1 12 Tf 72 740 Td (Resume page ' + (index + 1) + ') Tj ET';
    objects.push(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ' + fontId + ' 0 R >> >> /Contents ' + contentId + ' 0 R >>',
      '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
    );
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let output = '%PDF-1.7\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(output, 'binary'));
    output += (index + 1) + ' 0 obj\n' + objects[index] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(output, 'binary');
  output += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) output += String(offset).padStart(10, '0') + ' 00000 n \n';
  output += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  return toArrayBuffer(Buffer.from(output, 'binary'));
}

function makePdf(lines: string[]): ArrayBuffer {
  const escape = (value: string) => value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  const commands = ['BT', '/F1 12 Tf', '72 740 Td'];
  for (let index = 0; index < lines.length; index += 1) {
    if (index > 0) commands.push('0 -18 Td');
    commands.push('(' + escape(lines[index] ?? '') + ') Tj');
  }
  commands.push('ET');
  const stream = commands.join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + Buffer.byteLength(stream) + ' >>\nstream\n' + stream + '\nendstream'
  ];
  let output = '%PDF-1.7\n';
  const offsets = [0];
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(Buffer.byteLength(output, 'binary'));
    output += (index + 1) + ' 0 obj\n' + objects[index] + '\nendobj\n';
  }
  const xrefOffset = Buffer.byteLength(output, 'binary');
  output += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) output += String(offset).padStart(10, '0') + ' 00000 n \n';
  output += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF\n';
  return toArrayBuffer(Buffer.from(output, 'binary'));
}

function makeDocx(entries: Array<[string, string]>): ArrayBuffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let localOffset = 0;
  for (const [name, content] of entries) {
    const nameBytes = Buffer.from(name);
    const bytes = Buffer.from(content);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(bytes.length, 18);
    localHeader.writeUInt32LE(bytes.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    local.push(localHeader, nameBytes, bytes);

    const directoryHeader = Buffer.alloc(46);
    directoryHeader.writeUInt32LE(0x02014b50, 0);
    directoryHeader.writeUInt16LE(20, 4);
    directoryHeader.writeUInt16LE(20, 6);
    directoryHeader.writeUInt32LE(0, 16);
    directoryHeader.writeUInt32LE(bytes.length, 20);
    directoryHeader.writeUInt32LE(bytes.length, 24);
    directoryHeader.writeUInt16LE(nameBytes.length, 28);
    directoryHeader.writeUInt32LE(localOffset, 42);
    central.push(directoryHeader, nameBytes);
    localOffset += localHeader.length + nameBytes.length + bytes.length;
  }
  const centralBytes = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBytes.length, 12);
  end.writeUInt32LE(localOffset, 16);
  return toArrayBuffer(Buffer.concat([...local, centralBytes, end]));
}

function multipart(file: File): FormData {
  const body = new FormData();
  body.set('file', file);
  return body;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resumes-api-'));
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

describe('private resume document API', () => {
  it('saves manual profile edits including the phone dialing country', async () => {
    const response = await updateManualProfile(event('PUT', '/api/profile', {
      body: JSON.stringify({
        fullName: 'Jane Doe',
        firstName: 'Jane',
        lastName: 'Doe',
        email: 'jane@example.com',
        phone: '+1 612 555 0108',
        phoneCountry: 'US',
        location: 'Bloomington, MN',
        summary: '',
        skills: 'Scheduling\nCustomer support',
        experience: '',
        education: '',
        certifications: '',
        city: 'Bloomington',
        state: 'MN',
        postalCode: '55420',
        country: 'United States',
        reviewed: true
      })
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      confirmed: true,
      persisted: true,
      profile: {
        phoneCountry: 'US',
        country: 'United States',
        firstName: 'Jane',
        middleName: '',
        middleInitial: '',
        lastName: 'Doe',
        nameSuffix: ''
      }
    });
    expect(getConfirmedResumeProfile()).toMatchObject({
      phone: '+1 612 555 0108',
      phoneCountry: 'US',
      country: 'United States'
    });
    const manualEvidence = getDatabase().sqlite.prepare(
      'SELECT origin, verification_status AS verificationStatus, confirmed_at AS confirmedAt FROM resume_profile_entries WHERE section = ? ORDER BY sort_order'
    ).all('skills') as Array<{ origin: string; verificationStatus: string; confirmedAt: string }>;
    expect(manualEvidence).toHaveLength(2);
    expect(manualEvidence.every((entry) => entry.origin === 'manual' && entry.verificationStatus === 'confirmed' && Boolean(entry.confirmedAt))).toBe(true);

    const readback = await getManualProfile(event('GET', '/api/profile'));
    expect(readback.status).toBe(200);
    expect(readback.headers.get('cache-control')).toBe('private, no-store');
    expect(await readback.json()).toMatchObject({
      persisted: true,
      profile: { fullName: 'Jane Doe', phoneCountry: 'US', postalCode: '55420' }
    });
    expect((await getManualProfile(event('GET', '/api/profile', { ownerId: null }))).status).toBe(401);
  });

  it('requires authentication for listing and upload', async () => {
    expect((await listResumes(event('GET', '/api/resumes', { ownerId: null }))).status).toBe(401);
    expect((await uploadResume(event('POST', '/api/resumes', {
      ownerId: null,
      body: multipart(new File([makePdf(['Private Test'])], 'resume.pdf', { type: 'application/pdf' }))
    }))).status).toBe(401);
  });

  it('stores, lists, downloads, verifies, and deletes a private PDF', async () => {
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([makePdf(['Jane Doe'])], '../Candidate Resume.pdf', { type: 'application/pdf' }))
    }));
    expect(uploaded.status).toBe(201);
    const uploadBody = await uploaded.json() as { resume: { id: string; filename: string; sha256: string } };
    expect(uploadBody.resume.filename).toBe('Candidate Resume.pdf');
    expect(uploadBody.resume.sha256).toMatch(/^[a-f0-9]{64}$/);

    const directory = resolve(testDirectory!, 'resumes');
    expect(statSync(directory).mode & 0o777).toBe(0o700);
    const stored = readdirSync(directory);
    expect(stored).toEqual([uploadBody.resume.id + '.pdf']);
    expect(statSync(join(directory, stored[0]!)).mode & 0o777).toBe(0o600);

    const listed = await listResumes(event('GET', '/api/resumes'));
    const listBody = await listed.json() as { resumes: Array<{ id: string; filename: string }> };
    expect(listBody.resumes).toHaveLength(1);
    expect(listBody.resumes[0]).toMatchObject({ id: uploadBody.resume.id, filename: 'Candidate Resume.pdf' });

    const downloaded = await downloadResume(event('GET', '/api/resumes/' + uploadBody.resume.id));
    expect(downloaded.status).toBe(200);
    expect(downloaded.headers.get('content-disposition')).toContain('attachment');
    expect(downloaded.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new TextDecoder().decode(await downloaded.arrayBuffer())).toContain('%PDF-1.7');

    const removed = await deleteResume(event('DELETE', '/api/resumes/' + uploadBody.resume.id));
    expect(removed.status).toBe(200);
    expect((await listResumes(event('GET', '/api/resumes'))).status).toBe(200);
    expect(existsSync(join(directory, stored[0]!))).toBe(false);
    expect((await downloadResume(event('GET', '/api/resumes/' + uploadBody.resume.id))).status).toBe(404);
  });

  it('extracts PDF fields locally and only saves the edited, confirmed profile', async () => {
    const lines = [
      'Jane Doe',
      'Bloomington, MN 55420',
      'jane.doe@example.com',
      '(612) 555-0108',
      'Professional Summary',
      'Customer service professional with retail experience.',
      'Skills',
      'Customer service, Microsoft Excel, Point of Sale',
      'Work Experience',
      'Customer Support Associate - Acme Retail',
      'May 2024 - Present',
      'Assisted customers and processed 40 transactions daily.',
      'Education',
      'High School Diploma - Bloomington High School',
      'Certifications & Licenses',
      'CPR and First Aid, OSHA 10-Hour General Industry'
    ];
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([makePdf(lines)], 'jane-resume.pdf', { type: 'application/pdf' }))
    }));
    const uploadBody = await uploaded.json() as { resume: { id: string } };

    const extracted = await extractResume(event('POST', '/api/resumes/' + uploadBody.resume.id + '/extract'));
    expect(extracted.status).toBe(200);
    const extractionBody = await extracted.json() as { extraction: { profile: Record<string, string>; format: string } };
    expect(extractionBody.extraction.format).toBe('PDF');
    expect(extractionBody.extraction.profile).toMatchObject({
      fullName: 'Jane Doe',
      email: 'jane.doe@example.com',
      phone: '(612) 555-0108',
      location: 'Bloomington, MN 55420'
    });
    expect(extractionBody.extraction.profile.skills).toContain('Microsoft Excel');
    expect(extractionBody.extraction.profile.skills).toContain('Point of Sale');
    expect(extractionBody.extraction.profile.experience).toContain('Customer Support Associate');
    expect(extractionBody.extraction.profile.experience).toContain('40 transactions daily');
    expect(extractionBody.extraction.profile.education).toContain('High School Diploma');
    expect(extractionBody.extraction.profile.education).not.toContain('CPR');
    expect(extractionBody.extraction.profile.certifications).toContain('CPR and First Aid');
    expect(extractionBody.extraction.profile.certifications).toContain('OSHA 10-Hour General Industry');

    expect((await (await listResumes(event('GET', '/api/resumes'))).json() as { resumes: unknown[] }).resumes).toHaveLength(1);
    expect(getDatabase().sqlite.prepare('SELECT id FROM resume_profiles').all()).toHaveLength(0);

    const profile = { ...extractionBody.extraction.profile, fullName: 'Jane Example', phoneCountry: 'US' } as ExtractedResumeProfile & { phoneCountry: string };
    const unconfirmed = await confirmProfile(event('PUT', '/api/resumes/' + uploadBody.resume.id + '/extract', { body: JSON.stringify(profile) }));
    expect(unconfirmed.status).toBe(400);
    expect(getDatabase().sqlite.prepare('SELECT id FROM resume_profiles').all()).toHaveLength(0);

    const saved = await confirmProfile(event('PUT', '/api/resumes/' + uploadBody.resume.id + '/extract', { body: JSON.stringify({ ...profile, reviewed: true }) }));
    expect(saved.status).toBe(200);
    const savedBody = await saved.json() as { profile: { fullName: string }; confirmed: boolean };
    expect(savedBody).toMatchObject({
      confirmed: true,
      profile: {
        fullName: 'Jane Example',
        phoneCountry: 'US',
        firstName: '',
        middleName: '',
        middleInitial: '',
        lastName: '',
        nameSuffix: ''
      }
    });
    expect(getDatabase().sqlite.prepare('SELECT source_resume_id FROM resume_profiles WHERE id = 1').get())
      .toMatchObject({ source_resume_id: uploadBody.resume.id });
    const importedEvidence = getDatabase().sqlite.prepare(
      'SELECT section, value, source_resume_id AS sourceResumeId, origin, verification_status AS verificationStatus, confirmed_at AS confirmedAt FROM resume_profile_entries ORDER BY section, sort_order'
    ).all() as Array<{ section: string; value: string; sourceResumeId: string | null; origin: string; verificationStatus: string; confirmedAt: string }>;
    expect(importedEvidence.length).toBeGreaterThan(0);
    expect(importedEvidence.every((entry) =>
      entry.origin === 'resume_import' &&
      entry.verificationStatus === 'confirmed' &&
      entry.sourceResumeId === uploadBody.resume.id &&
      Boolean(entry.confirmedAt)
    )).toBe(true);

    const editedProfile = {
      ...profile,
      skills: profile.skills.replace('Point of Sale', 'Retail POS') + '\nCustomer relationship management'
    };
    updateConfirmedResumeProfile(editedProfile as unknown as ExtractedResumeProfile);
    const updatedEvidence = getDatabase().sqlite.prepare(
      'SELECT value, source_resume_id AS sourceResumeId, origin, verification_status AS verificationStatus FROM resume_profile_entries WHERE section = ? ORDER BY sort_order'
    ).all('skills') as Array<{ value: string; sourceResumeId: string | null; origin: string; verificationStatus: string }>;
    expect(updatedEvidence.find((entry) => entry.value === 'Microsoft Excel')).toMatchObject({
      sourceResumeId: uploadBody.resume.id,
      origin: 'resume_import',
      verificationStatus: 'confirmed'
    });
    expect(updatedEvidence.find((entry) => entry.value === 'Retail POS')).toMatchObject({
      sourceResumeId: uploadBody.resume.id,
      origin: 'resume_import',
      verificationStatus: 'updated_after_confirmation'
    });
    expect(updatedEvidence.find((entry) => entry.value === 'Customer relationship management')).toMatchObject({
      sourceResumeId: null,
      origin: 'manual',
      verificationStatus: 'confirmed'
    });

    confirmResumeProfile(uploadBody.resume.id, profile as ExtractedResumeProfile);
    const reimportedEvidence = getDatabase().sqlite.prepare(
      'SELECT source_resume_id AS sourceResumeId, origin, verification_status AS verificationStatus FROM resume_profile_entries'
    ).all() as Array<{ sourceResumeId: string | null; origin: string; verificationStatus: string }>;
    expect(reimportedEvidence.length).toBeGreaterThan(0);
    expect(reimportedEvidence.every((entry) =>
      entry.sourceResumeId === uploadBody.resume.id &&
      entry.origin === 'resume_import' &&
      entry.verificationStatus === 'confirmed'
    )).toBe(true);
  }, 15000);

  it('extracts DOCX text without parsing or executing document markup', async () => {
    const xml = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      '<w:p><w:r><w:t>Jordan Taylor</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>jordan@example.com</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Skills</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Customer service, Scheduling, Excel</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Work History</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Office Assistant - Northstar Clinic</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>2023 - 2025</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Education</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Associate of Arts - Normandale College</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>Licenses &amp; Certifications</w:t></w:r></w:p>' +
      '<w:p><w:r><w:t>CPR, ServSafe Food Handler</w:t></w:r></w:p>' +
      '</w:body></w:document>'; 
    const docx = makeDocx([
      ['[Content_Types].xml', '<Types/>'],
      ['word/document.xml', xml]
    ]);
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([docx], 'jordan-resume.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
    }));
    const body = await uploaded.json() as { resume: { id: string } };
    const extracted = await extractResume(event('POST', '/api/resumes/' + body.resume.id + '/extract'));
    expect(extracted.status).toBe(200);
    const result = await extracted.json() as { extraction: { profile: Record<string, string>; format: string } };
    expect(result.extraction.format).toBe('DOCX');
    expect(result.extraction.profile.fullName).toBe('Jordan Taylor');
    expect(result.extraction.profile.email).toBe('jordan@example.com');
    expect(result.extraction.profile.skills).toContain('Scheduling');
    expect(result.extraction.profile.skills).toContain('Excel');
    expect(result.extraction.profile.experience).toContain('Office Assistant - Northstar Clinic');
    expect(result.extraction.profile.education).toContain('Associate of Arts');
    expect(result.extraction.profile.education).not.toContain('ServSafe');
    expect(result.extraction.profile.certifications).toContain('ServSafe Food Handler');

  });

  it('accepts well-formed DOCX packages and rejects spoofed, mismatched, unsupported, and oversized files', async () => {
    const docx = makeDocx([
      ['[Content_Types].xml', '<Types/>'],
      ['word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Resume text</w:t></w:r></w:p></w:body></w:document>']
    ]);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([docx], 'resume.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
    }))).status).toBe(201);

    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([new Uint8Array([1, 2, 3])], 'spoofed.pdf', { type: 'application/pdf' }))
    }))).status).toBe(400);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([makePdf(['Resume'])], 'resume.docx', { type: 'application/pdf' }))
    }))).status).toBe(400);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([makePdf(['Resume'])], 'resume.txt', { type: 'text/plain' }))
    }))).status).toBe(400);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([new Uint8Array(MAX_RESUME_BYTES + 1)], 'large.pdf', { type: 'application/pdf' }))
    }))).status).toBe(413);
  });


  it('rejects DOCX archives that exceed the supported entry count before storage', async () => {
    const entries: Array<[string, string]> = [
      ['[Content_Types].xml', '<Types/>'],
      ['word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Valid resume text</w:t></w:r></w:p></w:body></w:document>'],
      ...Array.from({ length: 511 }, (_, index) => ['custom/metadata-' + index + '.xml', '<metadata/>'] as [string, string])
    ];
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([makeDocx(entries)], 'oversized-archive.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      }))
    }));
    expect(uploaded.status).toBe(400);
    expect(await uploaded.json()).toMatchObject({
      error: 'The file contents are not a valid PDF or DOCX container.'
    });
    expect(listResumeDocuments()).toHaveLength(0);
  });



  it('rejects a corrupt DOCX central directory before storage', async () => {
    const archive = Buffer.from(makeDocx([
      ['[Content_Types].xml', '<Types/>'],
      ['word/document.xml', '<w:document><w:body><w:p><w:r><w:t>Valid resume text</w:t></w:r></w:p></w:body></w:document>']
    ]));
    archive.writeUInt32LE(0xffffffff, archive.length - 6);
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([archive], 'corrupt-archive.docx', {
        type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
      }))
    }));
    expect(uploaded.status).toBe(400);
    expect(await uploaded.json()).toMatchObject({
      error: 'The file contents are not a valid PDF or DOCX container.'
    });
    expect(listResumeDocuments()).toHaveLength(0);
  });

  it('rejects PDFs above the supported page count', async () => {
    const pdf = makeMultiPagePdf(26);
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([pdf], 'too-many-pages.pdf', { type: 'application/pdf' }))
    }));
    expect(uploaded.status).toBe(201);
    const body = await uploaded.json() as { resume: { id: string } };
    const extraction = await extractResume(event('POST', '/api/resumes/' + body.resume.id + '/extract'));
    expect(extraction.status).toBe(413);
    expect(await extraction.json()).toMatchObject({ error: 'PDF resumes must contain 25 pages or fewer.' });
  });


  it('blocks unauthenticated download, deletion, and parsing', async () => {
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([makePdf(['Private resume'])], 'private.pdf', { type: 'application/pdf' }))
    }));
    const body = await uploaded.json() as { resume: { id: string } };
    expect((await downloadResume(event('GET', '/api/resumes/' + body.resume.id, { ownerId: null }))).status).toBe(401);
    expect((await deleteResume(event('DELETE', '/api/resumes/' + body.resume.id, { ownerId: null }))).status).toBe(401);
    expect((await extractResume(event('POST', '/api/resumes/' + body.resume.id + '/extract', { ownerId: null }))).status).toBe(401);
  });

  it('enforces the per-workspace document count limit', async () => {
    for (let index = 0; index < 20; index += 1) {
      const response = await uploadResume(event('POST', '/api/resumes', {
        body: multipart(new File([makePdf(['Resume ' + index])], 'resume-' + index + '.pdf', { type: 'application/pdf' }))
      }));
      expect(response.status).toBe(201);
    }
    const overflow = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([makePdf(['Overflow'])], 'resume-overflow.pdf', { type: 'application/pdf' }))
    }));
    expect(overflow.status).toBe(409);
  });


  it('rejects multipart uploads containing extra fields or multiple files', async () => {
    const withExtraField = new FormData();
    withExtraField.set('file', new File([makePdf(['Resume'])], 'resume.pdf', { type: 'application/pdf' }));
    withExtraField.set('unexpected', 'extra');

    const withMultipleFiles = new FormData();
    withMultipleFiles.append('file', new File([makePdf(['Resume one'])], 'one.pdf', { type: 'application/pdf' }));
    withMultipleFiles.append('file', new File([makePdf(['Resume two'])], 'two.pdf', { type: 'application/pdf' }));

    expect((await uploadResume(event('POST', '/api/resumes', { body: withExtraField }))).status).toBe(400);
    expect((await uploadResume(event('POST', '/api/resumes', { body: withMultipleFiles }))).status).toBe(400);
    expect((await (await listResumes(event('GET', '/api/resumes'))).json() as { resumes: unknown[] }).resumes).toHaveLength(0);
  });

  it('bounds multipart request streams without relying on Content-Length', async () => {
    const requestLimit = MAX_RESUME_BYTES + 1024 * 1024;
    const declared = streamedUpload(1, [], { 'content-length': String(requestLimit + 1) });
    expect((await uploadResume(declared)).status).toBe(413);

    const streamed = streamedUpload(1, [new Uint8Array(requestLimit + 1)]);
    expect((await uploadResume(streamed)).status).toBe(413);
  });

  it('rejects malformed multipart bodies without storing a document', async () => {
    const response = await uploadResume(event('POST', '/api/resumes', { body: 'not a multipart form' }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'Upload must be a valid multipart form.' });
    expect((await (await listResumes(event('GET', '/api/resumes'))).json() as { resumes: unknown[] }).resumes).toHaveLength(0);
  });
});
