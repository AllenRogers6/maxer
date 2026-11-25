import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { createUserNotification } from './notifications.js';
import { getApplicationPreparationReview } from './application-preparation.js';
import { getDefaultApplicationFollowUpAt, getApplicationWorkflowPreferences } from './application-workflow-preferences.js';
import { recordException } from './diagnostics.js';

const REPLY_STATUS = {
  interview: 'interview_requested',
  rejection: 'rejected',
  request: 'assessment'
} as const;

type ReplyClassification = keyof typeof REPLY_STATUS;

export function classifyApplicationReply(subject: string, body: string): {
  classification: ReplyClassification;
  proposedStatus: typeof REPLY_STATUS[ReplyClassification];
  evidence: string;
} | null {
  const text = (subject + '\n' + body).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').slice(0, 500000);
  const rules: Array<{ classification: ReplyClassification; pattern: RegExp }> = [
    { classification: 'interview', pattern: /\b(?:interview|phone screen|onsite (?:meeting|interview)|schedule (?:a |an )?(?:call|interview)|availability for (?:a |an )?(?:call|interview)|would like to meet)\b/i },
    { classification: 'rejection', pattern: /\b(?:not moving forward|not selected|decided to pursue other candidates|regret to inform|position has been filled|will not be proceeding|unable to move forward with your application)\b/i },
    { classification: 'request', pattern: /\b(?:complete (?:the )?(?:assessment|test|questionnaire)|additional information|provide (?:your )?(?:availability|references|documents)|next steps|request for information|schedule (?:a )?skills assessment)\b/i }
  ];
  const matches = rules.flatMap((rule) => {
    const match = rule.pattern.exec(text);
    return match ? [{ ...rule, evidence: match[0] }] : [];
  });
  if (matches.length !== 1) return null;
  const match = matches[0]!;
  return { classification: match.classification, proposedStatus: REPLY_STATUS[match.classification], evidence: match.evidence.slice(0, 120) };
}

export function safeApplicationEmailUrl(body: string, senderDomain: string): string | null {
  const allowedSenderDomain = senderDomain.toLowerCase().replace(/\.$/, '');
  const candidates = body.match(/https:\/\/[^\s<>"')]+/gi) ?? [];
  for (const candidate of candidates.slice(0, 40)) {
    try {
      const url = new URL(candidate.replace(/&amp;/gi, '&').replace(/[.,;!?)}\]]+$/g, ''));
      const host = url.hostname.toLowerCase();
      if (url.username || url.password || url.port || !(host === allowedSenderDomain || host.endsWith('.' + allowedSenderDomain))) continue;
      if (!/application|candidate|career|portal|status|interview/i.test(url.pathname)) continue;
      url.search = '';
      url.hash = '';
      return url.toString().slice(0, 2048);
    } catch { /* Skip invalid or unrelated links. */ }
  }
  return null;
}

export function safeApplicationEmailUrlFromMessage(
  message: { text: string; html: string },
  senderDomain: string
): string | null {
  const links = [...message.html.matchAll(/<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)]
    .slice(0, 40)
    .map((match) => match[1] ?? match[2] ?? match[3] ?? '');
  return safeApplicationEmailUrl([message.text, ...links].join('\n'), senderDomain);
}

function words(value: string): string[] {
  return [...new Set(value.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').split(/\s+/)
    .filter((part) => part.length >= 3 && !['inc','llc','ltd','corp','company','the','and','for','with','from','jobs','careers'].includes(part)))].slice(0, 12);
}

