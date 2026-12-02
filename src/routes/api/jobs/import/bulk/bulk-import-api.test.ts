import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { POST } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function request(ownerId: number | null, body: unknown): never {
  return {
    locals: { ownerId },
    request: new Request('http://127.0.0.1/api/jobs/import/bulk', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  } as never;
}

function streamedRequest(ownerId: number | null, chunks: Uint8Array[], headers: HeadersInit = {}): never {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    }
  });
  return { locals: { ownerId }, request: { headers: new Headers(headers), body } } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-bulk-import-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('bulk user job imports', () => {
  it('requires owner authentication', async () => {
    expect((await POST(request(null, { format: 'csv', content: 'title,url\nSupport,https://jobs.example.test/1' }))).status).toBe(401);
  });

  it('imports CSV rows, preserves quoted commas, and reports invalid rows', async () => {
    const response = await POST(request(1, {
      format: 'csv',
      content: [
        'title,company,location,url,description',
        '"Customer Support, Associate","Example Retail","Minneapolis, MN",https://jobs.example.test/1,"Answer customer questions, resolve issues."',
        'Invalid row,Example Retail,,http://jobs.example.test/2,'
      ].join('\n')
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ ok: true, imported: 1, rejected: 1 });
    const job = getDatabase().sqlite.prepare(
      "SELECT title, employer_name AS employerName, location_text AS locationText FROM job_postings WHERE manual_url = ?"
    ).get('https://jobs.example.test/1');
    expect(job).toEqual({
      title: 'Customer Support, Associate',
      employerName: 'Example Retail',
      locationText: 'Minneapolis, MN'
    });
  });

  it('imports Netscape browser bookmark exports without crawling the target sites', async () => {
    const response = await POST(request(1, {
      format: 'bookmarks',
      content: '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><DT><A HREF="https://careers.example.test/jobs/42">Warehouse Associate</A></DT></DL>'
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ ok: true, imported: 1, rejected: 0 });
    expect(getDatabase().sqlite.prepare(
      'SELECT title, employer_name AS employerName FROM job_postings WHERE manual_url = ?'
    ).get('https://careers.example.test/jobs/42')).toEqual({
      title: 'Warehouse Associate',
      employerName: 'careers.example.test'
    });
  });

  it('rejects oversized imports and malformed CSV headers', async () => {
    expect((await POST(request(1, { format: 'csv', content: 'name,link\nSupport,https://jobs.example.test/1' }))).status).toBe(400);
    expect((await POST(request(1, { format: 'csv', content: 'x'.repeat(2 * 1024 * 1024 + 1) }))).status).toBe(413);
  });


  it('parses escaped quotes and line breaks in CSV fields', async () => {
    const response = await POST(request(1, {
      format: 'csv',
      content: [
        'title,company,location,url,description',
        '"Customer Support, Associate","Example Retail","Minneapolis, MN",https://jobs.example.test/with-newlines,"First line',
        'Said ""hello"" to customers."'
      ].join('\n')
    }));
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ imported: 1, rejected: 0 });
    expect(getDatabase().sqlite.prepare(
      'SELECT description_text AS description FROM job_postings WHERE manual_url = ?'
    ).get('https://jobs.example.test/with-newlines')).toMatchObject({
      description: expect.stringContaining('hello')
    });
  });

  it('rejects CSV rows with excessive column counts', async () => {
    const columns = Array.from({ length: 63 }, () => 'unused').join(',');
    const content = [
      'title,url,' + columns,
      'Customer Support,https://jobs.example.test/too-many-columns,' + columns
    ].join('\\n');
    const response = await POST(request(1, { format: 'csv', content }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: 'A CSV import can contain at most 64 columns.'
    });
  });

  it('enforces the UTF-8 byte limit rather than JavaScript string length', async () => {
    const content = '💠'.repeat(530_000);
    expect(content.length).toBeLessThan(2 * 1024 * 1024);
    expect(Buffer.byteLength(content, 'utf8')).toBeGreaterThan(2 * 1024 * 1024);
    const response = await POST(request(1, { format: 'csv', content }));
    expect(response.status).toBe(413);
  });

  it('rejects malformed CSV quoting and imports exceeding the row limit', async () => {
    for (const content of [
      'title,company,url\n"Customer Support,Example Retail,https://jobs.example.test/quoted',
      'title,company,url\nSupport "Associate",Example Retail,https://jobs.example.test/embedded-quote',
      'title,company,url\n"Support"unexpected,Example Retail,https://jobs.example.test/after-quote'
    ]) {
      expect((await POST(request(1, { format: 'csv', content }))).status).toBe(400);
    }

    const rows = ['title,company,url', ...Array.from({ length: 501 }, (_, index) =>
      'Support ' + index + ',Example Retail,https://jobs.example.test/row-' + index
    )].join('\n');
    const tooMany = await POST(request(1, { format: 'csv', content: rows }));
    expect(tooMany.status).toBe(400);
  });


  it('bounds streamed request bodies even without a Content-Length header', async () => {
    const requestLimit = 2 * 1024 * 1024 * 6 + 64 * 1024;
    const declared = streamedRequest(1, [], { 'content-length': String(requestLimit + 1) });
    expect((await POST(declared)).status).toBe(413);

    const streamed = streamedRequest(1, [new Uint8Array(requestLimit + 1)]);
    expect((await POST(streamed)).status).toBe(413);
  });

  it('returns a client error for a truncated JSON request body', async () => {
    const malformed = streamedRequest(1, [new TextEncoder().encode('{"format":"csv",')]);
    expect((await POST(malformed)).status).toBe(400);
  });
});
