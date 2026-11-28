import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob } from '#lib/server/jobs.js';
import { PATCH as updateJobDisposition } from './[id]/disposition/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(ownerId: number | null, jobId: string, body?: unknown): never {
  return {
    locals: { ownerId },
    params: { id: jobId },
    request: new Request('http://127.0.0.1/api/jobs/' + jobId + '/disposition', {
      method: 'PATCH',
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

function createJob() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  return addManualJob({
    title: 'Store Associate',
    employerName: 'Disposition Fixture ' + suffix,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix
  });
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-job-disposition-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.exec('DELETE FROM job_dispositions; DELETE FROM recommendation_feedback; DELETE FROM recommendation_outcomes; DELETE FROM analytics_events; DELETE FROM audit_events; DELETE FROM job_postings;');
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('job disposition API state transitions', () => {
  it('requires authentication and validates request bodies before touching job state', async () => {
    const job = createJob();
    expect((await updateJobDisposition(event(null, job.id, { state: 'saved' }))).status).toBe(401);

    const malformed = {
      locals: { ownerId: 1 },
      params: { id: job.id },
      request: new Request('http://127.0.0.1/api/jobs/' + job.id + '/disposition', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: '{'
      })
    } as never;
    expect((await updateJobDisposition(malformed)).status).toBe(400);
    expect((await updateJobDisposition(event(1, job.id, { state: 'archived' }))).status).toBe(400);
    expect((await updateJobDisposition(event(1, job.id, { state: 'saved', unexpected: true }))).status).toBe(200);
  });

  it('persists saved, hidden, seen, and applied states and rejects missing jobs', async () => {
    const job = createJob();
    for (const state of ['saved', 'hidden', 'seen', 'applied'] as const) {
      const response = await updateJobDisposition(event(1, job.id, { state }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: true });
      expect(getDatabase().sqlite.prepare(
        'SELECT state FROM job_dispositions WHERE job_posting_id = ?'
      ).get(job.id)).toEqual({ state });
    }

    const missing = randomUUID();
    expect((await updateJobDisposition(event(1, missing, { state: 'saved' }))).status).toBe(404);
    expect(getDatabase().sqlite.prepare(
      'SELECT 1 FROM job_dispositions WHERE job_posting_id = ?'
    ).get(missing)).toBeUndefined();
  });
});