export function recordApplicationReplyFromEmail(input: {
  mailboxKey: string;
  uid: string;
  contentHash: string;
  parsed: { sender: string | null; subject: string; text: string; html: string; date?: string | null };
}): boolean {
  if (!/^[a-f0-9]{64}$/.test(input.contentHash)) return false;
  const classification = classifyApplicationReply(input.parsed.subject, input.parsed.text);
  if (!classification) return false;
  const sender = input.parsed.sender?.match(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@([A-Z0-9.-]+\.[A-Z]{2,})/i);
  const senderDomain = sender?.[1]?.toLowerCase().replace(/\.$/, '');
  if (!senderDomain || senderDomain.length > 253) return false;
  if (!input.parsed.date) return false;
  const date = new Date(input.parsed.date);
  if (Number.isNaN(date.getTime())) return false;
  const messageDate = date.toISOString();
  const text = (input.parsed.subject + '\n' + input.parsed.text).toLowerCase().slice(0, 500000);
  const domainParts = words(senderDomain.replace(/\.[a-z]{2,}$/i, '').replace(/\.[a-z]{2}$/i, '').replaceAll('.', ' '));
  const client = getDatabase().sqlite;
  const applications = client.prepare(
    `SELECT a.id, a.applied_at AS appliedAt, a.created_at AS createdAt, j.title, j.employer_name AS employerName
     FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
     WHERE (a.applied_at IS NOT NULL OR a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer'))
       AND a.status NOT IN ('rejected','withdrawn','closed') ORDER BY COALESCE(a.applied_at,a.created_at) DESC LIMIT 500`
  ).all() as Array<{ id: string; appliedAt: string | null; createdAt: string; title: string; employerName: string }>;
  const candidates = applications.flatMap((application) => {
    const appliedAt = application.appliedAt ?? application.createdAt;
    const elapsed = new Date(messageDate).getTime() - new Date(appliedAt).getTime();
    if (!Number.isFinite(elapsed) || elapsed < -86400000 || elapsed > 90 * 86400000) return [];
    const employerWords = words(application.employerName);
    const titleWords = words(application.title);
    const employerHit = employerWords.some((word) => text.includes(word) || domainParts.includes(word));
    const titleMatches = titleWords.filter((word) => text.includes(word)).length;
    const titleHit = titleWords.length > 0 && titleMatches >= Math.min(2, titleWords.length);
    if (!employerHit || (!titleHit && candidatesCountForEmployer(applications, application.employerName) > 1)) return [];
    return [{ application, appliedAt, titleHit }];
  });
  if (candidates.length !== 1) return false;
  const matched = candidates[0]!;
  const messageUrl = safeApplicationEmailUrlFromMessage({ text: input.parsed.text, html: input.parsed.html }, senderDomain);
  const timestamp = new Date().toISOString();
  const result = client.prepare(
    `INSERT OR IGNORE INTO application_reply_proposals
      (id, application_id, mailbox_key, message_uid, content_hash, classification, proposed_status, sender_domain, subject, message_date, evidence_excerpt, message_url, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
  ).run(
    randomUUID(), matched.application.id, input.mailboxKey.slice(0, 180), input.uid.slice(0, 180), input.contentHash,
    classification.classification, classification.proposedStatus, senderDomain, input.parsed.subject.replace(/[\r\n\0]/g, ' ').slice(0, 300),
    messageDate, classification.evidence, messageUrl, timestamp
  );
  return result.changes > 0;
}

function candidatesCountForEmployer(applications: Array<{ employerName: string }>, employerName: string): number {
  return applications.filter((item) => item.employerName.toLowerCase() === employerName.toLowerCase()).length;
}

export function listApplicationReplyProposals(): Array<{
  id: string; applicationId: string; classification: 'interview' | 'rejection' | 'request';
  proposedStatus: string; senderDomain: string; subject: string; messageDate: string;
  evidence: string; messageUrl: string | null; createdAt: string; title: string; employerName: string;
}> {
  return getDatabase().sqlite.prepare(
    `SELECT p.id, p.application_id AS applicationId, p.classification, p.proposed_status AS proposedStatus,
      p.sender_domain AS senderDomain, p.subject, p.message_date AS messageDate, p.evidence_excerpt AS evidence,
      p.message_url AS messageUrl, p.created_at AS createdAt, j.title, j.employer_name AS employerName
     FROM application_reply_proposals p JOIN applications a ON a.id = p.application_id
     JOIN job_postings j ON j.id = a.job_posting_id WHERE p.status = 'pending'
     ORDER BY p.message_date DESC LIMIT 50`
  ).all() as Array<{
    id: string; applicationId: string; classification: 'interview' | 'rejection' | 'request';
    proposedStatus: string; senderDomain: string; subject: string; messageDate: string;
    evidence: string; messageUrl: string | null; createdAt: string; title: string; employerName: string;
  }>;
}

export function resolveApplicationReplyProposal(id: string, action: 'accept' | 'dismiss') {
  const client = getDatabase().sqlite;
  const proposal = client.prepare(
    'SELECT application_id AS applicationId, proposed_status AS proposedStatus, message_date AS messageDate, status FROM application_reply_proposals WHERE id = ?'
  ).get(id) as { applicationId: string; proposedStatus: string; messageDate: string; status: string } | undefined;
  if (!proposal || proposal.status !== 'pending') throw new Error('This reply proposal is no longer pending.');
  const timestamp = new Date().toISOString();
  client.transaction(() => {
    const changed = client.prepare(
      "UPDATE application_reply_proposals SET status = ?, resolved_at = ? WHERE id = ? AND status = 'pending'"
    ).run(action === 'accept' ? 'accepted' : 'dismissed', timestamp, id).changes;
    if (!changed) throw new Error('This reply proposal was already resolved.');
    if (action === 'accept') {
      const current = client.prepare('SELECT status FROM applications WHERE id = ?').get(proposal.applicationId) as { status: string } | undefined;
      if (!current) throw new Error('The linked application no longer exists.');
      if (['rejected', 'withdrawn', 'closed'].includes(current.status)) {
        throw new Error('This application is no longer active. Review its current status before accepting the email proposal.');
      }
      const latestStatusChange = client.prepare(
        'SELECT MAX(occurred_at) AS occurredAt FROM application_status_events WHERE application_id = ?'
      ).get(proposal.applicationId) as { occurredAt: string | null };
      if (latestStatusChange.occurredAt &&
          Date.parse(latestStatusChange.occurredAt) > Date.parse(proposal.messageDate)) {
        throw new Error('The application changed after this email arrived. Review the current application status instead of applying this older proposal.');
      }
      const progressRank: Record<string, number> = {
        applied: 1, assessment: 2, interview_requested: 3, interview_scheduled: 4, offer: 5
      };
      if (proposal.proposedStatus !== 'rejected' &&
          (progressRank[current.status] ?? 0) > (progressRank[proposal.proposedStatus] ?? 0)) {
        throw new Error('The application has progressed since this email was classified. Refresh the application before applying the proposed status.');
      }
      client.prepare('UPDATE applications SET status = ?, updated_at = ? WHERE id = ?')
        .run(proposal.proposedStatus, timestamp, proposal.applicationId);
      if (current.status !== proposal.proposedStatus) {
        client.prepare('INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at, note) VALUES (?, ?, ?, ?, ?, ?)')
          .run(randomUUID(), proposal.applicationId, current.status, proposal.proposedStatus, timestamp, 'User accepted a locally classified mailbox reply proposal.');
      }
    }
  }).immediate();
  return { id, status: action === 'accept' ? 'accepted' : 'dismissed' };
}

export function getApplicationReceipt(applicationId: string): {
  application: { id: string; status: string; appliedAt: string | null; title: string; employerName: string };
  runs: Array<{ id: string; status: string; createdAt: string; completedAt: string | null; resultJson: string | null; confirmationSnapshotJson: string | null; error: string | null; confirmationSnapshot: Record<string, unknown> | null; result: Record<string, unknown> | null }>;
  emailEvidence: Array<{ senderDomain: string; subject: string; messageDate: string; messageUrl: string | null; matchedSignalsJson: string; recordedAt: string; matchedSignals: string[] }>;
} | null {
  const client = getDatabase().sqlite;
  const application = client.prepare(
    'SELECT a.id, a.status, a.applied_at AS appliedAt, j.title, j.employer_name AS employerName FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id = ?'
  ).get(applicationId) as { id: string; status: string; appliedAt: string | null; title: string; employerName: string } | undefined;
  if (!application) return null;
  const runs = client.prepare(
    `SELECT id, status, created_at AS createdAt, completed_at AS completedAt, result_json AS resultJson,
      confirmation_snapshot_json AS confirmationSnapshotJson, error
     FROM application_submission_runs WHERE application_id = ? ORDER BY created_at DESC LIMIT 10`
  ).all(applicationId) as Array<{ id: string; status: string; createdAt: string; completedAt: string | null; resultJson: string | null; confirmationSnapshotJson: string | null; error: string | null }>;
  const emailEvidence = client.prepare(
    `SELECT sender_domain AS senderDomain, subject, message_date AS messageDate, message_url AS messageUrl,
      matched_signals_json AS matchedSignalsJson, recorded_at AS recordedAt
     FROM application_submission_email_evidence WHERE application_id = ? ORDER BY message_date DESC LIMIT 10`
  ).all(applicationId) as Array<{ senderDomain: string; subject: string; messageDate: string; messageUrl: string | null; matchedSignalsJson: string; recordedAt: string }>;
  return {
    application,
    runs: runs.map((run) => ({ ...run, confirmationSnapshot: safeJson(run.confirmationSnapshotJson), result: safeJson(run.resultJson) })),
    emailEvidence: emailEvidence.map((item) => ({ ...item, matchedSignals: safeStringArray(item.matchedSignalsJson) }))
  };
}

function safeJson(value: string | null): Record<string, unknown> | null {
  if (!value) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null;
  } catch { return null; }
}

function safeStringArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 20) : [];
  } catch { return []; }
}

interface NeedsYouItem {
  itemId: string; applicationId: string; sessionId: string; itemStatus: string;
  lastError: string | null; submissionResult: string | null; submittedAt: string | null;
  sessionStatus: string; pauseReason: string | null; pauseReasonCode: string | null;
  applicationStatus: string; title: string; employerName: string; locationText: string | null;
  submissionStatus: string | null; group: 'prepared' | 'paused' | 'uncertain' | 'submitted';
  missingFields: string[]; primaryAction: { label: string; href: string }; stateLabel: string;
}

export function getNeedsYouInbox(): {
  prepared: NeedsYouItem[]; paused: NeedsYouItem[]; uncertain: NeedsYouItem[]; submitted: NeedsYouItem[];
} {
  const client = getDatabase().sqlite;
  const rows = client.prepare(
    `SELECT i.id AS itemId, i.application_id AS applicationId, i.session_id AS sessionId, i.status AS itemStatus,
      i.last_error AS lastError, i.submission_result AS submissionResult, i.submitted_at AS submittedAt,
      s.status AS sessionStatus, s.pause_reason AS pauseReason, s.pause_reason_code AS pauseReasonCode,
      a.status AS applicationStatus, j.title, j.employer_name AS employerName, j.location_text AS locationText,
      (SELECT r.status FROM application_submission_runs r WHERE r.application_id = a.id ORDER BY r.created_at DESC, r.id DESC LIMIT 1) AS submissionStatus
     FROM application_session_items i
     JOIN application_sessions s ON s.id = i.session_id
     JOIN applications a ON a.id = i.application_id
     JOIN job_postings j ON j.id = a.job_posting_id
     ORDER BY CASE WHEN i.status = 'submitted' OR submissionStatus = 'submitted' THEN 1 ELSE 0 END, i.updated_at DESC LIMIT 250`
  ).all() as Array<{
    itemId: string; applicationId: string; sessionId: string; itemStatus: string; lastError: string | null;
    submissionResult: string | null; submittedAt: string | null; sessionStatus: string; pauseReason: string | null;
    pauseReasonCode: string | null; applicationStatus: string; title: string; employerName: string;
    locationText: string | null; submissionStatus: string | null;
  }>;
  const groups: { prepared: NeedsYouItem[]; paused: NeedsYouItem[]; uncertain: NeedsYouItem[]; submitted: NeedsYouItem[] } = { prepared: [], paused: [], uncertain: [], submitted: [] };
  for (const row of rows) {
    const submitted = row.itemStatus === 'submitted' || row.submissionStatus === 'submitted';
    const uncertain = !submitted && (row.itemStatus === 'needs_user' || row.submissionStatus === 'uncertain');
    const paused = row.itemStatus !== 'submitting' && (row.sessionStatus === 'paused' || row.itemStatus === 'paused');
    const prepared = ['ready','awaiting_approval','queued','preparing','submitting'].includes(row.itemStatus);
    const group = uncertain ? 'uncertain' : submitted ? 'submitted' : paused ? 'paused' : prepared ? 'prepared' : 'paused';
    let missingFields: string[] = [];
    if (!submitted && row.itemStatus !== 'submitting') {
      try {
        const review = getApplicationPreparationReview(row.applicationId);
        missingFields = [...review.missing];
        if (!uncertain && !review.selection.resumeId && !review.selection.tailoringId) {
          missingFields.push('Select an original resume or a confirmed tailored resume.');
        }
        if (!uncertain) {
          const checklistLabels: Record<string, string> = {
            jobDetailsVerified: 'Verify that the employer, job title, and location match the intended role.',
            applicationUrlVerified: 'Verify the employer-hosted application page and destination.',
            contactDetailsVerified: 'Verify that your name, email, phone, and location are current.',
            resumeAccuracyVerified: 'Verify the selected resume dates, experience, and claims.',
            qualificationsVerified: 'Verify that skills and qualifications are accurate.',
            tailoredResumeReviewed: 'Review the selected resume and confirm it is the correct version.',
            coverLetterReviewedOrNotRequired: 'Review the cover letter or confirm one is not required.',
            attachmentsPrepared: 'Prepare requested attachments or confirm none are required.',
            screeningAnswersVerified: 'Review screening and eligibility answers, or confirm none are asked.',
            employerInstructionsReviewed: 'Review employer instructions, pay, schedule, and requirements.'
          };
          for (const [key, label] of Object.entries(checklistLabels)) {
            if (review.checklist[key as keyof typeof review.checklist] !== true) missingFields.push(label);
          }
          if (review.screening.pending > 0) {
            missingFields.push('Review ' + review.screening.pending + ' pending screening answer(s).');
          }
        }
      } catch (error) {
        missingFields.push('Could not verify preparation details. Open this application and review it before proceeding.');
        recordException(error, { scope: 'application-workflow', event: 'needs_you_preparation_review_failed' });
      }
      if (uncertain) missingFields = ['Verify the result in the employer account before retrying.', ...(row.lastError ? [row.lastError] : [])];
      else if (row.lastError && !missingFields.includes(row.lastError)) missingFields.push(row.lastError);
      if (row.pauseReason && !missingFields.includes(row.pauseReason)) missingFields.push(row.pauseReason);
    }
    const queueItemHref = '/application-sessions#item-' + encodeURIComponent(row.itemId);
    const primaryAction = group === 'uncertain'
      ? { label: 'Verify outcome', href: queueItemHref }
      : group === 'submitted'
        ? { label: 'View submission receipt', href: '/needs-you/receipt/' + encodeURIComponent(row.applicationId) }
        : group === 'prepared'
          ? { label: row.itemStatus === 'awaiting_approval' ? 'Review and approve' : row.itemStatus === 'submitting' ? 'View submission progress' : 'Continue preparation', href: queueItemHref }
          : { label: 'Resolve pause', href: queueItemHref };
    groups[group].push({
      ...row, group, missingFields, primaryAction,
      stateLabel: group === 'uncertain' ? 'Outcome uncertain' : group === 'submitted' ? 'Submitted' : group === 'prepared' ? (row.itemStatus === 'awaiting_approval' ? 'Ready for review' : row.itemStatus === 'submitting' ? 'Submission in progress' : 'In preparation') : row.itemStatus === 'failed' ? 'Failed' : row.itemStatus === 'blocked' ? 'Blocked' : (row.sessionStatus === 'paused' ? 'Queue paused' : 'Paused')
    });
  }
  return groups;
}

export function getApplicationWorkflowDesktopStatus() {
  const client = getDatabase().sqlite;
  const counts = client.prepare(
    `SELECT
      COUNT(DISTINCT CASE
        WHEN (i.status = 'paused' OR s.status = 'paused') AND i.status NOT IN ('needs_user','submitted','submitting')
        THEN i.id END) AS pausedCount,
      COUNT(DISTINCT CASE
        WHEN i.status <> 'submitted' AND COALESCE(latest.status, '') <> 'submitted' AND (i.status = 'needs_user' OR latest.status = 'uncertain') THEN i.id END) AS uncertainCount,
      COUNT(DISTINCT CASE
        WHEN (s.status <> 'paused' OR i.status = 'submitting') AND i.status IN ('ready','awaiting_approval','queued','preparing','submitting')
        THEN i.id END) AS preparedCount,
      COUNT(DISTINCT CASE
        WHEN i.status = 'submitted' OR latest.status = 'submitted' THEN i.id END) AS submittedCount
     FROM application_session_items i
     JOIN application_sessions s ON s.id = i.session_id
     LEFT JOIN application_submission_runs latest
       ON latest.id = (
         SELECT r.id FROM application_submission_runs r
         WHERE r.application_id = i.application_id
         ORDER BY r.created_at DESC, r.id DESC LIMIT 1
       )`
  ).get() as { pausedCount: number; uncertainCount: number; preparedCount: number; submittedCount: number };
  const pausedCount = Number(counts.pausedCount);
  const uncertainCount = Number(counts.uncertainCount);
  return {
    pausedCount,
    uncertainCount,
    preparedCount: Number(counts.preparedCount),
    submittedCount: Number(counts.submittedCount),
    attentionCount: pausedCount + uncertainCount
  };
}

export function getApplicationOutcomeAnalytics() {
  const rows = getDatabase().sqlite.prepare(
    `SELECT COALESCE(src.kind, 'unknown') AS source,
      COALESCE(a.applied_resume_variant, 'No resume recorded') AS resumeVariant,
      COALESCE(a.applied_tailoring_enabled, 0) AS tailoringEnabled,
      COUNT(*) AS applications,
      SUM(CASE
        WHEN a.status IN ('assessment','interview_requested','interview_scheduled','offer','rejected')
          OR EXISTS (
            SELECT 1 FROM application_status_events e
            WHERE e.application_id = a.id
              AND e.to_status IN ('assessment','interview_requested','interview_scheduled','offer','rejected')
          )
        THEN 1 ELSE 0 END) AS responded,
      SUM(CASE
        WHEN a.status IN ('assessment','interview_requested','interview_scheduled','offer')
          OR EXISTS (
            SELECT 1 FROM application_status_events e
            WHERE e.application_id = a.id
              AND e.to_status IN ('assessment','interview_requested','interview_scheduled','offer')
          )
        THEN 1 ELSE 0 END) AS positiveResponses
     FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
     LEFT JOIN (
       SELECT r.job_posting_id, c.kind FROM job_source_records r
       JOIN source_configurations c ON c.id = r.source_configuration_id
       WHERE r.id = (
         SELECT r2.id FROM job_source_records r2
         WHERE r2.job_posting_id = r.job_posting_id
         ORDER BY r2.retrieved_at DESC, r2.id DESC LIMIT 1
       )
     ) src ON src.job_posting_id = j.id
     WHERE a.applied_at IS NOT NULL
     GROUP BY source, resumeVariant, tailoringEnabled ORDER BY applications DESC LIMIT 100`
  ).all() as Array<{ source: string; resumeVariant: string; tailoringEnabled: number; applications: number; responded: number; positiveResponses: number }>;
  return rows.map((row) => ({
    ...row,
    tailoringEnabled: Boolean(row.tailoringEnabled),
    responseRate: row.applications ? row.responded / row.applications : null,
    positiveResponseRate: row.applications ? row.positiveResponses / row.applications : null
  }));
}

export function dispatchApplicationFollowUpReminders(): number {
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  const due = client.prepare(
    `SELECT a.id, a.follow_up_at AS followUpAt, j.title, j.employer_name AS employerName
     FROM applications a JOIN job_postings j ON j.id = a.job_posting_id
     WHERE a.follow_up_at IS NOT NULL AND a.follow_up_at <= ? AND a.follow_up_notified_at IS NULL
       AND a.status IN ('applied','assessment','interview_requested','interview_scheduled','offer')
     ORDER BY a.follow_up_at ASC LIMIT 100`
  ).all(now) as Array<{ id: string; followUpAt: string; title: string; employerName: string }>;
  for (const item of due) {
    createUserNotification({
      kind: 'action_required', title: 'Application follow-up due',
      body: 'Follow up with ' + item.employerName + ' about ' + item.title + '.',
      href: '/applications#application-' + encodeURIComponent(item.id),
      dedupeKey: 'application-follow-up:' + item.id + ':' + item.followUpAt
    });
    client.prepare('UPDATE applications SET follow_up_notified_at = ?, updated_at = ? WHERE id = ? AND follow_up_notified_at IS NULL')
      .run(now, now, item.id);
  }
  return due.length;
}

export { getDefaultApplicationFollowUpAt, getApplicationWorkflowPreferences };
