import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { addManualJob, createApplication } from '#lib/server/jobs.js';
import { recordApplicationReplyFromEmail } from '#lib/server/application-workflow.js';
import { GET as getWorkflowPreferences, PUT as updateWorkflowPreferences } from './preferences/+server.js';
import { GET as getWorkflowOutcomes } from './outcomes/+server.js';
import { GET as listReplyProposals } from '../application-replies/+server.js';
import { PATCH as resolveReplyProposal } from '../application-replies/[id]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(
  ownerId: number | null,
  method: string,
  path: string,
  params: Record<string, string> = {},
  body?: unknown
): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId },
    params,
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

function createAppliedApplication() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const title = 'Store Associate';
  const employerName = 'Northstar' + suffix;
  const job = addManualJob({
    title,
    employerName,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix
  });
  const application = createApplication(job.id);
  const appliedAt = new Date(Date.now() - 60 * 60_000).toISOString();
  getDatabase().sqlite.prepare(
    "UPDATE applications SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?"
  ).run(appliedAt, appliedAt, application.id);
  const senderDomain = employerName.toLowerCase() + '.example.com';
  return {
    applicationId: application.id,
    title,
    employerName,
    input: {
      mailboxKey: 'workflow-api-mailbox-' + suffix,
      uid: 'workflow-api-message-' + suffix,
      contentHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
      parsed: {
        sender: 'Recruiting <talent@' + senderDomain + '>',
        subject: 'Interview invitation for ' + title,
        text: employerName + ' would like to schedule an interview for ' + title + '.',
        html: '',
        date: new Date().toISOString()
      }
    }
  };
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-workflow-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application workflow HTTP APIs', () => {
  it('persists partial workflow preference updates without resetting unrelated values', async () => {
    expect((await getWorkflowPreferences(event(null, 'GET', '/api/application-workflow/preferences'))).status).toBe(401);
    expect((await updateWorkflowPreferences(event(null, 'PUT', '/api/application-workflow/preferences', {}, {}))).status).toBe(401);
    expect((await getWorkflowOutcomes(event(null, 'GET', '/api/application-workflow/outcomes'))).status).toBe(401);

    const before = await getWorkflowPreferences(event(1, 'GET', '/api/application-workflow/preferences'));
    expect(before.status).toBe(200);

    const resumeId = randomUUID();
    const saved = await updateWorkflowPreferences(event(1, 'PUT', '/api/application-workflow/preferences', {}, {
      lastResumeChoice: resumeId,
      lastTemplate: 'compact',
      queueMaxConcurrency: 2,
      queueDailyQuota: 9,
      followUpDays: 6
    }));
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({
      preferences: {
        lastResumeChoice: resumeId,
        lastTemplate: 'compact',
        queueMaxConcurrency: 2,
        queueDailyQuota: 9,
        followUpDays: 6
      }
    });

    const partial = await updateWorkflowPreferences(event(1, 'PUT', '/api/application-workflow/preferences', {}, {
      queueDailyQuota: 5
    }));
    expect(partial.status).toBe(200);
    expect(await partial.json()).toMatchObject({
      preferences: {
        lastResumeChoice: resumeId,
        lastTemplate: 'compact',
        queueMaxConcurrency: 2,
        queueDailyQuota: 5,
        followUpDays: 6
      }
    });

    expect((await updateWorkflowPreferences(event(1, 'PUT', '/api/application-workflow/preferences', {}, {
      followUpDays: 31
    }))).status).toBe(400);
    expect((await updateWorkflowPreferences(event(1, 'PUT', '/api/application-workflow/preferences', {}, {
      unknown: true
    }))).status).toBe(400);

    const outcomes = await getWorkflowOutcomes(event(1, 'GET', '/api/application-workflow/outcomes'));
    expect(outcomes.status).toBe(200);
    expect(await outcomes.json()).toHaveProperty('outcomes');
  });

  it('accepts and dismisses reply proposals through the API with distinct application effects', async () => {
    const acceptedApplication = createAppliedApplication();
    expect(recordApplicationReplyFromEmail(acceptedApplication.input)).toBe(true);
    const dismissedApplication = createAppliedApplication();
    expect(recordApplicationReplyFromEmail({
      ...dismissedApplication.input,
      uid: dismissedApplication.input.uid + '-dismiss',
      mailboxKey: dismissedApplication.input.mailboxKey + '-dismiss',
      parsed: {
        ...dismissedApplication.input.parsed,
        subject: 'Application update for ' + dismissedApplication.title,
        text: dismissedApplication.employerName + ' decided to pursue other candidates for ' + dismissedApplication.title + '.'
      }
    })).toBe(true);

    expect((await listReplyProposals(event(null, 'GET', '/api/application-replies'))).status).toBe(401);
    const listed = await listReplyProposals(event(1, 'GET', '/api/application-replies'));
    expect(listed.status).toBe(200);
    const proposals = (await listed.json()).proposals as Array<{ id: string; applicationId: string; status: string }>;
    const acceptedProposal = proposals.find((proposal) =>
      proposal.applicationId === acceptedApplication.applicationId && proposal.status === 'pending'
    );
    expect(acceptedProposal).toBeTruthy();
    if (!acceptedProposal) throw new Error('Expected a pending application reply proposal.');

    const accepted = await resolveReplyProposal(event(1, 'PATCH', '/api/application-replies/' + acceptedProposal.id, {
      id: acceptedProposal.id
    }, { action: 'accept' }));
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({ proposal: { id: acceptedProposal.id, status: 'accepted' } });
    expect((getDatabase().sqlite.prepare('SELECT status FROM applications WHERE id = ?').get(acceptedApplication.applicationId) as { status: string }).status)
      .toBe('interview_requested');

    const remaining = await listReplyProposals(event(1, 'GET', '/api/application-replies'));
    const pending = (await remaining.json()).proposals as Array<{ id: string; applicationId: string; status: string }>;
    const dismissedProposal = pending.find((proposal) =>
      proposal.applicationId === dismissedApplication.applicationId && proposal.status === 'pending'
    );
    expect(dismissedProposal).toBeTruthy();
    if (!dismissedProposal) throw new Error('Expected the second reply proposal to remain pending.');

    const dismissed = await resolveReplyProposal(event(1, 'PATCH', '/api/application-replies/' + dismissedProposal.id, {
      id: dismissedProposal.id
    }, { action: 'dismiss' }));
    expect(dismissed.status).toBe(200);
    expect(await dismissed.json()).toMatchObject({ proposal: { id: dismissedProposal.id, status: 'dismissed' } });
    expect((getDatabase().sqlite.prepare('SELECT status FROM applications WHERE id = ?').get(dismissedApplication.applicationId) as { status: string }).status)
      .toBe('applied');

    expect((await resolveReplyProposal(event(1, 'PATCH', '/api/application-replies/invalid', {
      id: 'invalid'
    }, { action: 'accept' }))).status).toBe(404);
    expect((await resolveReplyProposal(event(1, 'PATCH', '/api/application-replies/' + acceptedProposal.id, {
      id: acceptedProposal.id
    }, { action: 'invalid' }))).status).toBe(400);
    expect((await resolveReplyProposal(event(null, 'PATCH', '/api/application-replies/' + acceptedProposal.id, {
      id: acceptedProposal.id
    }, { action: 'accept' }))).status).toBe(401);
  });
});
