import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob, createApplication } from '#lib/server/jobs.js';
import { updateApplicationReview } from '#lib/server/application-preparation.js';
import { GET as listSessions, POST as createSession } from './+server.js';
import { GET as getSession, PATCH as updateSession } from './[id]/+server.js';
import { POST as claimNext } from './[id]/next/+server.js';
import { PATCH as updateItem } from './[id]/items/[itemId]/+server.js';
import { POST as approveApplicationReview } from '../applications/[id]/review/+server.js';
import { GET as getAutoApply, POST as runAutoApply } from '../applications/[id]/auto-apply/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(
  method: string,
  path: string,
  params: Record<string, string> = {},
  body?: unknown,
  ownerId: number | null = 1
): never {
  return {
    locals: { ownerId },
    params,
    request: new Request('http://127.0.0.1' + path, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

function createApplicationFixture(): string {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const job = addManualJob({
    title: 'Customer Support Specialist',
    employerName: 'Northstar ' + suffix,
    locationText: 'Minneapolis, MN',
    url: 'https://boards.greenhouse.io/northstar' + suffix + '/jobs/123'
  });
  return createApplication(job.id).id;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-sessions-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.exec(
    'DELETE FROM application_session_items; DELETE FROM application_sessions; ' +
    'DELETE FROM applications; DELETE FROM job_postings; DELETE FROM application_adapters; DELETE FROM audit_events;'
  );
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application session API state transitions', () => {
  it('creates, pauses, resumes, claims, retries, and stops a prepared application queue', async () => {
    const applicationId = createApplicationFixture();
    updateApplicationReview(applicationId, 'approve');
    const created = await createSession(event('POST', '/api/application-sessions', {}, {
      applicationIds: [applicationId],
      mode: 'prepare',
      maxConcurrency: 1,
      dailyQuota: 4
    }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as {
      session: { id: string; status: string; items: Array<{ id: string; status: string; attempts: number }> };
    };
    const sessionId = createdBody.session.id;
    const itemId = createdBody.session.items[0]?.id;
    expect(createdBody.session.status).toBe('queued');
    expect(createdBody.session.items).toMatchObject([{ status: 'queued', attempts: 0 }]);
    if (!itemId) throw new Error('Expected a queued application item to be created.');

    const detail = await getSession(event('GET', '/api/application-sessions/' + sessionId, { id: sessionId }));
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({ session: { id: sessionId, items: [{ id: itemId }] } });

    const listed = await listSessions(event('GET', '/api/application-sessions'));
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject({ sessions: [{ id: sessionId }] });

    const duplicate = await createSession(event('POST', '/api/application-sessions', {}, {
      applicationIds: [applicationId],
      mode: 'prepare'
    }));
    expect(duplicate.status).toBe(409);

    const paused = await updateSession(event('PATCH', '/api/application-sessions/' + sessionId, { id: sessionId }, {
      action: 'pause'
    }));
    expect(paused.status).toBe(200);
    expect(await paused.json()).toMatchObject({
      session: { id: sessionId, status: 'paused', items: [{ id: itemId, status: 'paused' }] }
    });

    const resumed = await updateSession(event('PATCH', '/api/application-sessions/' + sessionId, { id: sessionId }, {
      action: 'resume'
    }));
    expect(resumed.status).toBe(200);
    expect(await resumed.json()).toMatchObject({
      session: { status: 'queued', items: [{ id: itemId, status: 'queued' }] }
    });

    const firstClaim = await claimNext(event('POST', '/api/application-sessions/' + sessionId + '/next', { id: sessionId }));
    expect(firstClaim.status).toBe(200);
    expect(await firstClaim.json()).toMatchObject({
      item: { id: itemId, status: 'preparing', attempts: 1 },
      session: { status: 'running' }
    });

    const concurrencyLimit = await claimNext(event('POST', '/api/application-sessions/' + sessionId + '/next', { id: sessionId }));
    expect(concurrencyLimit.status).toBe(409);

    const ready = await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId,
      itemId: itemId ?? ''
    }, { action: 'mark_ready' }));
    expect(ready.status).toBe(200);
    expect(await ready.json()).toEqual({ ok: true });

    const pausedForReview = await updateSession(event('PATCH', '/api/application-sessions/' + sessionId, { id: sessionId }, {
      action: 'pause'
    }));
    expect(await pausedForReview.json()).toMatchObject({
      session: { status: 'paused', items: [{ status: 'paused' }] }
    });

    const resumedForReview = await updateSession(event('PATCH', '/api/application-sessions/' + sessionId, { id: sessionId }, {
      action: 'resume'
    }));
    expect(await resumedForReview.json()).toMatchObject({
      session: { status: 'queued', items: [{ status: 'queued' }] }
    });

    const secondClaim = await claimNext(event('POST', '/api/application-sessions/' + sessionId + '/next', { id: sessionId }));
    expect(await secondClaim.json()).toMatchObject({ item: { status: 'preparing', attempts: 2 } });

    const failed = await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId,
      itemId: itemId ?? ''
    }, { action: 'failed', message: 'Simulated preparation failure.' }));
    expect(failed.status).toBe(200);

    const retried = await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId,
      itemId: itemId ?? ''
    }, { action: 'retry' }));
    expect(retried.status).toBe(200);

    const thirdClaim = await claimNext(event('POST', '/api/application-sessions/' + sessionId + '/next', { id: sessionId }));
    expect(await thirdClaim.json()).toMatchObject({ item: { status: 'preparing', attempts: 3 } });

    const stopped = await updateSession(event('PATCH', '/api/application-sessions/' + sessionId, { id: sessionId }, {
      action: 'stop'
    }));
    expect(await stopped.json()).toMatchObject({
      session: { status: 'stopped', items: [{ status: 'blocked' }] }
    });

    const afterStop = await claimNext(event('POST', '/api/application-sessions/' + sessionId + '/next', { id: sessionId }));
    expect(afterStop.status).toBe(409);
  });

  it('rejects unauthenticated, malformed, mismatched, and missing session operations', async () => {
    const applicationId = createApplicationFixture();
    expect((await listSessions(event('GET', '/api/application-sessions', {}, undefined, null))).status).toBe(401);
    expect((await createSession(event('POST', '/api/application-sessions', {}, {}, null))).status).toBe(401);
    expect((await getSession(event('GET', '/api/application-sessions/missing', { id: 'missing' }, undefined, null))).status).toBe(401);

    const invalid = await createSession(event('POST', '/api/application-sessions', {}, {
      applicationIds: [applicationId],
      mode: 'automatic'
    }));
    expect(invalid.status).toBe(400);

    const malformed = {
      locals: { ownerId: 1 },
      params: {},
      request: new Request('http://127.0.0.1/api/application-sessions', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{'
      })
    } as never;
    expect((await createSession(malformed)).status).toBe(400);

    const absent = randomUUID();
    expect((await getSession(event('GET', '/api/application-sessions/' + absent, { id: absent }))).status).toBe(404);
    expect((await updateSession(event('PATCH', '/api/application-sessions/' + absent, { id: absent }, {
      action: 'pause'
    }))).status).toBe(409);

    const created = await createSession(event('POST', '/api/application-sessions', {}, {
      applicationIds: [applicationId],
      mode: 'prepare'
    }));
    const body = await created.json() as { session: { id: string; items: Array<{ id: string }> } };
    const itemId = body.session.items[0]?.id ?? '';
    const wrongSessionId = randomUUID();
    expect((await updateItem(event('PATCH', '/api/application-sessions/' + wrongSessionId + '/items/' + itemId, {
      id: wrongSessionId,
      itemId
    }, { action: 'mark_ready' }))).status).toBe(404);
  });
});


