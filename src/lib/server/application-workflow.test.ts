import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { saveResumeDocument } from './resumes.js';
import { captureAppliedResumeVariant } from './application-outcome-snapshot.js';
import { getApplicationWorkflowPreferences, getDefaultApplicationFollowUpAt, saveApplicationWorkflowPreferences } from './application-workflow-preferences.js';
import { addManualJob, createApplication, updateApplication } from './jobs.js';
import {
  classifyApplicationReply,
  dispatchApplicationFollowUpReminders,
  getApplicationOutcomeAnalytics,
  getApplicationWorkflowDesktopStatus,
  getNeedsYouInbox,
  recordApplicationReplyFromEmail,
  resolveApplicationReplyProposal,
  safeApplicationEmailUrl,
  safeApplicationEmailUrlFromMessage
} from './application-workflow.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-workflow-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function createWorkflowApplication() {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const employerName = 'Northstar' + suffix;
  const title = 'Store Associate';
  const job = addManualJob({
    title,
    employerName,
    locationText: 'Minneapolis, MN',
    url: 'https://jobs.example.test/' + suffix
  });
  const application = createApplication(job.id);
  return { applicationId: application.id, employerName, title };
}

function emailReply(input: {
  employerName: string;
  title: string;
  date?: string | null;
  mailboxKey?: string;
  uid?: string;
  subject?: string;
  text?: string;
  html?: string;
}) {
  const suffix = randomUUID();
  const senderDomain = input.employerName.toLowerCase().replace(/[^a-z0-9]/g, '') + '.example.com';
  return {
    senderDomain,
    mailboxKey: input.mailboxKey ?? 'test-mailbox-' + suffix,
    uid: input.uid ?? 'test-message-' + suffix,
    contentHash: randomUUID().replaceAll('-', '').padEnd(64, '0'),
    parsed: {
      sender: 'Recruiting <talent@' + senderDomain + '>',
      subject: input.subject ?? 'Interview invitation for ' + input.title,
      text: input.text ?? input.employerName + ' would like to schedule an interview for ' + input.title + '.',
      html: input.html ?? '',
      date: input.date === undefined ? new Date().toISOString() : input.date
    }
  };
}

describe('application workflow preferences', () => {
  it('persists remembered resume, template, queue limits, and follow-up defaults', () => {
    const before = getApplicationWorkflowPreferences();
    const resumeId = randomUUID();
    const saved = saveApplicationWorkflowPreferences({
      lastResumeChoice: resumeId,
      lastTemplate: 'compact',
      queueMaxConcurrency: 2,
      queueDailyQuota: 8,
      followUpDays: 5
    });
    expect(saved).toMatchObject({
      lastResumeChoice: resumeId,
      lastTemplate: 'compact',
      queueMaxConcurrency: 2,
      queueDailyQuota: 8,
      followUpDays: 5
    });
    expect(getApplicationWorkflowPreferences()).toEqual(saved);
    saveApplicationWorkflowPreferences(before);
  });

  it('schedules the configured follow-up on the configured local hour', () => {
    const before = getApplicationWorkflowPreferences();
    saveApplicationWorkflowPreferences({ followUpDays: 4 });
    const from = new Date('2026-11-24T15:30:00.000Z');
    const actual = new Date(getDefaultApplicationFollowUpAt(from));
    const expected = new Date(from);
    expected.setDate(expected.getDate() + 4);
    expected.setHours(9, 0, 0, 0);
    expect(actual.getTime()).toBe(expected.getTime());
    saveApplicationWorkflowPreferences(before);
  });
});

