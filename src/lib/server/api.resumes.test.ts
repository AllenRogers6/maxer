import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { GET as listResumes, POST as uploadResume } from '../../routes/api/resumes/+server.js';
import { DELETE as deleteResume, GET as downloadResume } from '../../routes/api/resumes/[id]/+server.js';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';
import { MAX_RESUME_BYTES } from './resumes.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, options: { ownerId?: number | null; body?: BodyInit } = {}): never {
  const url = new URL(path, 'http://127.0.0.1:4173');
  return {
    locals: { ownerId: options.ownerId === undefined ? 1 : options.ownerId },
    request: new Request(url, options.body === undefined ? { method } : { method, body: options.body }),
    params: { id: path.split('/').pop() ?? '' },
    url,
    cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
  } as never;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function pdfBytes(): ArrayBuffer {
  return toArrayBuffer(new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'));
}

function makeDocx(entries: Array<[string, string]>): ArrayBuffer {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let localOffset = 0;
  for (const [name, content] of entries) {
    const nameBytes = Buffer.from(name);
    const data = Buffer.from(content);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt32LE(0, 14);
    localHeader.writeUInt32LE(data.length, 18);
    localHeader.writeUInt32LE(data.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    local.push(localHeader, nameBytes, data);

    const directoryHeader = Buffer.alloc(46);
    directoryHeader.writeUInt32LE(0x02014b50, 0);
    directoryHeader.writeUInt16LE(20, 4);
    directoryHeader.writeUInt16LE(20, 6);
    directoryHeader.writeUInt32LE(0, 16);
    directoryHeader.writeUInt32LE(data.length, 20);
    directoryHeader.writeUInt32LE(data.length, 24);
    directoryHeader.writeUInt16LE(nameBytes.length, 28);
    directoryHeader.writeUInt32LE(localOffset, 42);
    central.push(directoryHeader, nameBytes);
    localOffset += localHeader.length + nameBytes.length + data.length;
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
  it('requires authentication for listing and upload', async () => {
    expect((await listResumes(event('GET', '/api/resumes', { ownerId: null }))).status).toBe(401);
    expect((await uploadResume(event('POST', '/api/resumes', {
      ownerId: null,
      body: multipart(new File([pdfBytes()], 'resume.pdf', { type: 'application/pdf' }))
    }))).status).toBe(401);
  });

  it('stores, lists, downloads, verifies, and deletes a private PDF', async () => {
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([pdfBytes()], '../Candidate Resume.pdf', { type: 'application/pdf' }))
    }));
    expect(uploaded.status).toBe(201);
    const uploadBody = await uploaded.json() as { resume: { id: string; filename: string; sha256: string } };
    expect(uploadBody.resume.filename).toBe('Candidate Resume.pdf');
    expect(uploadBody.resume.sha256).toMatch(/^[a-f0-9]{64}$/);

    const directory = resolve(testDirectory!, 'resumes');
    expect(statSync(directory).mode & 0o777).toBe(0o700);
    const files = readdirSync(directory);
    expect(files).toEqual([uploadBody.resume.id + '.pdf']);
    expect(statSync(join(directory, files[0]!)).mode & 0o777).toBe(0o600);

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
    expect(existsSync(join(directory, files[0]!))).toBe(false);
    expect((await downloadResume(event('GET', '/api/resumes/' + uploadBody.resume.id))).status).toBe(404);
  });

  it('accepts well-formed DOCX packages and rejects spoofed, mismatched, unsupported, and oversized files', async () => {
    const docx = makeDocx([
      ['[Content_Types].xml', '<Types/>'],
      ['word/document.xml', '<document/>']
    ]);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([docx], 'resume.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
    }))).status).toBe(201);

    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([new Uint8Array([1, 2, 3])], 'spoofed.pdf', { type: 'application/pdf' }))
    }))).status).toBe(400);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([pdfBytes()], 'resume.docx', { type: 'application/pdf' }))
    }))).status).toBe(400);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([pdfBytes()], 'resume.txt', { type: 'text/plain' }))
    }))).status).toBe(400);
    expect((await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([toArrayBuffer(new Uint8Array(MAX_RESUME_BYTES + 1))], 'large.pdf', { type: 'application/pdf' }))
    }))).status).toBe(413);
  });

  it('blocks unauthenticated download and deletion', async () => {
    const uploaded = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([pdfBytes()], 'private.pdf', { type: 'application/pdf' }))
    }));
    const body = await uploaded.json() as { resume: { id: string } };
    expect((await downloadResume(event('GET', '/api/resumes/' + body.resume.id, { ownerId: null }))).status).toBe(401);
    expect((await deleteResume(event('DELETE', '/api/resumes/' + body.resume.id, { ownerId: null }))).status).toBe(401);
  });

  it('enforces the per-workspace document count limit', async () => {
    for (let index = 0; index < 20; index += 1) {
      const response = await uploadResume(event('POST', '/api/resumes', {
        body: multipart(new File([pdfBytes()], 'resume-' + index + '.pdf', { type: 'application/pdf' }))
      }));
      expect(response.status).toBe(201);
    }
    const overflow = await uploadResume(event('POST', '/api/resumes', {
      body: multipart(new File([pdfBytes()], 'resume-overflow.pdf', { type: 'application/pdf' }))
    }));
    expect(overflow.status).toBe(409);
  });
});
