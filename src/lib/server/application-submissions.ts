import { createHash, randomUUID } from 'node:crypto';
import { consumeApplicationSubmissionApproval, issueApplicationSubmissionApproval } from './application-submission-approval.js';
import { getDatabase } from './db/index.js';
import { getApplicationPreparationReview } from './application-preparation.js';
import { getApplicationSessionItem, requireApplicationCapability } from './application-automation.js';
import { BrowserSubmissionPayloadRejectedError, getBrowserFinalApplicationReview, submitReviewedBrowserApplication } from './browser-assistance.js';
import { createUserNotification } from './notifications.js';
import type { ApplicationBlocker } from './application-fill-plan.js';
import { getDefaultApplicationFollowUpAt } from './application-workflow-preferences.js';
import { captureAppliedResumeVariant } from './application-outcome-snapshot.js';
import { recordApplicationSubmissionDocuments } from './application-submission-documents.js';

function snapshotHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

type SubmissionSqliteClient = ReturnType<typeof getDatabase>['sqlite'];

export function findExactDuplicateApplicationSubmission(
  client: SubmissionSqliteClient,
  applicationId: string
): { status: string; duplicateApplicationId: string } | undefined {
  return client.prepare(`
    WITH all_sources AS (
      SELECT
        job_posting_id,
        'ats:' || source_configuration_id AS source_scope,
        source_job_id,
        apply_url
      FROM job_source_records
      UNION ALL
      SELECT
        job_posting_id,
        'feed:' || feed_id AS source_scope,
        source_job_id,
        apply_url
      FROM custom_feed_job_records
    ),
    current_sources AS (
      SELECT source_scope, source_job_id, apply_url
      FROM all_sources
      WHERE job_posting_id = (SELECT job_posting_id FROM applications WHERE id = ?)
    ),
    duplicate_jobs AS (
      SELECT DISTINCT duplicate_source.job_posting_id
      FROM current_sources
      JOIN all_sources AS duplicate_source
        ON duplicate_source.job_posting_id <> (
          SELECT job_posting_id FROM applications WHERE id = ?
        )
        AND (
          (
            duplicate_source.source_scope = current_sources.source_scope
            AND duplicate_source.source_job_id = current_sources.source_job_id
          )
          OR (
            current_sources.apply_url IS NOT NULL
            AND trim(current_sources.apply_url) <> ''
            AND duplicate_source.apply_url = current_sources.apply_url
          )
        )
    ),
    candidates AS (
      SELECT status, application_id AS duplicate_application_id, created_at
      FROM application_submission_runs
      WHERE application_id = ?
        AND status IN ('approved', 'submitting', 'submitted', 'uncertain')
      UNION ALL
      SELECT duplicateRun.status, duplicateApplication.id, duplicateRun.created_at
      FROM duplicate_jobs
      JOIN applications AS duplicateApplication
        ON duplicateApplication.job_posting_id = duplicate_jobs.job_posting_id
        AND duplicateApplication.id <> ?
      JOIN application_submission_runs AS duplicateRun
        ON duplicateRun.application_id = duplicateApplication.id
        AND duplicateRun.status IN ('approved', 'submitting', 'submitted', 'uncertain')
    )
    SELECT status, duplicate_application_id AS duplicateApplicationId
    FROM candidates
    ORDER BY
      CASE status
        WHEN 'uncertain' THEN 0
        WHEN 'submitting' THEN 1
        WHEN 'approved' THEN 2
        ELSE 3
      END,
      created_at DESC
    LIMIT 1
  `).get(applicationId, applicationId, applicationId, applicationId) as {
    status: string;
    duplicateApplicationId: string;
  } | undefined;
}

export interface ApplicationSubmissionReviewSnapshot {
  version: 1;
  pageUrl: string;
  fields: Array<{ label: string; type: string; required: boolean; status: string; invalid: boolean; valueFingerprint: string | null }>;
  evidence: Array<{ fieldId: string; mappingRule: string; verifyResult: string }>;
  attachments: Array<{ label: string; required: boolean; files: Array<{ sizeBytes: number; contentType: string }> }>;
  payload: { method: string | null; encoding: string | null; fieldCount: number; fingerprint: string | null };
  formModel: { scannedAt: string; fields: Array<{ id: string; label: string; classification: string | null; state: string; required: boolean; confidence: number }> } | null;
  fillPlan: { actions: Array<{ fieldId: string; profileField: string; confidence: number }>; blockers: Array<{ code: string; severity: string; fieldId: string | null; message: string }> } | null;
  fingerprint: string;
}

