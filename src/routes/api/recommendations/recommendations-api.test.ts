import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addManualJob } from '#lib/server/jobs.js';
import { getDatabase } from '#lib/server/db/index.js';
import { POST as recordEvents } from './events/+server.js';
import { POST as submitFeedback } from './feedback/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, ownerId: number | null, body?: unknown): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId },
    url,
    request: new Request(url, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

function createJob(suffix: string): string {
  return addManualJob({
    title: 'Support Engineer ' + suffix,
    employerName: 'Recommendation Fixture ' + suffix,
    locationText: 'Bloomington, MN',
    url: `https://recommendations.example.test/jobs/${suffix}`,
    descriptionText: 'Provide customer support, troubleshoot desktop systems, and document technical issues.'
  }).id;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-recommendation-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('recommendation feedback and event APIs', () => {
  it('requires an authenticated owner for feedback and event writes', async () => {
    expect((await submitFeedback(event('POST', '/api/recommendations/feedback', null, {}))).status).toBe(401);
    expect((await recordEvents(event('POST', '/api/recommendations/events', null, { events: [] }))).status).toBe(401);
  });

  it('records an impression and click against a real job and links the click outcome to its impression', async () => {
    const jobId = createJob('click-flow');
    const sessionId = '00000000-0000-4000-8000-000000000011';
    const impressionId = '00000000-0000-4000-8000-000000000012';
    const response = await recordEvents(event('POST', '/api/recommendations/events', 1, {
      events: [
        {
          jobId,
          eventType: 'impression',
          section: 'for-you',
          position: 1,
          recommendationScore: 87,
          sessionId,
          impressionId,
          featureVector: { title: 0.8, location: 0.6 },
          dwellSeconds: 3
        },
        {
          jobId,
          eventType: 'click',
          section: 'for-you',
          position: 1,
          recommendationScore: 87,
          sessionId,
          impressionId,
          dwellSeconds: 9
        }
      ]
    }));

    expect(response.status).toBe(202);
    const database = getDatabase().sqlite;
    expect(database.prepare(
      'SELECT event_type AS eventType, section FROM recommendation_events WHERE job_posting_id = ? ORDER BY created_at, event_type'
    ).all(jobId)).toEqual([
      { eventType: 'click', section: 'for-you' },
      { eventType: 'impression', section: 'for-you' }
    ]);
    expect(database.prepare(
      "SELECT COUNT(*) AS count FROM recommendation_outcomes WHERE job_posting_id = ? AND outcome_type = 'clicked'"
    ).get(jobId)).toMatchObject({ count: 1 });
  });

  it('rejects malformed event batches and rolls back a partially inserted batch on a storage failure', async () => {
    const jobId = createJob('atomic-event-flow');
    const malformed = await recordEvents(event('POST', '/api/recommendations/events', 1, {
      events: [{ jobId, eventType: 'delete', section: 'for-you' }]
    }));
    expect(malformed.status).toBe(400);

    const database = getDatabase().sqlite;
    database.exec(`
      CREATE TRIGGER reject_recommendation_click
      BEFORE INSERT ON recommendation_events
      WHEN NEW.event_type = 'click'
      BEGIN
        SELECT RAISE(ABORT, 'forced recommendation write failure');
      END;
    `);
    try {
      const failed = await recordEvents(event('POST', '/api/recommendations/events', 1, {
        events: [
          { jobId, eventType: 'impression', section: 'for-you', sessionId: '00000000-0000-4000-8000-000000000013' },
          { jobId, eventType: 'click', section: 'for-you', sessionId: '00000000-0000-4000-8000-000000000013' }
        ]
      }));
      expect(failed.status).toBe(400);
      expect(database.prepare('SELECT COUNT(*) AS count FROM recommendation_events WHERE job_posting_id = ?').get(jobId))
        .toMatchObject({ count: 0 });
      expect(database.prepare('SELECT COUNT(*) AS count FROM recommendation_sessions WHERE id = ?')
        .get('00000000-0000-4000-8000-000000000013')).toMatchObject({ count: 0 });
    } finally {
      database.exec('DROP TRIGGER IF EXISTS reject_recommendation_click');
    }
  });

  it('persists feedback as a hidden disposition and returns a non-mutating preference suggestion', async () => {
    const jobId = createJob('feedback-flow');
    const response = await submitFeedback(event('POST', '/api/recommendations/feedback', 1, {
      jobId,
      reason: 'wrong_company'
    }));

    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toMatchObject({
      ok: true,
      suggestion: {
        kind: 'blocked-company',
        value: 'Recommendation Fixture feedback-flow'
      }
    });
    expect(getDatabase().sqlite.prepare(
      'SELECT state, reason FROM job_dispositions WHERE job_posting_id = ?'
    ).get(jobId)).toEqual({ state: 'hidden', reason: 'wrong_company' });
    expect(getDatabase().sqlite.prepare(
      "SELECT COUNT(*) AS count FROM recommendation_events WHERE job_posting_id = ? AND event_type = 'feedback'"
    ).get(jobId)).toMatchObject({ count: 1 });
  });

  it('distinguishes invalid feedback from a well-formed request for a missing job', async () => {
    const invalid = await submitFeedback(event('POST', '/api/recommendations/feedback', 1, {
      jobId: 'not-a-uuid', reason: 'wrong_company'
    }));
    expect(invalid.status).toBe(400);

    const missing = await submitFeedback(event('POST', '/api/recommendations/feedback', 1, {
      jobId: '00000000-0000-4000-8000-000000000099', reason: 'wrong_company'
    }));
    expect(missing.status).toBe(404);
  });
});