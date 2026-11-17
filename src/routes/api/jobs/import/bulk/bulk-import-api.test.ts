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
});