export function createApplicationSubmissionReviewSnapshot(
  review: Awaited<ReturnType<typeof getBrowserFinalApplicationReview>>
): ApplicationSubmissionReviewSnapshot {
  let pageUrl = '';
  try {
    const url = new URL(review.pageUrl);
    pageUrl = url.origin + url.pathname;
  } catch {
    throw new Error('The reviewed employer page URL is invalid.');
  }
  const snapshot = {
    version: 1 as const,
    pageUrl,
    fields: review.fields.map((field, index) => ({
      label: `Field ${index + 1}`,
      type: field.type.slice(0, 40),
      required: field.required,
      status: field.status,
      invalid: field.invalid === true,
      valueFingerprint: field.valueFingerprint ?? null
    })),
    evidence: review.evidence.map((entry, index) => ({
      fieldId: 'field_' + (index + 1),
      mappingRule: entry.mappingRule,
      verifyResult: entry.verifyResult
    })),
    attachments: review.attachments.map((attachment, index) => ({
      label: 'Attachment ' + (index + 1),
      required: attachment.required,
      files: attachment.files.map((file) => ({
        sizeBytes: file.sizeBytes,
        contentType: file.contentType.slice(0, 120)
      }))
    })),
    formModel: review.formModel ? {
      scannedAt: review.formModel.scannedAt,
      fields: review.formModel.fields.map((field, index) => ({
        id: 'field_' + (index + 1), label: 'Field ' + (index + 1), classification: field.classification,
        state: field.state, required: field.required, confidence: field.confidence
      }))
    } : null,
    fillPlan: review.fillPlan ? {
      actions: review.fillPlan.actions.map((action, index) => ({ fieldId: 'field_' + (index + 1), profileField: action.profileField, confidence: action.confidence })),
      blockers: review.fillPlan.blockers.map((blocker) => ({ code: blocker.code, severity: blocker.severity, fieldId: blocker.fieldId ? 'field_reference' : null, message: 'Review required.' }))
    } : null,
    payload: {
      method: review.submissionPayloadGate.method,
      encoding: review.submissionPayloadGate.encoding,
      transport: review.submissionPayloadGate.transport,
      actionPath: review.submissionPayloadGate.actionPath,
      fieldCount: review.submissionPayloadGate.fieldCount,
      fingerprint: review.submissionPayloadGate.fingerprint
    }
  };
  return {
    ...snapshot,
    fingerprint: createHash('sha256').update(JSON.stringify(snapshot)).digest('hex')
  };
}

import { createApplicationSubmissionConfirmationSnapshot as createConfirmationSnapshot } from './application-submission-snapshots.js';

export function createApplicationSubmissionConfirmationSnapshot(input: {
  confirmed: boolean;
  result: string;
  pageUrl: string;
  pageTitle?: string;
  evidenceExcerpt?: string;
  httpStatus?: number | null;
  recordedAt: string;
}): string {
  return createConfirmationSnapshot({
    state: input.confirmed ? 'employer_confirmation_detected' : 'outcome_uncertain',
    result: input.result,
    pageUrl: input.pageUrl,
    ...(input.pageTitle === undefined ? {} : { pageTitle: input.pageTitle }),
    ...(input.evidenceExcerpt === undefined ? {} : { evidenceExcerpt: input.evidenceExcerpt }),
    ...(input.httpStatus === undefined ? {} : { httpStatus: input.httpStatus }),
    recordedAt: input.recordedAt
  });
}

type ApplicationSubmissionResult =
  | { status: 'submitted'; confirmed: true; result: string }
  | { status: 'blocked'; confirmed: false; error: string }
  | { status: 'uncertain'; confirmed: false; error: string };

export function mayOverrideDuplicateApplicationSubmission(
  duplicate: { status: string; duplicateApplicationId: string } | undefined,
  applicationId: string,
  overrideConfirmed: boolean
): boolean {
  return !duplicate || (
    duplicate.duplicateApplicationId !== applicationId &&
    duplicate.status === 'submitted' &&
    overrideConfirmed
  );
}

export interface ApplicationSubmissionStatistics {
  total: number;
  confirmed: number;
  uncertain: number;
  failed: number;
  manualRequired: number;
  active: number;
  successRate: number | null;
  byAdapter: Array<{ platformId: string; employerName: string; host: string; total: number; confirmed: number; uncertain: number; failed: number }>;
}

export function getApplicationSubmissionStatistics(): ApplicationSubmissionStatistics {
  const client = getDatabase().sqlite;
  const aggregate = client.prepare(`
    SELECT COUNT(*) AS total,
      SUM(CASE WHEN status = 'submitted' THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN status = 'uncertain' THEN 1 ELSE 0 END) AS uncertain,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failed,
      SUM(CASE WHEN status = 'manual_required' THEN 1 ELSE 0 END) AS manualRequired,
      SUM(CASE WHEN status IN ('approved','submitting') THEN 1 ELSE 0 END) AS active
    FROM application_submission_runs
  `).get() as Record<string, number | null>;
  const confirmed = Number(aggregate.confirmed ?? 0);
  const uncertain = Number(aggregate.uncertain ?? 0);
  const failed = Number(aggregate.failed ?? 0);
  const completed = confirmed + uncertain + failed;
  const byAdapter = client.prepare(`
    SELECT COALESCE(a.platform_id, 'unknown') AS platformId,
      COALESCE(a.employer_name, 'Unmapped destination') AS employerName,
      COALESCE(a.host, 'unknown') AS host,
      COUNT(*) AS total,
      SUM(CASE WHEN r.status = 'submitted' THEN 1 ELSE 0 END) AS confirmed,
      SUM(CASE WHEN r.status = 'uncertain' THEN 1 ELSE 0 END) AS uncertain,
      SUM(CASE WHEN r.status = 'failed' THEN 1 ELSE 0 END) AS failed
    FROM application_submission_runs r
    LEFT JOIN application_adapters a ON a.id = r.adapter_id
    GROUP BY platformId, employerName, host
    ORDER BY total DESC, employerName COLLATE NOCASE
    LIMIT 12
  `).all() as ApplicationSubmissionStatistics['byAdapter'];
  return {
    total: Number(aggregate.total ?? 0), confirmed, uncertain, failed,
    manualRequired: Number(aggregate.manualRequired ?? 0),
    active: Number(aggregate.active ?? 0),
    successRate: completed ? confirmed / completed : null,
    byAdapter
  };
}

