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
