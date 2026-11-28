import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob, createApplication } from '#lib/server/jobs.js';
import { createApplicationSession, updateApplicationSessionItem } from '#lib/server/application-automation.js';
import { updateApplicationReview } from '#lib/server/application-preparation.js';
import { GET as getSubmissionPreview, POST as submitApplication } from './[id]/items/[itemId]/submission/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(ownerId: number | null, method: string, sessionId: string, itemId: string, body?: unknown): never {
  return {
    locals: { ownerId },
    params: { id: sessionId, itemId },
    request: new Request('http://127.0.0.1/api/application-sessions/' + sessionId + '/items/' + itemId + '/submission', {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-submission-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application submission review and approval API', () => {
  it('blocks submission when employer permission and assisted-browser review are missing', async () => {
    const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
    const job = addManualJob({
      title: 'Customer Support Specialist',
      employerName: 'Submission API Fixture ' + suffix,
      locationText: 'Minneapolis, MN',
      url: 'https://boards.greenhouse.io/submission-fixture-' + suffix + '/jobs/123'
    });
    const application = createApplication(job.id);
    const session = createApplicationSession({ applicationIds: [application.id], mode: 'prepare' });
    const item = session.items[0];
    if (!item) throw new Error('Expected the application queue item to exist.');
    updateApplicationReview(application.id, 'approve');
    updateApplicationSessionItem(item.id, 'awaiting_approval');

    expect((await getSubmissionPreview(event(null, 'GET', session.id, item.id))).status).toBe(401);
    expect((await submitApplication(event(null, 'POST', session.id, item.id, {}))).status).toBe(401);

    const previewResponse = await getSubmissionPreview(event(1, 'GET', session.id, item.id));
    expect(previewResponse.status).toBe(200);
    const previewBody = await previewResponse.json() as {
      preview: { canSubmit: boolean; blockers: Array<{ code: string }>; approvalToken: string | null; reviewHash: string };
    };
    expect(previewBody.preview.canSubmit).toBe(false);
    expect(previewBody.preview.approvalToken).toBeNull();
    expect(previewBody.preview.blockers.length).toBeGreaterThan(0);
    expect(previewBody.preview.blockers.map((blocker) => blocker.code)).toContain('permission_missing');
    expect(previewBody.preview.reviewHash).toMatch(/^[a-f0-9]{64}$/);

    const missingReview = await submitApplication(event(1, 'POST', session.id, item.id, {
      action: 'approve_and_submit',
      reviewHash: previewBody.preview.reviewHash,
      approvalToken: 'x'.repeat(48)
    }));
    expect(missingReview.status).toBe(400);

    const malformed = {
      locals: { ownerId: 1 },
      params: { id: session.id, itemId: item.id },
      request: new Request('http://127.0.0.1/api/application-sessions/' + session.id + '/items/' + item.id + '/submission', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{'
      })
    } as never;
    expect((await submitApplication(malformed)).status).toBe(400);

    const attemptedApproval = await submitApplication(event(1, 'POST', session.id, item.id, {
      action: 'approve_and_submit',
      reviewHash: previewBody.preview.reviewHash,
      approvalToken: 'x'.repeat(48),
      confirmed: true,
      manualReviewConfirmed: true
    }));
    expect(attemptedApproval.status).toBe(409);
    expect((await attemptedApproval.json()).error).toMatch(/not enabled|assisted browser/i);

    const captureWithoutBrowser = await submitApplication(event(1, 'POST', session.id, item.id, {
      action: 'capture_api_payload'
    }));
    expect(captureWithoutBrowser.status).toBe(409);

    const submissionCount = (getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM application_submission_runs'
    ).get() as { count: number }).count;
    expect(submissionCount).toBe(0);
  });
});