function createSubmissionBlockers(reasons: readonly string[]): ApplicationBlocker[] {
  return reasons.map((message) => {
    const value = message.toLowerCase();
    const code: ApplicationBlocker['code'] =
      /uncertain|verify (?:it|the application|directly) with the employer|outcome is uncertain/.test(value) ? 'submission_uncertain'
      : /duplicate|already (?:approved|in progress|recorded)/.test(value) ? 'submission_duplicate'
      : /attachment|resume|document upload/.test(value) ? 'attachment_missing'
      : /captcha|mfa|verification|challenge/.test(value) ? 'verification_required'
      : /invalid|validation/.test(value) ? 'field_invalid'
      : /required employer field|complete required|missing.*field/.test(value) ? 'required_field_missing'
      : /payload|endpoint|request/.test(value) ? 'payload_unverified'
      : /host|destination|url/.test(value) ? 'destination_mismatch'
      : /permission|submit capability|not enabled/.test(value) ? 'permission_missing'
      : /unsupported|cannot automate|manual submission/.test(value) ? 'unsupported_transport'
      : /stale|changed after review/.test(value) ? 'review_stale'
      : 'user_input_required';
    return { code, severity: 'blocking', fieldId: null, message };
  });
}

export async function getApplicationSubmissionPreview(
  sessionId: string,
  itemId: string,
  issueApprovalToken = true,
  duplicateOverrideConfirmed = false,
  includeDocumentEvidence = false
) {
  recoverInterruptedApplicationSubmissions();
  const item = getApplicationSessionItem(itemId);
  if (!item || item.sessionId !== sessionId) throw new Error('Application queue item was not found.');
  const effectiveDuplicateOverrideConfirmed = duplicateOverrideConfirmed || item.duplicateOverrideConfirmed;
  const client = getDatabase().sqlite;
  const application = client.prepare('SELECT a.status, a.final_reviewed_at AS finalReviewedAt, j.title, j.employer_name AS employerName FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id = ?')
    .get(item.applicationId) as { status: string; finalReviewedAt: string | null; title: string; employerName: string } | undefined;
  if (!application) throw new Error('Application was not found.');
  const session = client.prepare('SELECT status, daily_quota FROM application_sessions WHERE id = ?').get(sessionId) as { status: string; daily_quota: number } | undefined;
  if (!session) throw new Error('Application session was not found.');
  const preparation = getApplicationPreparationReview(item.applicationId);
  const reasons: string[] = [];
  let adapter = null as typeof item.adapter;
  try { adapter = requireApplicationCapability(item.applicationId, 'submit'); }
  catch { reasons.push('Automatic submission is not enabled in workspace-wide Employer board permissions. Enable the submit capability in Settings, then review and approve this application individually before submission.'); }
  if (item.status !== 'awaiting_approval') reasons.push('Move the queue item to review-ready before requesting submission approval.');
  if (application.status !== 'ready' || !application.finalReviewedAt) reasons.push("Complete the application's final review first.");
  if (preparation.missing.length) reasons.push(...preparation.missing);
  if (!['queued','running'].includes(session.status)) reasons.push('Resume the application session before submitting.');
  let review: Awaited<ReturnType<typeof getBrowserFinalApplicationReview>> | null = null;
  try { review = await getBrowserFinalApplicationReview(item.applicationId); }
  catch (error) { reasons.push(error instanceof Error ? error.message : 'Open the assisted employer browser before submitting.'); }
  const reviewSnapshot = review ? createApplicationSubmissionReviewSnapshot(review) : null;
  if (review) {
    if (adapter) {
      try {
        if (new URL(review.pageUrl).hostname.toLowerCase() !== adapter.host) reasons.push('The live page host does not exactly match the employer permission record.');
      } catch { reasons.push('The current employer page URL is invalid.'); }
    }
    if (review.additionalFieldCount > 0) reasons.push('Additional employer fields were omitted from the review. Review and submit manually.');
    const emptyRequired = review.fields.filter((field) => field.required && field.status === 'empty');
    if (emptyRequired.length) reasons.push('Complete required employer fields: ' + emptyRequired.map((field) => field.label).join(', ') + '.');
    const invalidFields = review.fields.filter((field) => field.invalid);
    if (invalidFields.length) reasons.push('Correct invalid employer fields before submission: ' + invalidFields.map((field) => field.label).join(', ') + '.');
    const failedEvidence = review.evidence.filter((entry) => entry.verifyResult !== 'passed');
    if (failedEvidence.length) reasons.push('Profile autofill did not pass verification for: ' + failedEvidence.map((entry) => entry.label).join(', ') + '. Correct these fields in the employer form and review the application manually.');
    const missingAttachments = review.attachments.filter((field) => field.required && field.files.length === 0);
    if (missingAttachments.length) reasons.push('Select the required employer attachments manually: ' + missingAttachments.map((field) => field.label).join(', ') + '.');
    if (review.submitControlCount !== 1 || review.submitControlIndex === null) reasons.push('A single unambiguous “Submit application” control was not detected. Use manual submission.');
    if (!review.submissionPayloadGate.supported || !review.submissionPayloadGate.available) {
      reasons.push(review.submissionPayloadGate.reason ?? 'Maxer cannot verify the outgoing application payload in this browser session. Submit manually.');
    }
  }
  if (adapter) {
    const platformDaily = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs r JOIN application_adapters a ON a.id = r.adapter_id WHERE a.platform_id = ? AND julianday(r.created_at) >= julianday('now','-1 day') AND r.status NOT IN ('cancelled','manual_required')").get(adapter.platformId) as { count: number };
    const platformActive = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs r JOIN application_adapters a ON a.id = r.adapter_id WHERE a.platform_id = ? AND r.status IN ('approved','submitting')").get(adapter.platformId) as { count: number };
    if (platformDaily.count >= MAX_PLATFORM_SUBMISSIONS_PER_DAY) reasons.push('Maxer platform-wide daily submission limit reached for this ATS.');
    if (platformActive.count >= MAX_PLATFORM_SUBMISSION_CONCURRENCY) reasons.push('Maxer platform-wide concurrent submission limit reached for this ATS.');
    const daily = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs WHERE adapter_id = ? AND julianday(created_at) >= julianday('now','-1 day') AND status NOT IN ('cancelled','manual_required')").get(adapter.id) as { count: number };
    const active = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs WHERE adapter_id = ? AND status IN ('approved','submitting')").get(adapter.id) as { count: number };
    if (daily.count >= adapter.maxDailySubmissions) reasons.push('The employer platform daily submission limit has been reached.');
    if (active.count >= adapter.maxConcurrency) reasons.push('The employer platform concurrency limit has been reached.');
  }
  const sessionDaily = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs WHERE session_id = ? AND julianday(created_at) >= julianday('now','-1 day') AND status NOT IN ('cancelled','manual_required')").get(sessionId) as { count: number };
  if (sessionDaily.count >= session.daily_quota) reasons.push('The application session daily quota has been reached.');
  const duplicate = findExactDuplicateApplicationSubmission(client, item.applicationId);
  const ownLatestSubmission = client.prepare('SELECT status FROM application_submission_runs WHERE application_id = ? ORDER BY created_at DESC LIMIT 1').get(item.applicationId) as { status: string } | undefined;
  if (!mayOverrideDuplicateApplicationSubmission(duplicate, item.applicationId, effectiveDuplicateOverrideConfirmed)) {
    reasons.push(duplicate?.duplicateApplicationId === item.applicationId
      ? duplicate.status === 'uncertain'
        ? 'A previous submission outcome is uncertain. Verify it directly with the employer before doing anything else.'
        : 'A submission is already approved, in progress, or recorded for this application.'
      : duplicate?.status === 'uncertain'
        ? 'A matching application has an uncertain employer outcome. Verify it directly with the employer before retrying.'
        : duplicate?.status === 'submitted'
          ? 'An exact duplicate employer source job ID or apply URL already has a submission. Confirm an intentional reapplication before continuing.'
          : 'An exact duplicate employer source job ID or apply URL is already approved or in progress. Wait for its outcome before continuing.');
  }

  const hashPayload = {
    applicationId: item.applicationId,
    sessionId,
    itemId,
    duplicateOverrideConfirmed: effectiveDuplicateOverrideConfirmed,
    employerName: application.employerName,
    title: application.title,
    adapterId: adapter?.id ?? null,
    host: adapter?.host ?? null,
    finalReviewedAt: application.finalReviewedAt,
    selection: preparation.selection,
    selectedDocuments: preparation.selectedDocuments,
    checklist: preparation.checklist,
    profileFields: preparation.profileFields,
    reviewSnapshotFingerprint: reviewSnapshot?.fingerprint ?? null,
    review: review ? {
      pageUrl: review.pageUrl,
      fields: review.fields,
      evidence: review.evidence,
      formModel: review.formModel,
      fillPlan: review.fillPlan,
      attachments: review.attachments,
      submitControlCount: review.submitControlCount,
      submitControlIndex: review.submitControlIndex,
      submitControlLabel: review.submitControlLabel,
      submissionPayloadGate: review.submissionPayloadGate
    } : null
  };
  const blockers = createSubmissionBlockers([...new Set(reasons)]);
  const uncertainOutcome = ownLatestSubmission?.status === 'uncertain' || duplicate?.status === 'uncertain';
  const submissionInProgressOrComplete = ['approved', 'submitting', 'submitted'].includes(ownLatestSubmission?.status ?? '') ||
    ['approved', 'submitting', 'submitted'].includes(duplicate?.status ?? '');
  const recovery = {
    state: uncertainOutcome ? 'uncertain' as const : blockers.length ? 'blocked' as const : 'ready' as const,
    nextAction: uncertainOutcome ? 'verify_with_employer' as const : blockers.length ? 'resolve_blockers' as const : 'review_and_approve' as const,
    retryAllowed: !uncertainOutcome && !submissionInProgressOrComplete,
    mustVerifyBeforeRetry: uncertainOutcome
  };
  const canSubmit = reasons.length === 0;
  const reviewHash = snapshotHash(hashPayload);
  const approval = canSubmit && issueApprovalToken
    ? issueApplicationSubmissionApproval({ applicationId: item.applicationId, sessionId, itemId, reviewHash })
    : null;
  return {
    applicationId: item.applicationId, sessionId, itemId, duplicateOverrideConfirmed: effectiveDuplicateOverrideConfirmed, employerName: application.employerName,
    title: application.title, host: review ? new URL(review.pageUrl).hostname : adapter?.host ?? null,
    permission: adapter ? {
      status: adapter.permissionStatus, host: adapter.host, platformId: adapter.platformId,
      evidenceUrl: adapter.evidenceUrl, maxDailySubmissions: adapter.maxDailySubmissions,
      maxConcurrency: adapter.maxConcurrency
    } : null,
    platformLimits: { maxDailySubmissions: MAX_PLATFORM_SUBMISSIONS_PER_DAY, maxConcurrency: MAX_PLATFORM_SUBMISSION_CONCURRENCY },
    reviewSnapshot,
    ...(includeDocumentEvidence ? { submissionDocumentEvidence: review?.attachments ?? [] } : {}),
    requiresApiSubmissionConfirmation: review?.submissionPayloadGate.transport === 'api',
    confirmationEmailEvidence: client.prepare(
      'SELECT e.sender_domain AS senderDomain, e.subject, e.message_date AS messageDate, e.matched_signals_json AS matchedSignalsJson FROM application_submission_email_evidence e WHERE e.application_id = ? ORDER BY e.message_date DESC LIMIT 5'
    ).all(item.applicationId).map((entry) => {
      const evidence = entry as { senderDomain: string; subject: string; messageDate: string; matchedSignalsJson: string };
      let matchedSignals: string[] = [];
      try {
        const parsed: unknown = JSON.parse(evidence.matchedSignalsJson);
        if (Array.isArray(parsed)) matchedSignals = parsed.filter((value): value is string => typeof value === 'string').slice(0, 12);
      } catch { /* Stored evidence remains visible without untrusted signal details. */ }
      return { senderDomain: evidence.senderDomain, subject: evidence.subject, messageDate: evidence.messageDate, matchedSignals };
    }),
    review: review ? {
      pageUrl: review.pageUrl, fields: review.fields, evidence: review.evidence,
      attachments: review.attachments.map((attachment) => ({
        label: attachment.label, required: attachment.required,
        files: attachment.files.map((file) => ({ name: file.name, sizeBytes: file.sizeBytes, contentType: file.contentType }))
      })),
      formModel: review.formModel, fillPlan: review.fillPlan,
      additionalFieldCount: review.additionalFieldCount,
      submitControlCount: review.submitControlCount, submitControlIndex: review.submitControlIndex, submitControlLabel: review.submitControlLabel,
      submissionPayloadGate: review.submissionPayloadGate
    } : null,
    selectedDocuments: preparation.selectedDocuments,
    requiresManualReview: Boolean(
      review?.fields.some((field) => field.required && field.status === 'manual-review') ||
      review?.evidence.some((entry) => entry.verifyResult !== 'passed')
    ),
    manualReviewFields: [
      ...(review?.fields.filter((field) => field.required && field.status === 'manual-review').map((field) => field.label) ?? []),
      ...(review?.evidence.filter((entry) => entry.verifyResult !== 'passed').map((entry) => entry.label + ' (autofill verification failed)') ?? [])
    ],
    canSubmit,
    blockers,
    recovery,
    reasons: [...new Set(reasons)],
    reviewHash,
    approvalToken: approval?.token ?? null,
    approvalExpiresAt: approval?.expiresAt ?? null
  };
}

