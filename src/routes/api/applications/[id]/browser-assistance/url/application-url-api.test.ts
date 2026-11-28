import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { getApplicationBrowserAssistanceState } from '#lib/server/browser-assistance.js';
import { POST } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
const applicationId = '00000000-0000-4000-8000-000000000123';

function request(ownerId: number | null, body?: unknown): Parameters<typeof POST>[0] {
  return {
    locals: { ownerId },
    params: { id: applicationId },
    request: new Request('http://127.0.0.1/api/applications/' + applicationId + '/browser-assistance/url', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {})
    })
  } as Parameters<typeof POST>[0];
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-browser-url-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const db = getDatabase().sqlite;
  const time = new Date().toISOString();
  db.prepare(`INSERT INTO job_postings (id, canonical_key, title, employer_name, first_seen_at, last_seen_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run('job-123', 'stripe|account executive|remote', 'Account Executive, Enterprise', 'Stripe', time, time);
  db.prepare(`INSERT INTO applications (id, job_posting_id, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)`).run(applicationId, 'job-123', 'saved', time, time);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application browser URL API', () => {
  it('requires authentication', async () => {
    const response = await POST(request(null, { url: 'https://boards.greenhouse.io/acme/jobs/12345' }));
    expect(response.status).toBe(401);
  });

  it('accepts public employer-hosted application URLs for assisted browsing', async () => {
    const response = await POST(request(1, { url: 'https://jobs.example-company.com/careers/role-123?source=maxer#apply' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, url: 'https://jobs.example-company.com/careers/role-123?source=maxer' });
    expect(getApplicationBrowserAssistanceState(applicationId)).toMatchObject({ supported: true, provider: 'custom' });
  });

  it('rejects local, private, and non-HTTPS destinations', async () => {
    const responses = await Promise.all(
      ['http://example.com/apply', 'https://localhost/apply', 'https://127.0.0.1/apply', 'https://internal.example.local/apply']
        .map((url) => POST(request(1, { url })))
    );
    for (const response of responses) expect(response.status).toBe(400);
  });

  it('stores a validated provider URL and enables the assisted browser for the application', async () => {
    const response = await POST(request(1, { url: 'https://boards.greenhouse.io/acme/jobs/12345?gh_src=test#apply' }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, url: 'https://boards.greenhouse.io/acme/jobs/12345?gh_src=test' });
    expect(getApplicationBrowserAssistanceState(applicationId)).toMatchObject({
      supported: true,
      url: 'https://boards.greenhouse.io/acme/jobs/12345?gh_src=test'
    });
    const stored = getDatabase().sqlite.prepare('SELECT browser_application_url FROM applications WHERE id = ?').get(applicationId) as { browser_application_url: string };
    expect(stored.browser_application_url).toBe('https://boards.greenhouse.io/acme/jobs/12345?gh_src=test');
  });

  it('returns not found for missing applications', async () => {
    const response = await POST({
      ...request(1, { url: 'https://jobs.lever.co/acme/job-id' }),
      params: { id: '00000000-0000-4000-8000-000000000999' }
    });
    expect(response.status).toBe(404);
  });
});
