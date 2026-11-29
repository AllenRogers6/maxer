import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob } from '#lib/server/jobs.js';
import { POST as recordDecision } from './[id]/decision/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(ownerId: number | null, jobId: string, body?: unknown): never {
  return {
    locals: { ownerId },
    params: { id: jobId },
    request: new Request('http://127.0.0.1/api/jobs/' + jobId + '/decision', {
      method: 'POST',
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
    title: 'Decision API Fixture',
    employerName: 'Decision API ' + suffix,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix
  });
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-job-decision-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.exec(
    'DELETE FROM job_decision_events; DELETE FROM applications; DELETE FROM job_dispositions; ' +
    'DELETE FROM recommendation_outcomes; DELETE FROM progress_events; DELETE FROM progress_achievements; ' +
    'DELETE FROM audit_events; DELETE FROM job_postings;'
  );
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('job decision API', () => {
  it('requires authentication and rejects malformed, unknown, or oversized input', async () => {
    const job = createJob();
    expect((await recordDecision(event(null, job.id, { decision: 'interested' }))).status).toBe(401);

    const malformed = {
      locals: { ownerId: 1 },
      params: { id: job.id },
      request: new Request('http://127.0.0.1/api/jobs/' + job.id + '/decision', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{'
      })
    } as never;
    expect((await recordDecision(malformed)).status).toBe(400);
    expect((await recordDecision(event(1, job.id, { decision: 'later' }))).status).toBe(400);
    expect((await recordDecision(event(1, job.id, { decision: 'pass', unexpected: true }))).status).toBe(400);
    expect((await recordDecision(event(1, job.id, { decision: 'pass', reason: 'x'.repeat(501) }))).status).toBe(400);
    expect((await recordDecision(event(1, job.id, { decision: 'pass', reason: 'x'.repeat(500) }))).status).toBe(200);
  });

  it('stores a reasoned pass decision and returns 404 for missing jobs', async () => {
    const job = createJob();
    const response = await recordDecision(event(1, job.id, {
      decision: 'pass',
      reason: 'The posted schedule does not work.'
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, applicationId: null });
    expect(getDatabase().sqlite.prepare(
      'SELECT decision, reason FROM job_decision_events WHERE job_posting_id = ?'
    ).get(job.id)).toEqual({ decision: 'pass', reason: 'The posted schedule does not work.' });

    expect((await recordDecision(event(1, randomUUID(), { decision: 'interested' }))).status).toBe(404);
  });

  it('creates only an application tracker for an apply decision', async () => {
    const job = createJob();
    const response = await recordDecision(event(1, job.id, {
      decision: 'apply',
      reason: 'The qualifications and compensation look suitable.'
    }));
    const body = await response.json() as { applicationId?: string; ok?: boolean };
    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.applicationId).toBeTruthy();
    expect(getDatabase().sqlite.prepare(
      'SELECT status FROM applications WHERE id = ?'
    ).get(body.applicationId)).toEqual({ status: 'saved' });
  });
});