export function mayApproveApplicationApiSubmission(
  transport: 'native_form' | 'api' | null,
  explicitlyConfirmed: boolean
): boolean {
  return transport !== 'api' || explicitlyConfirmed === true;
}

export async function approveAndSubmitApplication(input: {
  sessionId: string; itemId: string; reviewHash: string; approvalToken: string;
  confirmed: boolean; manualReviewConfirmed: boolean; duplicateOverrideConfirmed?: boolean;
  apiSubmissionConfirmed?: boolean;
}): Promise<ApplicationSubmissionResult> {
  if (input.confirmed !== true || input.manualReviewConfirmed !== true) {
    throw new Error('Explicit approval and confirmation of manual screening/legal review are required.');
  }
  const preview = await getApplicationSubmissionPreview(
    input.sessionId,
    input.itemId,
    false,
    input.duplicateOverrideConfirmed === true,
    true
  );
  if (preview.reviewHash !== input.reviewHash) throw new Error('The application changed after review. Refresh the review and approve the current version.');
  if (!mayApproveApplicationApiSubmission(
    preview.review?.submissionPayloadGate.transport ?? null,
    input.apiSubmissionConfirmed === true
  )) {
    throw new Error('Confirm that the captured same-origin API endpoint is the employer final-application submission endpoint, not an upload or auxiliary operation.');
  }
  if (!preview.canSubmit || !preview.permission || !preview.review) {
    throw new Error(preview.reasons.join(' ') || 'The current review is not ready for submission.');
  }
  const approvalConsumed = consumeApplicationSubmissionApproval(input.approvalToken, {
    applicationId: preview.applicationId,
    sessionId: input.sessionId,
    itemId: input.itemId,
    reviewHash: preview.reviewHash
  });
  if (!approvalConsumed) throw new Error('This submission approval expired or was already used. Reload the live review and approve the current form again.');
  const approvedControlIndex = preview.review.submitControlIndex;
  if (approvedControlIndex === null) throw new Error('The employer submit control is no longer available. Refresh the review.');
  const permission = preview.permission;
  const approvedReview = {
    ...preview.review,
    attachments: preview.submissionDocumentEvidence ?? preview.review.attachments
  };
  const item = getApplicationSessionItem(input.itemId);
  const approvedAdapter = item?.adapter;
  if (!item || item.sessionId !== input.sessionId || !approvedAdapter ||
      approvedAdapter.host !== permission.host || approvedAdapter.platformId !== permission.platformId) {
    throw new Error('The approved destination no longer matches this queue item.');
  }
  const id = randomUUID();
  const approvalHash = createHash('sha256').update(input.approvalToken).digest('hex');
  const timestamp = new Date().toISOString();
  const client = getDatabase().sqlite;
  client.transaction(() => {
    const currentPermission = requireApplicationCapability(preview.applicationId, 'submit');
    if (currentPermission.id !== approvedAdapter.id || currentPermission.host !== permission.host) {
      throw new Error('The employer permission changed after approval.');
    }
    const duplicate = findExactDuplicateApplicationSubmission(client, preview.applicationId);
    if (!mayOverrideDuplicateApplicationSubmission(duplicate, preview.applicationId, item.duplicateOverrideConfirmed || input.duplicateOverrideConfirmed === true)) {
      throw new Error(duplicate?.duplicateApplicationId === preview.applicationId
        ? 'A submission already exists for this application. Verify its employer-side result first.'
        : duplicate?.status === 'uncertain'
          ? 'An exact duplicate application has an uncertain employer-side outcome. Verify it directly before retrying.'
          : duplicate?.status === 'submitted'
            ? 'An exact duplicate employer source job ID or apply URL already has a submission. Confirm an intentional reapplication first.'
            : 'An exact duplicate employer source job ID or apply URL is already approved or in progress.');
    }
    const platformDaily = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs r JOIN application_adapters a ON a.id = r.adapter_id WHERE a.platform_id = ? AND julianday(r.created_at) >= julianday('now','-1 day') AND r.status NOT IN ('cancelled','manual_required')").get(approvedAdapter.platformId) as { count: number };
    const platformActive = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs r JOIN application_adapters a ON a.id = r.adapter_id WHERE a.platform_id = ? AND r.status IN ('approved','submitting')").get(approvedAdapter.platformId) as { count: number };
    const sessionInfo = client.prepare('SELECT max_concurrency, daily_quota FROM application_sessions WHERE id = ?').get(input.sessionId) as { max_concurrency: number; daily_quota: number } | undefined;
    if (!sessionInfo) throw new Error('Application session was not found.');
    const sessionActive = client.prepare("SELECT COUNT(*) AS count FROM application_session_items WHERE session_id = ? AND status = 'submitting'").get(input.sessionId) as { count: number };
    const sessionDaily = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs WHERE session_id = ? AND julianday(created_at) >= julianday('now','-1 day') AND status NOT IN ('cancelled','manual_required')").get(input.sessionId) as { count: number };
    if (platformDaily.count >= MAX_PLATFORM_SUBMISSIONS_PER_DAY || platformActive.count >= MAX_PLATFORM_SUBMISSION_CONCURRENCY) {
      throw new Error('The Maxer platform-wide ATS limit was reached before approval could be reserved.');
    }
    const employerDaily = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs WHERE adapter_id = ? AND julianday(created_at) >= julianday('now','-1 day') AND status NOT IN ('cancelled','manual_required')").get(approvedAdapter.id) as { count: number };
    const employerActive = client.prepare("SELECT COUNT(*) AS count FROM application_submission_runs WHERE adapter_id = ? AND status IN ('approved','submitting')").get(approvedAdapter.id) as { count: number };
    if (employerDaily.count >= currentPermission.maxDailySubmissions || employerActive.count >= currentPermission.maxConcurrency) {
      throw new Error('The employer platform rate or concurrency limit was reached before approval could be reserved.');
    }
    if (sessionDaily.count >= sessionInfo.daily_quota || sessionActive.count >= sessionInfo.max_concurrency) {
      throw new Error('The application session quota or concurrency limit was reached before approval could be reserved.');
    }
    const changed = client.prepare("UPDATE application_session_items SET status = 'submitting', last_error = NULL, updated_at = ? WHERE id = ? AND session_id = ? AND status = 'awaiting_approval'")
      .run(timestamp, input.itemId, input.sessionId).changes;
    if (!changed) throw new Error('The queue item is no longer awaiting your approval.');
    client.prepare('INSERT INTO application_submission_runs (id, application_id, session_id, session_item_id, adapter_id, approval_hash, status, manual_review_confirmed_at, approved_at, started_at, review_snapshot_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, preview.applicationId, input.sessionId, input.itemId, approvedAdapter.id, approvalHash, 'submitting', timestamp, timestamp, timestamp,
        JSON.stringify({ ...preview.reviewSnapshot, capturedAt: timestamp }), timestamp, timestamp);
    recordApplicationSubmissionDocuments({
      client, submissionRunId: id, applicationId: preview.applicationId,
      attachments: preview.submissionDocumentEvidence ?? [], recordedAt: timestamp
    });
    client.prepare("UPDATE application_sessions SET status = 'running', pause_reason = NULL, pause_reason_code = NULL, updated_at = ? WHERE id = ?").run(timestamp, input.sessionId);
  }).immediate();

  let result: { clicked: true; confirmed: boolean; result: 'possible_success_requires_manual_verification' | 'outcome_uncertain'; pageUrl: string };
  try {
    result = await submitReviewedBrowserApplication(
      preview.applicationId,
      permission.host,
      approvedReview.pageUrl,
      approvedControlIndex,
      approvedReview
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The browser submission outcome could not be verified.';
    if (error instanceof BrowserSubmissionPayloadRejectedError) {
      return markSubmissionPayloadRejected(id, input.itemId, input.sessionId, message);
    }
    return markUncertainSubmission(id, input.itemId, input.sessionId, message);
  }
  if (result.confirmed) {
    recordSubmissionResult(id, input.itemId, input.sessionId, preview.applicationId, result, true);
    return { status: 'submitted', confirmed: true, result: 'The employer page displayed a submission confirmation.' };
  }
  return markUncertainSubmission(id, input.itemId, input.sessionId, result.result === 'possible_success_requires_manual_verification' ? 'The employer page showed possible confirmation signals, but the adapter contract is not live-verified. Open the employer account or receipt email and confirm the application before resolving this item or retrying.' : 'The submit control was activated, but no reliable employer confirmation was detected. Verify directly with the employer before retrying.', result);
}

function markSubmissionPayloadRejected(id: string, itemId: string, sessionId: string, message: string): ApplicationSubmissionResult {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const error = message.replace(/\s+/g, ' ').slice(0, 500);
  client.transaction(() => {
    client.prepare("UPDATE application_submission_runs SET status = 'manual_required', error = ?, completed_at = ?, confirmation_snapshot_json = ?, updated_at = ? WHERE id = ?")
      .run(error, timestamp, JSON.stringify({ version: 1, state: 'blocked_before_transmission', recordedAt: timestamp }), timestamp, id);
    client.prepare("UPDATE application_session_items SET status = 'awaiting_approval', submission_result = 'Outgoing request blocked before transmission.', last_error = ?, updated_at = ? WHERE id = ?")
      .run(error, timestamp, itemId);
    client.prepare("UPDATE application_sessions SET status = 'running', pause_reason = NULL, pause_reason_code = NULL, updated_at = ? WHERE id = ?")
      .run(timestamp, sessionId);
  }).immediate();
  createUserNotification({
    kind: 'action_required',
    title: 'Application request blocked before submission',
    body: 'Maxer stopped the outgoing request because its payload did not match the reviewed form. No application request was sent. Reload the employer form before trying again.',
    href: '/application-sessions',
    dedupeKey: 'submission-payload-blocked:' + id
  });
  return {
    status: 'blocked',
    confirmed: false,
    error: 'The outgoing request was blocked before it was sent. Reload the employer form and review it again, or submit manually.'
  };
}

function recordSubmissionResult(
  id: string, itemId: string, sessionId: string, applicationId: string,
  result: { clicked: true; confirmed: boolean; result: string; pageUrl: string; pageTitle?: string; evidenceExcerpt?: string; httpStatus?: number | null }, confirmed: boolean
): void {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  let receiptPageUrl = '';
  try {
    const url = new URL(result.pageUrl);
    if (url.protocol === 'https:' && !url.username && !url.password) receiptPageUrl = url.origin + url.pathname;
  } catch { /* Keep an empty URL when the employer destination is invalid. */ }
  const summary = JSON.stringify({ method: 'approved_browser_submit', confirmed, result: result.result, pageUrl: receiptPageUrl });
  client.transaction(() => {
    client.prepare('UPDATE application_submission_runs SET status = ?, completed_at = ?, result_json = ?, confirmation_snapshot_json = ?, updated_at = ? WHERE id = ?')
      .run(confirmed ? 'submitted' : 'uncertain', timestamp, summary,
        createApplicationSubmissionConfirmationSnapshot({
          confirmed,
          result: result.result,
          pageUrl: result.pageUrl,
          ...(result.pageTitle === undefined ? {} : { pageTitle: result.pageTitle }),
          ...(result.evidenceExcerpt === undefined ? {} : { evidenceExcerpt: result.evidenceExcerpt }),
          ...(result.httpStatus === undefined ? {} : { httpStatus: result.httpStatus }),
          recordedAt: timestamp
        }), timestamp, id);
    client.prepare('UPDATE application_session_items SET status = ?, submission_result = ?, submitted_at = ?, last_error = NULL, updated_at = ? WHERE id = ?')
      .run(confirmed ? 'submitted' : 'needs_user', confirmed ? 'Employer confirmation detected.' : 'Submission requires manual verification.', confirmed ? timestamp : null, timestamp, itemId);
    if (confirmed) {
      const current = client.prepare('SELECT status FROM applications WHERE id = ?').get(applicationId) as { status: string } | undefined;
      captureAppliedResumeVariant(applicationId);
      client.prepare("UPDATE applications SET status = 'applied', applied_at = COALESCE(applied_at, ?), follow_up_at = COALESCE(follow_up_at, ?), updated_at = ? WHERE id = ?")
        .run(timestamp, getDefaultApplicationFollowUpAt(new Date(timestamp)), timestamp, applicationId);
      if (current?.status !== 'applied') client.prepare("INSERT INTO application_status_events (id, application_id, from_status, to_status, occurred_at, note) VALUES (?, ?, ?, 'applied', ?, 'Employer submission confirmation detected after explicit user approval')").run(randomUUID(), applicationId, timestamp);
      client.prepare("UPDATE application_sessions SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND NOT EXISTS (SELECT 1 FROM application_session_items WHERE session_id = ? AND status NOT IN ('submitted','blocked','failed'))").run(timestamp, timestamp, sessionId, sessionId);
    }
  }).immediate();
}

function markUncertainSubmission(
  id: string,
  itemId: string,
  sessionId: string,
  message: string,
  evidence?: { result: string; pageUrl: string; pageTitle?: string; evidenceExcerpt?: string; httpStatus?: number | null }
): ApplicationSubmissionResult {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const error = message.replace(/\s+/g, ' ').slice(0, 500);
  client.transaction(() => {
    client.prepare("UPDATE application_submission_runs SET status = 'uncertain', error = ?, completed_at = ?, confirmation_snapshot_json = ?, updated_at = ? WHERE id = ?")
      .run(error, timestamp, createApplicationSubmissionConfirmationSnapshot({
        confirmed: false,
        result: evidence?.result === 'possible_success_requires_manual_verification'
          ? 'Possible employer confirmation detected; verify directly with the employer.'
          : evidence
            ? 'The employer submission was attempted, but confirmation was not detected.'
            : error,
        pageUrl: evidence?.pageUrl ?? '',
        ...(evidence?.pageTitle === undefined ? {} : { pageTitle: evidence.pageTitle }),
        ...(evidence?.evidenceExcerpt === undefined ? {} : { evidenceExcerpt: evidence.evidenceExcerpt }),
        ...(evidence?.httpStatus === undefined ? {} : { httpStatus: evidence.httpStatus }),
        recordedAt: timestamp
      }), timestamp, id);
    client.prepare("UPDATE application_session_items SET status = 'needs_user', last_error = ?, updated_at = ? WHERE id = ?").run(error, timestamp, itemId);
    client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = 'Submission outcome needs manual verification', pause_reason_code = 'uncertain_submission', updated_at = ? WHERE id = ?").run(timestamp, sessionId);
  }).immediate();
  createUserNotification({
    kind: 'action_required',
    title: 'Verify an application submission',
    body: 'Maxer could not confirm whether the employer received this application. Check your employer account before resolving the queue item.',
    href: '/application-sessions',
    dedupeKey: 'submission-uncertain:' + id
  });
  return { status: 'uncertain', confirmed: false, error: 'Submission result is uncertain. Verify directly with the employer; Maxer will not retry automatically.' };
}

const MAX_PLATFORM_SUBMISSIONS_PER_DAY = 25;
const MAX_PLATFORM_SUBMISSION_CONCURRENCY = 2;
let interruptedSubmissionRecoveryDone = false;

export function recoverInterruptedApplicationSubmissions(): void {
  if (interruptedSubmissionRecoveryDone) return;
  interruptedSubmissionRecoveryDone = true;
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  client.transaction(() => {
    const interrupted = client.prepare("SELECT id, session_id AS sessionId, session_item_id AS itemId FROM application_submission_runs WHERE status IN ('approved','submitting')").all() as Array<{ id: string; sessionId: string; itemId: string }>;
    for (const row of interrupted) {
      client.prepare("UPDATE application_submission_runs SET status = 'uncertain', error = 'The app restarted during submission. Verify the employer outcome before any retry.', completed_at = ?, updated_at = ? WHERE id = ?").run(timestamp, timestamp, row.id);
      client.prepare("UPDATE application_session_items SET status = 'needs_user', last_error = 'The app restarted during submission. Verify the employer outcome before any retry.', updated_at = ? WHERE id = ?").run(timestamp, row.itemId);
      client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = 'An interrupted submission needs manual verification', pause_reason_code = 'uncertain_submission', updated_at = ? WHERE id = ?").run(timestamp, row.sessionId);
    }
  }).immediate();
}