describe('local application reply classification', () => {
  it('classifies interview, rejection, and request replies without changing application state', () => {
    expect(classifyApplicationReply('Interview invitation', 'We would like to schedule an interview next week.'))
      .toMatchObject({ classification: 'interview', proposedStatus: 'interview_requested' });
    expect(classifyApplicationReply('Application update', 'We decided to pursue other candidates.'))
      .toMatchObject({ classification: 'rejection', proposedStatus: 'rejected' });
    expect(classifyApplicationReply('Next steps', 'Please complete the assessment before Friday.'))
      .toMatchObject({ classification: 'request', proposedStatus: 'assessment' });
  });

  it('rejects ambiguous or unrecognized messages', () => {
    expect(classifyApplicationReply('Interview update', 'We are not moving forward after the interview.')).toBeNull();
    expect(classifyApplicationReply('Thanks', 'We received your message and will be in touch.')).toBeNull();
  });
});

describe('application email evidence links', () => {
  it('keeps HTTPS employer-domain paths while stripping query and fragment tokens', () => {
    expect(safeApplicationEmailUrl(
      'Continue: https://boards.example.com/candidate/application/42?token=private#details',
      'example.com'
    )).toBe('https://boards.example.com/candidate/application/42');
  });

  it('rejects unrelated domains, credentials, custom ports, and insecure URLs', () => {
    expect(safeApplicationEmailUrl('https://evil.example/candidate/application', 'example.com')).toBeNull();
    expect(safeApplicationEmailUrl('https://user:pass@example.com/application', 'example.com')).toBeNull();
    expect(safeApplicationEmailUrl('https://example.com:8443/application', 'example.com')).toBeNull();
    expect(safeApplicationEmailUrl('http://example.com/application', 'example.com')).toBeNull();
  });

  it('extracts and sanitizes employer links from HTML anchor href attributes', () => {
    expect(safeApplicationEmailUrlFromMessage({
      text: 'Your application was received.',
      html: '<a href="https://boards.example.com/candidate/application/42?token=secret#status">View status</a>'
    }, 'example.com')).toBe('https://boards.example.com/candidate/application/42');
  });
});