describe('uncertain submission recovery through the API', () => {
  it('requires explicit not-submitted verification and a fresh final review before retry', async () => {
    const database = getDatabase().sqlite;
    const applicationId = createApplicationFixture();
    updateApplicationReview(applicationId, 'approve');

    const created = await createSession(event('POST', '/api/application-sessions', {}, {
      applicationIds: [applicationId],
      mode: 'prepare',
      maxConcurrency: 1,
      dailyQuota: 4
    }));
    const body = await created.json() as { session: { id: string; items: Array<{ id: string }> } };
    const sessionId = body.session.id;
    const itemId = body.session.items[0]!.id;
    await claimNext(event('POST', '/api/application-sessions/' + sessionId + '/next', { id: sessionId }));
    expect((await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId, itemId
    }, { action: 'mark_ready' }))).status).toBe(200);

    expect((await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId, itemId
    }, { action: 'needs_user', message: 'Synthetic submission result needs verification.' }))).status).toBe(200);

    const timestamp = new Date().toISOString();
    database.prepare(`
      INSERT INTO application_submission_runs (
        id, application_id, session_id, session_item_id, approval_hash, status,
        manual_review_confirmed_at, approved_at, started_at, review_snapshot_json,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'uncertain', ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(), applicationId, sessionId, itemId, 'b'.repeat(64),
      timestamp, timestamp, timestamp, JSON.stringify({ version: 1, synthetic: true }), timestamp, timestamp
    );

    const prematureResume = await updateSession(event('PATCH', '/api/application-sessions/' + sessionId, { id: sessionId }, {
      action: 'resume'
    }));
    expect(prematureResume.status).toBe(409);

    const unsubmitted = await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId, itemId
    }, { action: 'record_not_submitted', confirmed: true }));
    expect(unsubmitted.status).toBe(200);
    expect(database.prepare('SELECT status FROM application_submission_runs WHERE application_id = ?')
      .get(applicationId)).toEqual({ status: 'failed' });
    expect(database.prepare('SELECT final_reviewed_at AS reviewedAt, status FROM applications WHERE id = ?')
      .get(applicationId)).toMatchObject({ reviewedAt: null, status: 'preparing' });

    const retry = await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId, itemId
    }, { action: 'retry' }));
    expect(retry.status).toBe(200);
    expect((await updateSession(event('PATCH', '/api/application-sessions/' + sessionId, { id: sessionId }, {
      action: 'resume'
    }))).status).toBe(200);

    const secondAttempt = await claimNext(event('POST', '/api/application-sessions/' + sessionId + '/next', { id: sessionId }));
    expect(await secondAttempt.json()).toMatchObject({ item: { id: itemId, status: 'preparing', attempts: 2 } });

    const staleApproval = await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId, itemId
    }, { action: 'mark_ready' }));
    expect(staleApproval.status).toBe(409);

    const freshReview = await approveApplicationReview(event(
      'POST',
      '/api/applications/' + applicationId + '/review',
      { id: applicationId },
      { action: 'approve' }
    ));
    expect(freshReview.status).toBe(200);
    expect((await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId, itemId
    }, { action: 'mark_ready' }))).status).toBe(200);

    const confirmed = await updateItem(event('PATCH', '/api/application-sessions/' + sessionId + '/items/' + itemId, {
      id: sessionId, itemId
    }, { action: 'record_submitted', confirmed: true }));
    expect(confirmed.status).toBe(200);
    expect(database.prepare(
      'SELECT status FROM application_submission_runs WHERE application_id = ? ORDER BY created_at'
    ).all(applicationId)).toEqual([{ status: 'failed' }, { status: 'submitted' }]);
    expect(database.prepare('SELECT status FROM applications WHERE id = ?').get(applicationId))
      .toEqual({ status: 'applied' });
  });
});


describe('Auto Apply API preflight', () => {
  it('rejects an unprepared application before creating a browser session or queue', async () => {
    const job = addManualJob({
      title: 'Unsupported adapter preflight fixture',
      employerName: 'Synthetic Unsupported Employer',
      locationText: 'Remote · US',
      url: 'https://example.com/careers/application'
    });
    const applicationId = createApplication(job.id).id;
    const absentState = await getAutoApply(event('GET', '/api/applications/' + applicationId + '/auto-apply', {
      id: applicationId
    }));
    expect(absentState.status).toBe(200);
    expect(await absentState.json()).toEqual({ state: null });

    const malformed = await runAutoApply(event('POST', '/api/applications/' + applicationId + '/auto-apply', {
      id: applicationId
    }, { action: 'submit' }));
    expect(malformed.status).toBe(400);

    const blocked = await runAutoApply(event('POST', '/api/applications/' + applicationId + '/auto-apply', {
      id: applicationId
    }, { action: 'start' }));
    expect(blocked.status).toBe(409);
    const stateAfterBlocked = await getAutoApply(event('GET', '/api/applications/' + applicationId + '/auto-apply', {
      id: applicationId
    }));
    expect(await stateAfterBlocked.json()).toEqual({ state: null });
    expect(getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM application_session_items WHERE application_id = ?'
    ).get(applicationId)).toEqual({ count: 0 });
  });
});
