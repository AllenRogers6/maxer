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
    request: new Request('http://127.0.0.1/api/jobs/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-job-import-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('single job posting import API', () => {
  it('requires owner authentication', async () => {
    expect((await POST(request(null, { url: 'https://careers.example.test/jobs/1' }))).status).toBe(401);
  });

  it('rejects invalid payloads without making an outbound request', async () => {
    expect((await POST(request(1, { url: 'not a URL' }))).status).toBe(400);
    expect((await POST(request(1, { url: 'https://careers.example.test/jobs/1', extra: true }))).status).toBe(400);
  });

  it('refuses insecure and scraping-restricted posting hosts', async () => {
    const insecure = await POST(request(1, { url: 'http://careers.example.test/jobs/1' }));
    expect(insecure.status).toBe(422);
    expect((await insecure.json()).error).toMatch(/HTTPS/);

    const restricted = await POST(request(1, { url: 'https://www.linkedin.com/jobs/view/123' }));
    expect(restricted.status).toBe(422);
    expect((await restricted.json()).error).toMatch(/prohibit unauthorized scraping/i);
  });
});