describe('application workflow database integration', () => {
  it('places queued items in paused sessions in the paused inbox and tray group', () => {
    const client = getDatabase().sqlite;
    const application = createWorkflowApplication();
    const sessionId = randomUUID();
    const itemId = randomUUID();
    const now = new Date().toISOString();
    client.prepare(
      "INSERT INTO application_sessions (id, mode, status, max_concurrency, daily_quota, created_at, updated_at) VALUES (?, 'prepare', 'paused', 1, 3, ?, ?)"
    ).run(sessionId, now, now);
    client.prepare(
      "INSERT INTO application_session_items (id, session_id, application_id, status, created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, ?)"
    ).run(itemId, sessionId, application.applicationId, now, now);

    const inbox = getNeedsYouInbox();
    expect(inbox.paused.find((item) => item.itemId === itemId)).toMatchObject({
      group: 'paused',
      stateLabel: 'Queue paused',
      primaryAction: { label: 'Resolve pause', href: '/application-sessions#item-' + itemId }
    });
    expect(inbox.prepared.some((item) => item.itemId === itemId)).toBe(false);
    expect(inbox.paused.find((item) => item.itemId === itemId)?.missingFields).toEqual(
      expect.arrayContaining([
        'Select an original resume or a confirmed tailored resume.',
        'Verify that the employer, job title, and location match the intended role.',
        'Review screening and eligibility answers, or confirm none are asked.'
      ])
    );
    const status = getApplicationWorkflowDesktopStatus();
    expect(status.pausedCount).toBeGreaterThan(0);
    expect(status.preparedCount).toBe(0);
  });

  it('counts needs-user items without submission runs as uncertain', () => {
    const client = getDatabase().sqlite;
    const beforeStatus = getApplicationWorkflowDesktopStatus();
    const application = createWorkflowApplication();
    const sessionId = randomUUID();
    const itemId = randomUUID();
    const now = new Date().toISOString();
    client.prepare(
      "INSERT INTO application_sessions (id, mode, status, max_concurrency, daily_quota, created_at, updated_at) VALUES (?, 'prepare', 'paused', 1, 3, ?, ?)"
    ).run(sessionId, now, now);
    client.prepare(
      "INSERT INTO application_session_items (id, session_id, application_id, status, created_at, updated_at) VALUES (?, ?, ?, 'needs_user', ?, ?)"
    ).run(itemId, sessionId, application.applicationId, now, now);

    const afterStatus = getApplicationWorkflowDesktopStatus();
    expect(afterStatus.uncertainCount).toBe(beforeStatus.uncertainCount + 1);
    expect(afterStatus.pausedCount).toBe(beforeStatus.pausedCount);
    const inbox = getNeedsYouInbox();
    expect(inbox.uncertain.some((item) => item.itemId === itemId)).toBe(true);
    expect(inbox.paused.some((item) => item.itemId === itemId)).toBe(false);
  });

  it('keeps active submissions out of the paused inbox group', () => {
    const client = getDatabase().sqlite;
    const beforeStatus = getApplicationWorkflowDesktopStatus();
    const application = createWorkflowApplication();
    const sessionId = randomUUID();
    const itemId = randomUUID();
    const now = new Date().toISOString();
    client.prepare(
      "INSERT INTO application_sessions (id, mode, status, max_concurrency, daily_quota, created_at, updated_at) VALUES (?, 'prepare', 'running', 1, 3, ?, ?)"
    ).run(sessionId, now, now);
    client.prepare(
      "INSERT INTO application_session_items (id, session_id, application_id, status, created_at, updated_at) VALUES (?, ?, ?, 'submitting', ?, ?)"
    ).run(itemId, sessionId, application.applicationId, now, now);

    const inbox = getNeedsYouInbox();
    expect(inbox.prepared.find((item) => item.itemId === itemId)).toMatchObject({
      group: 'prepared',
      stateLabel: 'Submission in progress',
      primaryAction: { label: 'View submission progress', href: '/application-sessions#item-' + itemId }
    });
    client.prepare("UPDATE application_sessions SET status = 'paused' WHERE id = ?").run(sessionId);
    const pausedSessionInbox = getNeedsYouInbox();
    expect(pausedSessionInbox.prepared.find((item) => item.itemId === itemId)?.stateLabel).toBe('Submission in progress');
    expect(pausedSessionInbox.paused.some((item) => item.itemId === itemId)).toBe(false);
    const afterStatus = getApplicationWorkflowDesktopStatus();
    expect(afterStatus.preparedCount).toBe(beforeStatus.preparedCount + 1);
    expect(afterStatus.pausedCount).toBe(beforeStatus.pausedCount);
  });

  it('keeps older outstanding queue work ahead of recent submission receipts', () => {
    const client = getDatabase().sqlite;
    const application = createWorkflowApplication();
    const activeSessionId = randomUUID();
    const itemId = randomUUID();
    const now = new Date().toISOString();
    const oldAt = '2000-01-01T00:00:00.000Z';
    client.prepare(
      "INSERT INTO application_sessions (id, mode, status, max_concurrency, daily_quota, created_at, updated_at) VALUES (?, 'prepare', 'running', 1, 3, ?, ?)"
    ).run(activeSessionId, oldAt, oldAt);
    client.prepare(
      "INSERT INTO application_session_items (id, session_id, application_id, status, created_at, updated_at) VALUES (?, ?, ?, 'queued', ?, ?)"
    ).run(itemId, activeSessionId, application.applicationId, oldAt, oldAt);
    const insertSession = client.prepare(
      "INSERT INTO application_sessions (id, mode, status, max_concurrency, daily_quota, created_at, updated_at) VALUES (?, 'prepare', 'completed', 1, 3, ?, ?)"
    );
    const insertReceipt = client.prepare(
      "INSERT INTO application_session_items (id, session_id, application_id, status, created_at, updated_at) VALUES (?, ?, ?, 'submitted', ?, ?)"
    );
    for (let index = 0; index < 251; index += 1) {
      const historySessionId = randomUUID();
      insertSession.run(historySessionId, now, now);
      insertReceipt.run(randomUUID(), historySessionId, application.applicationId, now, now);
    }

    expect(getNeedsYouInbox().prepared.some((item) => item.itemId === itemId)).toBe(true);
  });

  it('stores an HTML email link, creates a review proposal, and updates status only after acceptance', () => {
    const client = getDatabase().sqlite;
    const application = createWorkflowApplication();
    const appliedAt = new Date(Date.now() - 60 * 60_000).toISOString();
    client.prepare("UPDATE applications SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?")
      .run(appliedAt, appliedAt, application.applicationId);
    const input = emailReply({
      ...application,
      html: '<a href="https://' + application.employerName.toLowerCase() + '.example.com/candidate/application/42?token=secret#details">Open application</a>'
    });

    expect(recordApplicationReplyFromEmail(input)).toBe(true);
    expect(recordApplicationReplyFromEmail(input)).toBe(false);
    const proposal = client.prepare(
      'SELECT id, message_url AS messageUrl, status FROM application_reply_proposals WHERE mailbox_key = ? AND message_uid = ?'
    ).get(input.mailboxKey, input.uid) as { id: string; messageUrl: string | null; status: string };
    expect(proposal).toMatchObject({
      messageUrl: 'https://' + input.senderDomain + '/candidate/application/42',
      status: 'pending'
    });
    resolveApplicationReplyProposal(proposal.id, 'accept');
    expect((client.prepare('SELECT status FROM applications WHERE id = ?').get(application.applicationId) as { status: string }).status)
      .toBe('interview_requested');
    expect((client.prepare('SELECT status FROM application_reply_proposals WHERE id = ?').get(proposal.id) as { status: string }).status)
      .toBe('accepted');
  });

  it('allows dismissing a reply proposal without changing application status', () => {
    const client = getDatabase().sqlite;
    const application = createWorkflowApplication();
    const appliedAt = new Date(Date.now() - 60 * 60_000).toISOString();
    client.prepare("UPDATE applications SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?")
      .run(appliedAt, appliedAt, application.applicationId);
    const input = emailReply({
      ...application,
      subject: 'Application update for ' + application.title,
      text: application.employerName + ' decided to pursue other candidates for ' + application.title + '.'
    });
    expect(recordApplicationReplyFromEmail(input)).toBe(true);
    const proposal = client.prepare(
      'SELECT id FROM application_reply_proposals WHERE mailbox_key = ? AND message_uid = ?'
    ).get(input.mailboxKey, input.uid) as { id: string };
    resolveApplicationReplyProposal(proposal.id, 'dismiss');
    expect((client.prepare('SELECT status FROM applications WHERE id = ?').get(application.applicationId) as { status: string }).status)
      .toBe('applied');
    expect((client.prepare('SELECT status FROM application_reply_proposals WHERE id = ?').get(proposal.id) as { status: string }).status)
      .toBe('dismissed');
  });

  it('does not classify or store replies without a trustworthy message date', () => {
    const application = createWorkflowApplication();
    const input = emailReply({ ...application, date: null });
    expect(recordApplicationReplyFromEmail(input)).toBe(false);
  });

  it('refuses a reply proposal when the application status changed after the email arrived', () => {
    const client = getDatabase().sqlite;
    const application = createWorkflowApplication();
    const emailDate = new Date(Date.now() - 60_000).toISOString();
    const appliedAt = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
    client.prepare("UPDATE applications SET status = 'applied', applied_at = ?, updated_at = ? WHERE id = ?")
      .run(appliedAt, appliedAt, application.applicationId);
    const input = emailReply({
      ...application,
      date: emailDate,
      subject: 'Assessment requested for ' + application.title,
      text: application.employerName + ' asks you to complete the assessment for ' + application.title + '.'
    });
    expect(recordApplicationReplyFromEmail(input)).toBe(true);
    const proposal = client.prepare(
      'SELECT id, status FROM application_reply_proposals WHERE mailbox_key = ? AND message_uid = ?'
    ).get(input.mailboxKey, input.uid) as { id: string; status: string };
    updateApplication(application.applicationId, { status: 'interview_scheduled' });
    expect(() => resolveApplicationReplyProposal(proposal.id, 'accept')).toThrow(/changed after this email arrived/i);
    expect((client.prepare('SELECT status FROM application_reply_proposals WHERE id = ?').get(proposal.id) as { status: string }).status)
      .toBe('pending');
  });

  it('keeps the submitted resume variant stable after document selections change', () => {
    const client = getDatabase().sqlite;
    const application = createWorkflowApplication();
    const resume = saveResumeDocument('submitted-resume.pdf', 'application/pdf', Buffer.from('%PDF-1.7\\n1 0 obj\\n<<>>\\nendobj\\n%%EOF\\n'));
    client.prepare('UPDATE applications SET selected_resume_id = ? WHERE id = ?').run(resume.id, application.applicationId);
    const appliedAt = new Date().toISOString();
    updateApplication(application.applicationId, { status: 'applied', followUpAt: appliedAt });
    const captured = client.prepare(
      'SELECT applied_resume_variant AS variant, applied_tailoring_enabled AS tailored FROM applications WHERE id = ?'
    ).get(application.applicationId) as { variant: string; tailored: number };
    expect(captured).toEqual({ variant: 'submitted-resume.pdf', tailored: 0 });

    client.prepare('UPDATE applications SET selected_resume_id = NULL WHERE id = ?').run(application.applicationId);
    captureAppliedResumeVariant(application.applicationId);
    const unchanged = client.prepare(
      'SELECT applied_resume_variant AS variant, applied_tailoring_enabled AS tailored FROM applications WHERE id = ?'
    ).get(application.applicationId) as { variant: string; tailored: number };
    expect(unchanged).toEqual(captured);
  });

  it('counts positive responses recorded in application history after a later rejection', () => {
    const client = getDatabase().sqlite;
    const before = getApplicationOutcomeAnalytics().find((row) =>
      row.source === 'unknown' && row.resumeVariant === 'No resume recorded' && !row.tailoringEnabled
    );
    const application = createWorkflowApplication();
    const appliedAt = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
    const rejectedAt = new Date().toISOString();
    client.prepare("UPDATE applications SET status = 'rejected', applied_at = ?, updated_at = ? WHERE id = ?")
      .run(appliedAt, rejectedAt, application.applicationId);
    client.prepare(
      'INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at) VALUES (?, ?, ?, ?, ?)'
    ).run(randomUUID(), application.applicationId, 'applied', 'interview_requested', new Date(Date.now() - 30 * 60_000).toISOString());
    client.prepare(
      'INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at) VALUES (?, ?, ?, ?, ?)'
    ).run(randomUUID(), application.applicationId, 'interview_requested', 'rejected', rejectedAt);

    const after = getApplicationOutcomeAnalytics().find((row) =>
      row.source === 'unknown' && row.resumeVariant === 'No resume recorded' && !row.tailoringEnabled
    );
    expect(after?.applications).toBe((before?.applications ?? 0) + 1);
    expect(after?.responded).toBe((before?.responded ?? 0) + 1);
    expect(after?.positiveResponses).toBe((before?.positiveResponses ?? 0) + 1);
  });

  it('dispatches each due follow-up reminder once', () => {
    const client = getDatabase().sqlite;
    const application = createWorkflowApplication();
    const dueAt = new Date(Date.now() - 60_000).toISOString();
    updateApplication(application.applicationId, { status: 'applied', followUpAt: dueAt });
    const key = 'application-follow-up:' + application.applicationId + ':' + dueAt;

    expect(dispatchApplicationFollowUpReminders()).toBe(1);
    expect(client.prepare('SELECT id FROM notifications WHERE dedupe_key = ?').get(key)).toBeDefined();
    expect((client.prepare('SELECT follow_up_notified_at AS notifiedAt FROM applications WHERE id = ?').get(application.applicationId) as { notifiedAt: string | null }).notifiedAt)
      .not.toBeNull();
    expect(dispatchApplicationFollowUpReminders()).toBe(0);
  });
});