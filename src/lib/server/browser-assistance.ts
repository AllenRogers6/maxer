import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizePublicHttpsUrl } from '../application-platforms.js';
import { parseInternationalProfilePhone, validateInternationalProfilePhone } from '../international-profile.js';
import { APPLICATION_PROFILE_FIELDS, resolveConfiguredProfileField, resolveConfiguredEmployerApplicationLandingUrl, type ApplicationProfileField } from '../application-adapter-config.js';
import { buildApplicationFormModel, classifyApplicationFormWidget, type ApplicationFormModel } from './application-form-model.js';
import { buildApplicationFillPlan, type ApplicationFillPlan } from './application-fill-plan.js';
import {
  getApplicationAdapterFieldSelector,
  getApplicationAdapterSubmissionSpec,
  getApplicationAdapterUploadSpec,
  isApplicationAdapterHost,
  isApplicationAdapterUploadFileAllowed,
  isApplicationAdapterUploadContentAllowed,
  resolveApplicationAdapterUrl,
  resolveApplicationAdapterUrlFromCandidates,
  resolveEmployerApplicationLandingUrl
} from '../application-adapters.js';
export { resolveEmployerApplicationLandingUrl } from '../application-adapters.js';
import { getBrowserDriver, type BrowserDriverAttention, type BrowserDriverSession, type BrowserLocator, type BrowserPage, type BrowserPageInspection, type BrowserProvider, type BrowserUploadNetworkDiagnostic } from './browser-driver.js';
import { createSubmissionPayloadSnapshot, type SubmissionPayloadSnapshot } from './application-submission-payload.js';
import { assessAdapterSubmissionResponse } from './application-adapter-contracts.js';
import {
  shouldRetryBrowserComboboxPointerOpen,
  shouldRetryBrowserComboboxKeyboardOpen,
  readBrowserControlValidity,
  selectBrowserComboboxOption,
  ensureInternationalPhoneCountry,
  parseInternationalPhoneValue,
  validateInternationalPhoneValue,
  phoneWidgetNationalValue,
  confirmedProfileReadbackMatches
} from './browser-assistance-widgets.js';
import type { BrowserControlValidity } from './browser-assistance-widgets.js';
export { shouldRetryBrowserComboboxPointerOpen, shouldRetryBrowserComboboxKeyboardOpen, parseInternationalPhoneValue, validateInternationalPhoneValue } from './browser-assistance-widgets.js';
import { BrowserAssistanceError, BrowserSubmissionPayloadRejectedError } from './browser-assistance-errors.js';
import type { BrowserAssistanceErrorCode } from './browser-assistance-errors.js';
import { captureBrowserApiSubmissionPayloadForSession, submitReviewedBrowserApplicationForSession } from './browser-assistance-submission.js';
import type { BrowserSubmissionRuntime, BrowserAutofillRuntime } from './browser-assistance-runtime.js';
import { fillReviewedApplicationAnswersForSession, getApplicationBrowserQuestionsForSession } from './browser-assistance-question-workflow.js';
import type { BrowserQuestionCache, BrowserQuestionWorkflowRuntime } from './browser-assistance-question-workflow.js';
import type { BrowserApplicationQuestion } from './browser-assistance-questions.js';
export { buildBrowserApplicationQuestions, applicationCityOptionMatches, confirmedProfileValueForMaxLength, browserTextValueFitsMaxLength, reviewedApplicationValueReadbackMatches, splitApplicationMultiSelectAnswer, applicationAnswerMatchesOption, resolveBrowserQuestionControlIndices } from './browser-assistance-questions.js';
export type { BrowserApplicationQuestionKind, BrowserQuestionControlIdentity, BrowserApplicationQuestion, BrowserQuestionControl } from './browser-assistance-questions.js';


import {
  advanceToApplicationFormForSession,
  hasNewBrowserFormValidation,
  hasBrowserFormAdvanced,
  createBrowserFormCheckpointHash,
  getApplicationFormCheckpointHashForSession,
  advanceApplicationFormStepForSession
} from './browser-assistance-progress.js';
import type { BrowserFormProgressState, BrowserFormCheckpointControlIdentity, BrowserProgressRuntime } from './browser-assistance-progress.js';
export { hasNewBrowserFormValidation, hasBrowserFormAdvanced, createBrowserFormCheckpointHash } from './browser-assistance-progress.js';
export type { BrowserFormProgressState, BrowserFormCheckpointControlIdentity } from './browser-assistance-progress.js';

import { attachSelectedApplicationDocumentsForSession } from './browser-assistance-attachments.js';
import type { VerifiedEmployerAttachment, BrowserAttachmentRuntime } from './browser-assistance-attachments.js';
import {
  isEmployerFileInputAvailable,
  resolveEmployerAttachmentReviewFiles,
  hasSuccessfulGreenhouseUploadStorageResponse,
  isConfirmedGreenhouseUploadAttachment
} from './browser-assistance-attachments.js';
export {
  isEmployerFileInputAvailable,
  resolveEmployerAttachmentReviewFiles,
  hasSuccessfulGreenhouseUploadStorageResponse,
  isConfirmedGreenhouseUploadAttachment
} from './browser-assistance-attachments.js';

import { autofillConfirmedProfileForSession } from './browser-assistance-autofill.js';
import type { BrowserAutofillResult } from './browser-assistance-autofill.js';
export type { BrowserAutofillResult } from './browser-assistance-autofill.js';

import {
  cleanBrowserLabel, fieldSignal, isCurrentEmploymentCheckbox, classifyConfirmedProfileField,
  isConfirmedPhoneCountryControl, isConfirmedCurrentResidenceCountry, profileLocationParts,
  formatProfileDateForControl, profileCollectionValues, confirmedProfileOptionMatches,
  confirmedProfileFieldValueForControl, resolveConfirmedProfileControlIndex
} from './browser-assistance-profile.js';
import type { ConfirmedProfileField, BrowserFormField, ConfirmedProfileControlIdentity } from './browser-assistance-profile.js';
import {
  cleanQuestionText, humanizeQuestionName, buildBrowserApplicationQuestions, normalizeApplicationAnswerOption,
  applicationCityOptionMatches, normalizeApplicationCountryOption, confirmedProfileValueForMaxLength,
  browserTextValueFitsMaxLength, reviewedApplicationValueReadbackMatches, splitApplicationMultiSelectAnswer,
  applicationAnswerMatchesOption, resolveBrowserQuestionControlIndices, resolveApplicationFormFieldSelector
} from './browser-assistance-questions.js';
import type { BrowserApplicationQuestionKind, BrowserQuestionControlIdentity, BrowserApplicationQuestion, BrowserQuestionControl } from './browser-assistance-questions.js';
import {
  detectBrowserVerification, getBrowserPageControlSignals, classifyBrowserPageKind,
  resolveSupportedApplicationUrl, resolveSupportedApplicationUrlFromCandidates, isPermittedBrowserRequestUrl
} from './browser-assistance-page.js';
import type { BrowserVerificationKind, BrowserVerificationAttention, BrowserPageKind, BrowserPageControlSignal } from './browser-assistance-page.js';
import { parseGreenhouseJobBoardSchema, resolveGreenhouseBoardJobIdentifiers, loadGreenhouseApplicationSchema } from './browser-assistance-greenhouse.js';
import type { GreenhouseSchemaField, GreenhouseApplicationSchema } from './browser-assistance-greenhouse.js';
import {
  createBrowserReviewValueFingerprint, buildBrowserReviewValueFingerprints, buildBrowserReviewFields,
  findMissingRequiredGreenhouseSchemaFields
} from './browser-assistance-review.js';
import type {
  BrowserReviewFieldStatus, BrowserReviewField, BrowserReviewAttachmentField, BrowserFinalApplicationReview, BrowserReviewControl
} from './browser-assistance-review.js';

export { cleanBrowserLabel, fieldSignal, isCurrentEmploymentCheckbox, classifyConfirmedProfileField, isConfirmedPhoneCountryControl, isConfirmedCurrentResidenceCountry, parseConfirmedProfileName, parseProfileMonthYear, formatProfileDateForControl, confirmedProfileOptionMatches, confirmedProfileFieldValueForControl, confirmedProfileFieldValue, matchesConfirmedProfileControl, resolveConfirmedProfileControlIndex } from './browser-assistance-profile.js';
export type { ConfirmedProfileField, BrowserFormField, ConfirmedProfileControlIdentity } from './browser-assistance-profile.js';
export { buildBrowserApplicationQuestions, applicationCityOptionMatches, confirmedProfileValueForMaxLength, browserTextValueFitsMaxLength, reviewedApplicationValueReadbackMatches, splitApplicationMultiSelectAnswer, applicationAnswerMatchesOption, resolveBrowserQuestionControlIndices } from './browser-assistance-questions.js';
export type { BrowserApplicationQuestionKind, BrowserQuestionControlIdentity, BrowserApplicationQuestion, BrowserQuestionControl } from './browser-assistance-questions.js';
export { parseGreenhouseJobBoardSchema, resolveGreenhouseBoardJobIdentifiers } from './browser-assistance-greenhouse.js';
export type { GreenhouseSchemaField, GreenhouseApplicationSchema } from './browser-assistance-greenhouse.js';
export { createBrowserReviewValueFingerprint, buildBrowserReviewFields, findMissingRequiredGreenhouseSchemaFields } from './browser-assistance-review.js';
export type { BrowserReviewFieldStatus, BrowserReviewField, BrowserReviewAttachmentField, BrowserFinalApplicationReview, BrowserReviewControl } from './browser-assistance-review.js';
export { detectBrowserVerification, classifyBrowserPageKind, resolveSupportedApplicationUrl, resolveSupportedApplicationUrlFromCandidates, isPermittedBrowserRequestUrl } from './browser-assistance-page.js';
export type { BrowserVerificationKind, BrowserVerificationAttention, BrowserPageKind, BrowserPageControlSignal } from './browser-assistance-page.js';
export type { BrowserProvider } from './browser-driver.js';
export type { BrowserAssistanceErrorCode } from './browser-assistance-errors.js';
export { BrowserAssistanceError, BrowserSubmissionPayloadRejectedError } from './browser-assistance-errors.js';

import { getDatabase } from './db/index.js';
import { buildStructuredResumeEntries } from './structured-resume.js';
import { skillEquivalentPhrases } from './resume-matching.js';
import { getSearchPreferences } from './jobs.js';
import { recordBrowserDebug } from './browser-debug.js';
import { getConnectedAccount } from './connected-accounts.js';
import { getConfirmedResumeProfile, getResumeDocument } from './resumes.js';
import { getResumeTailoring } from './resume-tailorings.js';
import { getCoverLetter } from './cover-letters.js';
import { getApplicationPreparationReview } from './application-preparation.js';
import { buildCoverLetterDocumentBlocks, buildResumeDocumentBlocks, renderDocumentPdf } from './document-rendering.js';
import {
  listApplicationAnswerDrafts,
  getApplicationAdapterMappingConfig,
  stableApplicationAnswerQuestionKey,
  pauseApplicationSessionsForInterruption,
  pauseApplicationSessionsForVerification,
  requireApplicationCapability,
  resumeApplicationSessionsAfterVerification
} from './application-automation.js';
import { isVaultUnlocked, registerVaultLockHandler, requireRecentVaultAuthentication } from './vault.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { getReusableApplicationQuestionKey, isEmployerScopedApplicationQuestion } from './application-question-intents.js';
import {
  buildBrowserFieldIdentitySignals,
  scoreBrowserFieldIdentitySignals,
  createBrowserFieldEvidenceRecord,
  mayWriteBrowserField,
  type BrowserFieldEvidenceRecord,
  type BrowserFieldMappingRule
} from './application-field-evidence.js';

export interface BrowserAssistanceSession {
  id: string;
  applicationId: string;
  accountId: string | null;
  provider: BrowserProvider;
  employerName: string;
  title: string;
  host: string;
  startedAt: string;
  status: 'running' | 'paused' | 'interrupted' | 'stopped';
  attention: BrowserVerificationAttention | null;
  recovered?: boolean;
  headless: boolean;
}

interface BrowserTarget extends Omit<BrowserAssistanceSession, 'accountId' | 'status' | 'attention' | 'recovered' | 'headless'> {
  url: string;
}

interface ActiveBrowserSession {
  details: BrowserAssistanceSession;
  driverSession: BrowserDriverSession;
  page: BrowserPage;
  monitor: NodeJS.Timeout | null;
  leaseHeartbeat: NodeJS.Timeout | null;
  evidenceLedger: BrowserFieldEvidenceRecord[];
  verifiedAttachments: VerifiedEmployerAttachment[];
  submissionPayloadKey: string;
  submissionPayloadSnapshot: SubmissionPayloadSnapshot | null;
  questionCache: BrowserQuestionCache | null;
  formModelSnapshot?: ApplicationFormModel | null;
  fillPlanSnapshot?: ApplicationFillPlan | null;
}

interface BrowserHandoffField {
  index: number;
  tagName: string;
  type: string;
  id: string;
  name: string;
  autocomplete: string;
  label: string;
  value: string;
}

interface BrowserHandoffState {
  url: string;
  scrollX: number;
  scrollY: number;
  fields: BrowserHandoffField[];
}

const MAX_BROWSER_HANDOFF_FIELDS = 150;
const MAX_BROWSER_HANDOFF_BYTES = 256 * 1024;
const MAX_BROWSER_HANDOFF_FIELD_LENGTH = 8192;
const MAX_EMPLOYER_UPLOAD_FILE_BYTES = 10 * 1024 * 1024;
const MAX_EMPLOYER_UPLOAD_TOTAL_BYTES = 30 * 1024 * 1024;
const MAX_GREENHOUSE_UPLOAD_FILE_BYTES = 100 * 1000 * 1000;
const MAX_GREENHOUSE_UPLOAD_TOTAL_BYTES = 100 * 1000 * 1000;
const BROWSER_SESSION_LEASE_MS = 45_000;
const BROWSER_SESSION_HEARTBEAT_MS = 10_000;

const BROWSER_PROCESS_INSTANCE_ID = randomUUID();
let activeSession: ActiveBrowserSession | null = null;
let startingSession: Promise<BrowserAssistanceSession> | null = null;
let recoveryInitialized = false;

function initializeBrowserSessionRecovery(): void {
  if (recoveryInitialized) return;
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const interrupted = client.transaction(() => {
    const expired = client.prepare(
      "SELECT application_id AS applicationId FROM browser_assistance_sessions WHERE state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?)"
    ).all(timestamp) as Array<{ applicationId: string }>;
    client.prepare(
      "UPDATE browser_assistance_sessions SET state = 'interrupted', instance_id = NULL, attention_type = COALESCE(attention_type, 'session_interrupted'), attention_message = COALESCE(attention_message, 'The previous browser process ended unexpectedly. Start the assisted browser to restore its last encrypted profile checkpoint, then review the employer page manually.'), interrupted_at = ?, heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?)"
    ).run(timestamp, timestamp, timestamp, timestamp, timestamp);
    return expired;
  }).immediate();
  recoveryInitialized = true;
  for (const applicationId of new Set(interrupted.map((item) => item.applicationId))) {
    pauseApplicationSessionsForInterruption(applicationId, 'The previous browser process ended unexpectedly. Reopen the browser to restore its last encrypted checkpoint, inspect the live employer page, and continue this application.');
  }
}

function claimBrowserSessionLease(details: BrowserAssistanceSession): boolean {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const leaseExpiresAt = new Date(Date.now() + BROWSER_SESSION_LEASE_MS).toISOString();
  return client.transaction(() => {
    const active = client.prepare(
      "SELECT id FROM browser_assistance_sessions WHERE application_id = ? AND state IN ('running','paused') AND lease_expires_at > ? ORDER BY updated_at DESC LIMIT 1"
    ).get(details.applicationId, timestamp) as { id: string } | undefined;
    if (active) {
      throw new BrowserAssistanceError('Another Maxer process currently owns this employer browser session. Close it there or wait for its lease to expire before reopening it.', 409);
    }
    const prior = client.prepare(
      "SELECT id FROM browser_assistance_sessions WHERE application_id = ? AND (state = 'interrupted' OR (state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?))) ORDER BY updated_at DESC LIMIT 1"
    ).get(details.applicationId, timestamp) as { id: string } | undefined;
    if (prior) {
      const changed = client.prepare(
        "UPDATE browser_assistance_sessions SET account_id = ?, provider = ?, state = 'running', headless = ?, attention_type = NULL, attention_message = NULL, started_at = ?, interrupted_at = NULL, instance_id = ?, heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE id = ? AND (state = 'interrupted' OR (state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?)))"
      ).run(
        details.accountId, details.provider, details.headless ? 1 : 0, details.startedAt,
        BROWSER_PROCESS_INSTANCE_ID, timestamp, leaseExpiresAt, timestamp, prior.id, timestamp
      ).changes;
      if (changed !== 1) throw new BrowserAssistanceError('The previous browser session was claimed by another Maxer process. Refresh its status before continuing.', 409);
      details.id = prior.id;
      return true;
    }
    client.prepare(
      'INSERT INTO browser_assistance_sessions (id, application_id, account_id, provider, state, headless, attention_type, attention_message, started_at, interrupted_at, instance_id, heartbeat_at, lease_expires_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?, ?, ?)'
    ).run(
      details.id, details.applicationId, details.accountId, details.provider, 'running', details.headless ? 1 : 0,
      details.startedAt, BROWSER_PROCESS_INSTANCE_ID, timestamp, leaseExpiresAt, timestamp
    );
    return false;
  }).immediate();
}

function persistBrowserSession(details: BrowserAssistanceSession): boolean {
  const timestamp = new Date().toISOString();
  const active = details.status === 'running' || details.status === 'paused';
  const leaseExpiresAt = active
    ? new Date(Date.now() + BROWSER_SESSION_LEASE_MS).toISOString()
    : timestamp;
  const result = getDatabase().sqlite.prepare(
    'INSERT INTO browser_assistance_sessions (id, application_id, account_id, provider, state, headless, attention_type, attention_message, started_at, interrupted_at, instance_id, heartbeat_at, lease_expires_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id, provider = excluded.provider, state = excluded.state, headless = excluded.headless, attention_type = excluded.attention_type, attention_message = excluded.attention_message, started_at = excluded.started_at, interrupted_at = excluded.interrupted_at, heartbeat_at = excluded.heartbeat_at, lease_expires_at = excluded.lease_expires_at, updated_at = excluded.updated_at WHERE browser_assistance_sessions.instance_id = excluded.instance_id'
  ).run(
    details.id, details.applicationId, details.accountId, details.provider, details.status, details.headless ? 1 : 0,
    details.attention?.kind ?? null, details.attention?.message ?? null, details.startedAt,
    details.status === 'interrupted' ? timestamp : null, BROWSER_PROCESS_INSTANCE_ID, timestamp, leaseExpiresAt, timestamp
  );
  return result.changes === 1;
}

function refreshBrowserSessionLease(session: ActiveBrowserSession): boolean {
  const timestamp = new Date().toISOString();
  const leaseExpiresAt = new Date(Date.now() + BROWSER_SESSION_LEASE_MS).toISOString();
  const changed = getDatabase().sqlite.prepare(
    "UPDATE browser_assistance_sessions SET heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE id = ? AND instance_id = ? AND state IN ('running','paused') AND lease_expires_at > ?"
  ).run(timestamp, leaseExpiresAt, timestamp, session.details.id, BROWSER_PROCESS_INSTANCE_ID, timestamp).changes;
  return changed === 1;
}

async function handleLostBrowserSessionLease(session: ActiveBrowserSession): Promise<void> {
  if (activeSession !== session) return;
  activeSession = null;
  if (session.monitor) clearInterval(session.monitor);
  if (session.leaseHeartbeat) clearInterval(session.leaseHeartbeat);
  session.monitor = null;
  session.leaseHeartbeat = null;
  const timestamp = new Date().toISOString();
  const message = 'The employer browser session lease expired or changed owners. This browser was closed to prevent two processes from acting on the same application.';
  session.details.status = 'interrupted';
  session.details.attention = {
    kind: 'session_interrupted',
    message,
    detectedAt: timestamp
  };
  await session.driverSession.close().catch(() => undefined);
  const changed = getDatabase().sqlite.prepare(
    "UPDATE browser_assistance_sessions SET state = 'interrupted', attention_type = 'session_interrupted', attention_message = ?, interrupted_at = ?, heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE id = ? AND instance_id = ? AND state IN ('running','paused')"
  ).run(message, timestamp, timestamp, timestamp, timestamp, session.details.id, BROWSER_PROCESS_INSTANCE_ID).changes;
  if (changed) pauseApplicationSessionsForInterruption(session.details.applicationId, message);
}

function persistedBrowserSession(applicationId: string, target: BrowserTarget | null = getBrowserTarget(applicationId)): BrowserAssistanceSession | null {
  initializeBrowserSessionRecovery();
  const row = getDatabase().sqlite.prepare(
    'SELECT b.id, b.application_id AS applicationId, b.account_id AS accountId, b.provider, b.state, b.headless, b.attention_type AS attentionType, b.attention_message AS attentionMessage, b.started_at AS startedAt, j.employer_name AS employerName, j.title FROM browser_assistance_sessions b JOIN applications a ON a.id = b.application_id JOIN job_postings j ON j.id = a.job_posting_id WHERE b.application_id = ? ORDER BY b.updated_at DESC LIMIT 1'
  ).get(applicationId) as {
    id: string; applicationId: string; accountId: string | null; provider: BrowserProvider; state: BrowserAssistanceSession['status']; headless: number;
    attentionType: BrowserVerificationKind | null; attentionMessage: string | null; startedAt: string;
    employerName: string; title: string;
  } | undefined;
  if (!row) return null;
  const host = target?.host ?? '';
  return {
    id: row.id, applicationId: row.applicationId, accountId: row.accountId, provider: row.provider,
    employerName: row.employerName, title: row.title, host, startedAt: row.startedAt,
    status: row.state,
    headless: Boolean(row.headless),
    attention: row.attentionType && row.attentionMessage
      ? { kind: row.attentionType, message: row.attentionMessage, detectedAt: row.startedAt }
      : null
  };
}

async function markBrowserSessionInterrupted(session: ActiveBrowserSession): Promise<void> {
  if (session.monitor) clearInterval(session.monitor);
  if (session.leaseHeartbeat) clearInterval(session.leaseHeartbeat);
  session.monitor = null;
  session.leaseHeartbeat = null;
  if (activeSession === session) activeSession = null;
  session.details.status = 'interrupted';
  session.details.attention = {
    kind: 'session_interrupted',
    message: 'The browser process stopped unexpectedly. Start the assisted browser to restore the last encrypted profile checkpoint. Review the employer page manually; unsaved form changes may not be recoverable.',
    detectedAt: new Date().toISOString()
  };
  const persisted = persistBrowserSession(session.details);
  if (persisted) pauseApplicationSessionsForInterruption(session.details.applicationId, session.details.attention.message);
}

async function inspectActiveBrowserSession(session: ActiveBrowserSession): Promise<void> {
  if (activeSession !== session) return;
  if (!refreshBrowserSessionLease(session)) {
    await handleLostBrowserSessionLease(session);
    return;
  }
  if (!(await session.driverSession.isConnected().catch(() => false))) {
    await markBrowserSessionInterrupted(session);
    return;
  }
  let inspection: BrowserPageInspection;
  try { inspection = await session.page.inspect(); }
  catch {
    if (!(await session.driverSession.isConnected().catch(() => false))) await markBrowserSessionInterrupted(session);
    return;
  }
  const attention = detectBrowserVerification(inspection);
  if (!attention) return;
  if (session.details.attention?.kind === attention.kind && session.details.status === 'paused') return;
  session.details.attention = attention;
  session.details.status = 'paused';
  await session.driverSession.pause().catch(() => undefined);
  persistBrowserSession(session.details);
  pauseApplicationSessionsForVerification(session.details.applicationId, attention.message);
}

async function requireRunningBrowserSession(session: ActiveBrowserSession): Promise<void> {
  await inspectActiveBrowserSession(session);
  if (session.details.status === 'interrupted') {
    throw new BrowserAssistanceError(session.details.attention?.message ?? 'The browser session was interrupted. Reopen it to restore the last encrypted profile checkpoint.', 503);
  }
  if (session.details.attention) throw new BrowserAssistanceError(session.details.attention.message, 423);
  if (session.details.status === 'paused' || await session.driverSession.isPaused()) {
    throw new BrowserAssistanceError('Browser assistance is paused. Resume it from Applications after reviewing the visible employer page.', 423);
  }
}

async function monitorBrowserSession(session: ActiveBrowserSession): Promise<void> {
  await inspectActiveBrowserSession(session);
}

registerVaultLockHandler(async () => {
  const current = activeSession;
  if (!current?.details.accountId) return;
  try { await stopApplicationBrowserAssistance(current.details.applicationId); }
  catch { /* Driver cleanup still runs; vault lock remains mandatory. */ }
});


function getBrowserTarget(applicationId: string): BrowserTarget | null {
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT a.id AS applicationId, a.job_posting_id AS jobId, a.browser_application_url AS browserApplicationUrl, ' +
    'j.title, j.employer_name AS employerName, j.manual_url AS manualUrl ' +
    'FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id = ?'
  ).get(applicationId) as {
    applicationId: string;
    jobId: string;
    browserApplicationUrl: string | null;
    title: string;
    employerName: string;
    manualUrl: string | null;
  } | undefined;

  if (!row) return null;
  const sourceRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM job_source_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const customFeedRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM custom_feed_job_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const federatedRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM federated_job_records WHERE job_posting_id = ? ORDER BY last_synced_at DESC, origin_node_id, remote_job_id'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const applyCandidates = [
    row.browserApplicationUrl,
    ...sourceRecords.map((record) => record.applyUrl),
    ...customFeedRecords.map((record) => record.applyUrl),
    ...federatedRecords.map((record) => record.applyUrl)
  ];
  const resolved = resolveSupportedApplicationUrlFromCandidates([
    ...applyCandidates,
    ...sourceRecords.map((record) => record.sourceUrl),
    ...customFeedRecords.map((record) => record.sourceUrl),
    ...federatedRecords.map((record) => record.sourceUrl),
    row.manualUrl
  ], [...applyCandidates, row.manualUrl]);
  if (!resolved) return null;
  const employerLandingUrl = resolveEmployerApplicationLandingUrl(resolved.url);
  const routed = employerLandingUrl ? resolveSupportedApplicationUrl(employerLandingUrl) : null;
  const target = routed ?? resolved;

  return {
    id: '',
    applicationId: row.applicationId,
    provider: target.provider,
    employerName: row.employerName,
    title: row.title,
    host: target.host,
    startedAt: '',
    url: target.url
  };
}
export function getApplicationBrowserAssistanceState(applicationId: string): {
  supported: boolean;
  session: BrowserAssistanceSession | null;
  url: string | null;
  provider: BrowserProvider | null;
} {
  const target = getBrowserTarget(applicationId);
  const session = activeSession?.details.applicationId === applicationId ? activeSession.details : persistedBrowserSession(applicationId, target);
  return { supported: target !== null, session, url: target?.url ?? null, provider: target?.provider ?? session?.provider ?? null };
}

export async function hasLiveApplicationBrowserAssistanceSession(applicationId: string): Promise<boolean> {
  const current = activeSession;
  if (!current || current.details.applicationId !== applicationId) return false;
  const connected = await current.driverSession.isConnected().catch(() => false);
  const pageOpen = connected && !(await current.page.isClosed().catch(() => true));
  if (pageOpen) return true;
  await markBrowserSessionInterrupted(current);
  return false;
}

export function setApplicationBrowserAssistanceUrl(applicationId: string, value: string): string {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) {
    throw new BrowserAssistanceError('Enter a public HTTPS application-page URL. Local, private, and non-HTTPS destinations are not allowed.', 400);
  }
  const resolved = resolveSupportedApplicationUrl(normalized, null);
  const savedUrl = resolved?.url ?? normalized;
  const result = getDatabase().sqlite.prepare(
    'UPDATE applications SET browser_application_url = ?, updated_at = ? WHERE id = ?'
  ).run(savedUrl, new Date().toISOString(), applicationId);
  if (result.changes === 0) throw new BrowserAssistanceError('Application was not found.', 404);
  return savedUrl;
}

async function captureBrowserHandoffState(session: ActiveBrowserSession): Promise<BrowserHandoffState> {
  const url = await session.page.url();
  if (!isPermittedBrowserRequestUrl(url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The active employer page is outside the permitted host; its page state cannot be transferred.', 403);
  }
  const scroll = await session.page.locator('body').evaluate((element) => {
    const view = element.ownerDocument.defaultView;
    return {
      x: Math.max(0, Math.min(200_000, Math.round(view?.scrollX ?? 0))),
      y: Math.max(0, Math.min(200_000, Math.round(view?.scrollY ?? 0)))
    };
  });
  const controls = await session.page.locator('input, textarea, select').evaluateAll((elements) =>
    elements.slice(0, 150).flatMap((element, index) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      const autocomplete = control.getAttribute('autocomplete') ?? '';
      const label = Array.from(control.labels ?? []).map((item) => item.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      const name = control.getAttribute('name') ?? '';
      const identity = [control.id, name, autocomplete, label, control.getAttribute('aria-label') ?? '', control.getAttribute('placeholder') ?? '']
        .join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._\[\]-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const autocompleteTokens = autocomplete.toLowerCase().split(/\s+/);
      const excluded = /\b(work authorization|authorized to work|eligible to work|eligibility|work permit|sponsorship|visa|citizenship|immigration|race|ethnicity|gender|sex|pronoun|disability|veteran|military|date of birth|birth date|age|social security|ssn|criminal|background check|salary|compensation|desired pay|pay expectation|notice period|emergency|reference|current employer|previous employer|employer|company|organization|school|password|resume|cover letter|upload|legal|attestation|consent|privacy|demographic|accommodation|screening|question|preferred|desired|relocation|commute|work email|business email|employer email|work phone|office phone|alternate email|secondary email|alternate phone|secondary phone|street address|work location|manager|supervisor|recruiter|hiring manager|credit card|cc name|billing name|shipping name)\b/i.test(identity);
      const emailField = type === 'email' || autocompleteTokens.includes('email') || /\b(e mail|email)\b/i.test(identity);
      const phoneField = type === 'tel' || autocompleteTokens.includes('tel') || /\b(phone|telephone|mobile)\b/i.test(identity);
      const nameField = ['name', 'given-name', 'family-name'].some((token) => autocompleteTokens.includes(token)) ||
        /\b(full name|first name|given name|last name|family name|surname|applicant name|candidate name|name)\b/i.test(identity);
      const locationField = ['address-level2', 'address-level1', 'postal-code', 'country-name'].some((token) => autocompleteTokens.includes(token)) ||
        /\b(city|town|state|province|postal code|zip|country|current location)\b/i.test(identity);
      const countrySelect = tagName === 'select' &&
        (autocompleteTokens.includes('country-name') || /\bcountry\b/i.test(identity));
      if (excluded || control.disabled || control.getClientRects().length === 0 ||
          getComputedStyle(control).visibility === 'hidden' || control.value.length > 8192 ||
          (control instanceof HTMLInputElement && control.readOnly) ||
          (control instanceof HTMLSelectElement && control.multiple) ||
          autocompleteTokens.includes('off') ||
          !(emailField || phoneField || nameField || locationField) ||
          (tagName === 'select' && !countrySelect) ||
          (tagName === 'input' && !['text', 'email', 'tel'].includes(type)) ||
          !['input', 'select'].includes(tagName)) return [];
      return [{
        index,
        tagName,
        type,
        id: control.id,
        name,
        autocomplete,
        label,
        value: control.value
      }];
    })
  ) as BrowserHandoffField[];
  const state: BrowserHandoffState = {
    url,
    scrollX: scroll.x,
    scrollY: scroll.y,
    fields: controls.filter((field) => {
      const profileField = classifyConfirmedProfileField({
        tagName: field.tagName, type: field.type, id: field.id, name: field.name,
        autocomplete: field.autocomplete, label: field.label
      });
      return profileField !== null && profileField !== 'applicationSource' && field.value.length <= MAX_BROWSER_HANDOFF_FIELD_LENGTH;
    }).slice(0, MAX_BROWSER_HANDOFF_FIELDS)
  };
  while (state.fields.length && Buffer.byteLength(JSON.stringify(state), 'utf8') > MAX_BROWSER_HANDOFF_BYTES) {
    state.fields.pop();
  }
  return state;
}

async function restoreBrowserHandoffState(session: ActiveBrowserSession, state: BrowserHandoffState): Promise<number> {
  if (!isPermittedBrowserRequestUrl(state.url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The saved employer page URL is outside the permitted host.', 403);
  }
  await new Promise((resolve) => setTimeout(resolve, 400));
  const controls = session.page.locator('input, textarea, select');
  const count = await controls.count();
  let restored = 0;
  for (const field of state.fields) {
    if (field.index >= count) continue;
    const locator = controls.nth(field.index);
    try {
      const identity = await locator.evaluate((element) => {
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const tagName = control.tagName.toLowerCase();
        const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
        const autocomplete = control.getAttribute('autocomplete') ?? '';
        const label = Array.from(control.labels ?? []).map((item) => item.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        return {
          tagName,
          type,
          id: control.id,
          name: control.getAttribute('name') ?? '',
          autocomplete,
          label,
          disabled: control.disabled
        };
      });
      if (identity.disabled || identity.tagName !== field.tagName || identity.type !== field.type ||
          identity.id !== field.id || identity.name !== field.name || identity.autocomplete !== field.autocomplete ||
          (field.label && identity.label !== field.label) ||
          classifyConfirmedProfileField(identity) === null) continue;

      if (field.tagName === 'select') {
        const selected = await locator.inputValue();
        if (selected.trim() || !field.value) continue;
        await locator.selectOption(field.value);
        restored += 1;
        continue;
      }
      if (!field.value || (await locator.inputValue()).trim()) continue;
      await locator.fill(field.value);
      restored += 1;
    } catch {
      continue;
    }
  }
  await session.page.scrollTo(state.scrollX, state.scrollY).catch(() => undefined);
  return restored;
}

export async function reopenApplicationBrowserAssistanceVisible(
  applicationId: string,
  accountId: string | null = null
): Promise<{ session: BrowserAssistanceSession; pageUrl: string; restoredFieldCount: number; hadLiveSession: boolean }> {
  const target = getBrowserTarget(applicationId);
  if (!target) throw new BrowserAssistanceError('Open a direct employer application page before reopening the visible browser.', 422);
  let pageUrl = target.url;
  let state: BrowserHandoffState | null = null;
  const current = activeSession;
  const hadLiveSession = current?.details.applicationId === applicationId;
  if (hadLiveSession && current) {
    try {
      const currentUrl = await current.page.url();
      pageUrl = resolveEmployerApplicationLandingUrl(currentUrl) ?? currentUrl;
      state = await captureBrowserHandoffState(current);
    } catch {
      state = null;
    }
  }
  if (!isPermittedBrowserRequestUrl(pageUrl, target.provider, target.host)) {
    throw new BrowserAssistanceError('The current employer page cannot be reopened because it is outside the permitted host.', 403);
  }
  await stopApplicationBrowserAssistance(applicationId);
  const session = await startApplicationBrowserAssistance(applicationId, accountId, false, pageUrl);
  let restoredFieldCount = 0;
  if (state && session.status === 'running' && !session.attention) {
    const handoffSession = activeSession;
    if (handoffSession?.details.applicationId === applicationId) {
      restoredFieldCount = await restoreBrowserHandoffState(handoffSession, state).catch(() => 0);
    }
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'visible browser handoff completed', { hadLiveSession, restoredFields: restoredFieldCount, host: new URL(pageUrl).hostname });
  return { session, pageUrl, restoredFieldCount, hadLiveSession };
}

export async function startApplicationBrowserAssistance(applicationId: string, accountId: string | null = null, headlessOverride?: boolean, startUrlOverride?: string): Promise<BrowserAssistanceSession> {
  initializeBrowserSessionRecovery();
  const target = getBrowserTarget(applicationId);
  if (!target) throw new BrowserAssistanceError('Open a direct employer application page. Job-board listings are not automated.', 422);
  const launchUrl = startUrlOverride ?? target.url;
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'browser session requested', { provider: target.provider, host: target.host, headless: headlessOverride ?? getSearchPreferences().browserHeadless ?? false });
  if (!isPermittedBrowserRequestUrl(launchUrl, target.provider, target.host)) throw new BrowserAssistanceError('The requested employer page is outside the permitted host.', 403);
  let profileAccountId = accountId;
  if (profileAccountId) {
    const account = getConnectedAccount(profileAccountId);
    if (!account || account.platformId !== target.provider) throw new BrowserAssistanceError('Choose a saved account for the same destination platform.', 400);
    if (!isVaultUnlocked()) profileAccountId = null;
  }
  try { requireApplicationCapability(applicationId, 'open'); }
  catch (error) { throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Employer browser access is not permitted.', 403); }

  if (activeSession) {
    if (!(await activeSession.driverSession.isConnected().catch(() => false))) {
      await markBrowserSessionInterrupted(activeSession);
    } else if (activeSession.details.applicationId === applicationId && activeSession.details.host === target.host) {
      await inspectActiveBrowserSession(activeSession);
      return activeSession.details;
    } else {
      throw new BrowserAssistanceError('Another assisted browser session is already open. Stop it before opening another application.', 409);
    }
  }
  if (startingSession) throw new BrowserAssistanceError('A browser session is already starting. Try again after it opens.', 409);

  const launch = (async (): Promise<BrowserAssistanceSession> => {
    const details: BrowserAssistanceSession = {
      id: randomUUID(),
      applicationId: target.applicationId,
      accountId: profileAccountId,
      provider: target.provider,
      employerName: target.employerName,
      title: target.title,
      host: target.host,
      startedAt: new Date().toISOString(),
      status: 'running',
      attention: null,
      recovered: false,
      headless: headlessOverride ?? getSearchPreferences().browserHeadless ?? false
    };

    let driverSession: BrowserDriverSession | null = null;
    const onDriverAttention = (attention: BrowserDriverAttention): void => {
      const alreadyPausedForDialog = details.attention?.kind === attention.kind && details.status === 'paused';
      details.attention = attention;
      details.status = 'paused';
      if (driverSession) void driverSession.pause().catch(() => undefined);
      if (persistBrowserSession(details) && !alreadyPausedForDialog) {
        pauseApplicationSessionsForVerification(details.applicationId, attention.message);
      }
    };
    try {
      details.recovered = claimBrowserSessionLease(details);
      driverSession = await getBrowserDriver().start(details.id, launchUrl, target.provider, profileAccountId ?? undefined, details.headless, target.host, onDriverAttention);
      if (details.attention) await driverSession.pause();
      const current: ActiveBrowserSession = {
        details, driverSession, page: driverSession.page, monitor: null, leaseHeartbeat: null,
        evidenceLedger: [], verifiedAttachments: [], submissionPayloadKey: randomBytes(32).toString('hex'), submissionPayloadSnapshot: null, questionCache: null
      };
      activeSession = current;
      if (!persistBrowserSession(details)) throw new BrowserAssistanceError('The employer browser session lease was lost during startup. Reopen it from this Maxer process.', 409);
      current.leaseHeartbeat = setInterval(() => {
        if (activeSession === current && !refreshBrowserSessionLease(current)) {
          void handleLostBrowserSessionLease(current);
        }
      }, BROWSER_SESSION_HEARTBEAT_MS);
      current.leaseHeartbeat.unref?.();
      current.monitor = setInterval(() => { void monitorBrowserSession(current); }, 3000);
      current.monitor.unref?.();
      await inspectActiveBrowserSession(current);
      return details;
    } catch (error) {
      const failedSession = activeSession?.details.id === details.id ? activeSession : null;
      if (failedSession?.monitor) clearInterval(failedSession.monitor);
      if (failedSession?.leaseHeartbeat) clearInterval(failedSession.leaseHeartbeat);
      if (failedSession) activeSession = null;
      await driverSession?.close().catch(() => undefined);
      details.status = 'interrupted';
      details.attention = {
        kind: 'session_interrupted',
        message: 'Browser startup did not complete. The browser process was closed; restore this session to continue.',
        detectedAt: new Date().toISOString()
      };
      try { persistBrowserSession(details); } catch { /* Keep the original startup error. */ }
      throw new BrowserAssistanceError(
        error instanceof Error ? error.message : 'A browser could not be started. Verify the selected driver and graphical desktop.',
        503
      );
    }
  })();

  startingSession = launch;
  try { return await launch; }
  finally { if (startingSession === launch) startingSession = null; }
}

export async function inspectApplicationBrowserAssistanceSession(applicationId: string): Promise<BrowserAssistanceSession | null> {
  initializeBrowserSessionRecovery();
  const current = activeSession;
  if (current?.details.applicationId === applicationId) await inspectActiveBrowserSession(current);
  return current?.details.applicationId === applicationId ? current.details : persistedBrowserSession(applicationId);
}

export async function pauseApplicationBrowserAssistance(applicationId: string): Promise<BrowserAssistanceSession> {
  const current = activeSession;
  if (!current || current.details.applicationId !== applicationId) throw new BrowserAssistanceError('Open the assisted browser before pausing it.', 409);
  if (!(await current.driverSession.isConnected().catch(() => false))) {
    await markBrowserSessionInterrupted(current);
    throw new BrowserAssistanceError('The browser process stopped unexpectedly. Reopen it to restore the last encrypted profile checkpoint.', 503);
  }
  await requireRunningBrowserSession(current);
  await current.driverSession.pause();
  current.details.status = 'paused';
  if (!persistBrowserSession(current.details)) {
    await handleLostBrowserSessionLease(current);
    throw new BrowserAssistanceError('The browser session lease was lost. Reopen the employer page before continuing.', 503);
  }
  return current.details;
}

export async function resumeApplicationBrowserAssistance(applicationId: string): Promise<BrowserAssistanceSession> {
  const current = activeSession;
  if (!current || current.details.applicationId !== applicationId) throw new BrowserAssistanceError('Reopen the assisted browser before resuming it.', 409);
  if (!(await current.driverSession.isConnected().catch(() => false))) {
    await markBrowserSessionInterrupted(current);
    throw new BrowserAssistanceError('The browser process stopped unexpectedly. Reopen it to restore the last encrypted profile checkpoint.', 503);
  }
  if (!refreshBrowserSessionLease(current)) {
    await handleLostBrowserSessionLease(current);
    throw new BrowserAssistanceError('The browser session lease expired. Reopen the employer page before continuing.', 503);
  }
  const resolvingJavaScriptDialog = current.details.attention?.kind === 'javascript_dialog';
  if (resolvingJavaScriptDialog) await current.driverSession.resume();
  const attention = detectBrowserVerification(await current.page.inspect());
  if (attention) {
    current.details.attention = attention;
    current.details.status = 'paused';
    await current.driverSession.pause().catch(() => undefined);
    if (persistBrowserSession(current.details)) {
      pauseApplicationSessionsForVerification(applicationId, attention.message);
    }
    throw new BrowserAssistanceError(attention.message, 423);
  }
  if (!resolvingJavaScriptDialog) await current.driverSession.resume();
  current.details.attention = null;
  current.details.status = 'running';
  if (!persistBrowserSession(current.details)) {
    await handleLostBrowserSessionLease(current);
    throw new BrowserAssistanceError('The browser session lease was lost. Reopen the employer page before continuing.', 503);
  }
  resumeApplicationSessionsAfterVerification(applicationId);
  return current.details;
}



export async function getBrowserFinalApplicationReview(applicationId: string): Promise<BrowserFinalApplicationReview> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before reviewing it.', 409);
  }
  await requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Final review was stopped.', 409);
  }

  const fieldSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const rawControls = await session.page.locator(fieldSelector).evaluateAll((elements) =>
    elements.map((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const ariaLabelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const role = control.getAttribute('role') ?? '';
      const selectedValue = role === 'combobox' ? Array.from(control.closest('[class*="select__container"]')?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"]') ?? [])
          .map((item) => (item.textContent ?? '').trim()).filter(Boolean).join(', ') : '';
      const hiddenRequiredInput = role === 'combobox'
        ? control.closest('[class*="select__container"]')?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null
        : null;
      const container = control.closest('[data-automation-id="formField"], .field, .form-field, [data-testid="field"], [data-test="field"], [data-field]');
      const containerControls = container
        ? Array.from(container.querySelectorAll('input:not([type="hidden"]), textarea, select')).filter((item) =>
            item.getClientRects().length > 0 &&
            getComputedStyle(item).visibility !== 'hidden' &&
            getComputedStyle(item).display !== 'none' &&
            item.getAttribute('aria-hidden') !== 'true' && !item.closest('[aria-hidden="true"]'))
        : [];
      const isChoice = type === 'radio' || type === 'checkbox';
      const controlName = control.getAttribute('name') ?? '';
      const choiceGroup = isChoice && containerControls.length > 1 &&
        containerControls.every((item) => {
          const candidate = item as HTMLInputElement;
          return candidate.type === type && candidate.name === controlName;
        });
      const containerLabel = container && (containerControls.length === 1 || choiceGroup)
        ? container.querySelector('label, legend, [data-automation-id="label"], [data-testid="label"]')?.textContent ?? ''
        : '';
      const fieldMetadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      return {
        tagName,
        type,
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        inputMode: control.getAttribute('inputmode') ?? '',
        role,
        groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel,
        groupName: control.getAttribute('name') || group?.id || control.id,
        optionLabel: labels.join(' '),
        selectedValue,
        value: control.value,
        multiple: control instanceof HTMLSelectElement ? control.multiple : role === 'combobox' && control.getAttribute('aria-multiselectable') === 'true',
        label: fieldMetadata?.label || [type === 'radio' || type === 'checkbox' ? groupLabel : '', labels.join(' '), ariaLabelledBy, containerLabel].filter(Boolean).join(' '),
        ariaLabel: control.getAttribute('aria-label') ?? ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        required: fieldMetadata?.required || control.required || control.getAttribute('aria-required') === 'true',
        answered: control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(type) ? control.checked
          : role === 'combobox' ? Boolean(selectedValue) : control.value.trim().length > 0,
        valid: control.checkValidity() && (!hiddenRequiredInput || hiddenRequiredInput.checkValidity()) &&
          control.getAttribute('aria-invalid') !== 'true',
        visible: control.getClientRects().length > 0 &&
          getComputedStyle(control).visibility !== 'hidden' &&
          getComputedStyle(control).display !== 'none' &&
          control.getAttribute('aria-hidden') !== 'true' && !control.closest('[aria-hidden="true"]'),
        disabled: control.disabled,
        readOnly: (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.readOnly
      };
    })
  );

  const controls = rawControls.map((control) => ({
    ...control,
    label: cleanBrowserLabel(control.label),
    groupLabel: cleanBrowserLabel(control.groupLabel),
    optionLabel: cleanBrowserLabel(control.optionLabel),
    ariaLabel: cleanBrowserLabel(control.ariaLabel)
  }));
  const greenhouseSchema = await loadGreenhouseApplicationSchema(session.page, session.details.provider);
  for (const control of controls) {
    const matches = greenhouseSchema?.fields.filter((field) =>
      field.name === control.name || field.name === control.id
    ) ?? [];
    if (matches.length === 1) control.required ||= matches[0]!.required;
  }
  const missingRequiredSchemaFields = findMissingRequiredGreenhouseSchemaFields(greenhouseSchema, controls);
  const populatedStandardFields = new Set<number>();
  const standardFieldValues = new Map<number, string>();
  for (const [index, control] of controls.entries()) {
    if (!control.visible || control.disabled || control.readOnly) continue;
    if (!classifyConfirmedProfileField(control)) continue;
    try {
      const value = control.role === 'combobox'
        ? (control.selectedValue ?? '')
        : await session.page.locator(fieldSelector).nth(index).inputValue({ timeout: 1500 });
      if (value.trim()) {
        populatedStandardFields.add(index);
        standardFieldValues.set(index, value.trim().slice(0, 500));
      }
    } catch {
      continue;
    }
  }

  const attachmentInputs = (await inspectEmployerFileInputs(session.page)).slice(0, 20);
  const attachments = attachmentInputs.map((input) => {
    const verified = session.verifiedAttachments.find((item) =>
      item.controlIdentity === employerFileInputIdentity(input)
    );
    const verifiedStillVisible = Boolean(verified && (
      input.hasRemoveAction ||
      verified.files.some((file) => input.contextText.toLowerCase().includes(file.name.toLowerCase()))
    ));
    return {
      label: input.label || input.accessibleLabel || 'File attachment',
      required: input.required,
      files: resolveEmployerAttachmentReviewFiles(
        input.files,
        verified?.files ?? [],
        verifiedStillVisible
      )
    };
  });

  const submitControls = await session.page.locator('form button[type="submit"], form input[type="submit"]').evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLButtonElement | HTMLInputElement;
      const label = (control instanceof HTMLInputElement ? control.value : control.innerText) ||
        control.getAttribute('aria-label') || '';
      const normalized = label.replaceAll('\n', ' ').replaceAll('\r', ' ').trim().split(' ').filter(Boolean).join(' ').slice(0, 120);
      if (!/^submit (?:my |your )?application$/i.test(normalized)) return [];
      return [{
        index,
        label: normalized,
        visible: control.getClientRects().length > 0 && getComputedStyle(control).visibility !== 'hidden',
        enabled: !control.disabled
      }];
    })
  );
  const visibleSubmitControls = submitControls.filter((control) => control.visible);
  const submitControlIndex = visibleSubmitControls.length === 1 && visibleSubmitControls[0]!.enabled
    ? visibleSubmitControls[0]!.index
    : null;
  const gateStatus = session.page.getSubmissionPayloadGateStatus();
  const capturedApiSnapshot = session.page.getCapturedSubmissionPayloadSnapshot();
  session.submissionPayloadSnapshot = capturedApiSnapshot;
  let submissionPayloadGate: BrowserFinalApplicationReview['submissionPayloadGate'] = {
    supported: gateStatus.supported,
    available: false,
    method: null,
    encoding: null,
    fieldCount: 0,
    fingerprint: null,
    reason: gateStatus.reason,
    captureAvailable: false,
    transport: null,
    actionPath: null
  };
  if (capturedApiSnapshot) {
    const apiAction = new URL(capturedApiSnapshot.action);
    submissionPayloadGate = {
      supported: true,
      available: true,
      method: capturedApiSnapshot.method,
      encoding: capturedApiSnapshot.enctype,
      fieldCount: capturedApiSnapshot.entries.length,
      fingerprint: capturedApiSnapshot.fingerprint,
      reason: null,
      captureAvailable: false,
      transport: 'api',
      actionPath: apiAction.origin + apiAction.pathname
    };
  } else if (gateStatus.supported && gateStatus.available && submitControlIndex !== null) {
    try {
      const capturedPayload = await session.page.captureSubmissionPayload(
        'form button[type="submit"], form input[type="submit"]',
        submitControlIndex
      );
      const snapshot = capturedPayload
        ? createSubmissionPayloadSnapshot(capturedPayload, session.submissionPayloadKey)
        : null;
      if (snapshot) {
        const action = new URL(snapshot.action);
        const currentPage = new URL(await session.page.url());
        const safeAction = action.protocol === 'https:' &&
          action.origin === currentPage.origin &&
          action.hostname.toLowerCase() === session.details.host.toLowerCase() &&
          !action.username && !action.password && !action.port &&
          snapshot.method === 'POST' &&
          ['multipart/form-data', 'application/x-www-form-urlencoded'].includes(snapshot.enctype);
        if (safeAction && snapshot.entries.length > 0) {
          session.submissionPayloadSnapshot = snapshot;
          submissionPayloadGate = {
            supported: true,
            available: true,
            method: snapshot.method,
            encoding: snapshot.enctype,
            fieldCount: snapshot.entries.length,
            fingerprint: snapshot.fingerprint,
            reason: null,
            captureAvailable: false,
            transport: 'native_form',
            actionPath: action.origin + action.pathname
          };
        } else {
          submissionPayloadGate.reason = 'The native form action is not a supported same-origin HTTPS POST. An optional blocked API capture may still verify a same-origin React/API request.';
          submissionPayloadGate.captureAvailable = gateStatus.supported && gateStatus.available && submitControlIndex !== null;
        }
      } else {
        submissionPayloadGate.reason = 'The employer form uses a React/API or unsupported native transport. Maxer can capture one same-origin API request, block it before transmission, and then request fresh approval.';
        submissionPayloadGate.captureAvailable = gateStatus.supported && gateStatus.available && submitControlIndex !== null;
      }
    } catch {
      submissionPayloadGate.reason = 'Maxer could not safely inspect the employer form payload. A blocked API capture may be available; otherwise submit manually.';
      submissionPayloadGate.captureAvailable = gateStatus.supported && gateStatus.available && submitControlIndex !== null;
    }
  } else if (gateStatus.supported && gateStatus.available && submitControlIndex === null) {
    submissionPayloadGate.reason = 'A single enabled employer submit control is required before payload verification.';
  }
  const valueFingerprints = buildBrowserReviewValueFingerprints(controls, session.submissionPayloadKey);
  const allReviewFields = [
    ...buildBrowserReviewFields(
      controls,
      populatedStandardFields,
      standardFieldValues,
      Number.MAX_SAFE_INTEGER,
      valueFingerprints
    ),
    ...missingRequiredSchemaFields.map((field) => ({
      label: cleanBrowserLabel(field.label || humanizeQuestionName(field.name) || 'Unresolved required employer field'),
      type: field.type || 'unknown',
      required: true,
      status: 'empty' as const
    }))
  ];
  const url = new URL(await session.page.url());
  return {
    formModel: session.formModelSnapshot ?? null,
    fillPlan: session.fillPlanSnapshot ?? null,
    employerName: session.details.employerName,
    role: session.details.title,
    pageUrl: `${url.origin}${url.pathname}`,
    reviewedAt: new Date().toISOString(),
    fields: allReviewFields.slice(0, 60),
    evidence: [...session.evidenceLedger],
    additionalFieldCount: Math.max(0, allReviewFields.length - 60),
    attachments,
    submitControlCount: visibleSubmitControls.length,
    submitControlIndex,
    submitControlLabel: visibleSubmitControls.length === 1 ? visibleSubmitControls[0]!.label : null,
    submissionPayloadGate
  };
}


const browserQuestionWorkflowRuntime: BrowserQuestionWorkflowRuntime = {
  getSession: (applicationId) => activeSession?.details.applicationId === applicationId ? activeSession : null,
  requireApplicationCapability: (applicationId, capability) => requireApplicationCapability(applicationId, capability),
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession),
  requireRecentVaultAuthentication: () => requireRecentVaultAuthentication(),
  isPermittedBrowserRequestUrl,
  isBrowserDebugEnabled: () => getSearchPreferences().browserDebugEnabled ?? false
};

export async function fillReviewedApplicationAnswers(applicationId: string, questionKeys: string[]) {
  return fillReviewedApplicationAnswersForSession(applicationId, questionKeys, browserQuestionWorkflowRuntime);
}

export async function getApplicationBrowserQuestions(applicationId: string) {
  return getApplicationBrowserQuestionsForSession(applicationId, browserQuestionWorkflowRuntime);
}

const browserProgressRuntime: BrowserProgressRuntime = {
  getSession: (applicationId) => activeSession?.details.applicationId === applicationId ? activeSession : null,
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession),
  persistBrowserSession: (details) => persistBrowserSession(details as BrowserAssistanceSession),
  setApplicationBrowserAssistanceUrl: (applicationId, value) => setApplicationBrowserAssistanceUrl(applicationId, value),
  getMappingConfig: (applicationId) => getApplicationAdapterMappingConfig(applicationId)
};

export async function advanceToApplicationForm(applicationId: string): Promise<boolean> {
  return advanceToApplicationFormForSession(applicationId, browserProgressRuntime);
}

export async function getApplicationFormCheckpointHash(applicationId: string): Promise<string> {
  return getApplicationFormCheckpointHashForSession(applicationId, browserProgressRuntime);
}

export async function advanceApplicationFormStep(applicationId: string) {
  return advanceApplicationFormStepForSession(applicationId, browserProgressRuntime);
}

const browserAutofillRuntime: BrowserAutofillRuntime = {
  getSession: (applicationId) => activeSession?.details.applicationId === applicationId ? activeSession : null,
  requireApplicationCapability: (applicationId, capability) => requireApplicationCapability(applicationId, capability),
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession),
  getMappingConfig: (applicationId) => getApplicationAdapterMappingConfig(applicationId),
  isBrowserDebugEnabled: () => getSearchPreferences().browserDebugEnabled ?? false
};

const browserSubmissionRuntime: BrowserSubmissionRuntime = {
  getSession: (applicationId) => activeSession?.details.applicationId === applicationId ? activeSession : null,
  requireApplicationCapability: (applicationId, capability) => requireApplicationCapability(applicationId, capability),
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as ActiveBrowserSession),
  getBrowserFinalApplicationReview: (applicationId) => getBrowserFinalApplicationReview(applicationId),
  isBrowserDebugEnabled: () => getSearchPreferences().browserDebugEnabled ?? false,
  recordBrowserDebug
};

export async function captureBrowserApiSubmissionPayload(applicationId: string) {
  return captureBrowserApiSubmissionPayloadForSession(applicationId, browserSubmissionRuntime);
}

export async function submitReviewedBrowserApplication(
  applicationId: string,
  expectedHost: string,
  expectedPageUrl: string,
  expectedControlIndex: number,
  expectedReview: Pick<BrowserFinalApplicationReview, 'fields' | 'evidence' | 'attachments' | 'additionalFieldCount' | 'submitControlCount' | 'submitControlIndex' | 'submitControlLabel' | 'submissionPayloadGate'>
) {
  return submitReviewedBrowserApplicationForSession(
    applicationId, expectedHost, expectedPageUrl, expectedControlIndex, expectedReview, browserSubmissionRuntime
  );
}



export async function attachSelectedApplicationDocuments(applicationId: string) {
  return attachSelectedApplicationDocumentsForSession(applicationId, {
    getSession: (id) => activeSession?.details.applicationId === id ? activeSession : null,
    requireApplicationCapability: (id, capability) => requireApplicationCapability(id, capability),
    requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession)
  });
}

export async function autofillConfirmedProfile(applicationId: string): Promise<BrowserAutofillResult> {
  return autofillConfirmedProfileForSession(applicationId, browserAutofillRuntime);
}

export async function handoffExternalCredentialToActiveBrowser(
  expectedHost: string,
  credential: { username: string | null; password: string }
): Promise<{ usernameFilled: boolean; passwordFilled: boolean; host: string }> {
  const session = activeSession;
  if (!session || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the visible assisted browser for this application before handing off credentials.', 409);
  }
  const applicationId = session.details.applicationId;
  const target = getBrowserTarget(applicationId);
  let currentUrl: URL;
  try { currentUrl = new URL(await session.page.url()); } catch { throw new BrowserAssistanceError('The active browser page is not a valid destination.', 409); }
  if (!target || target.host !== expectedHost || session.details.host !== expectedHost ||
      currentUrl.protocol !== 'https:' || currentUrl.hostname.toLowerCase() !== expectedHost ||
      !isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('Credential handoff was blocked because the active page does not exactly match the linked password-manager URL.', 403);
  }
  if (!credential.password || credential.password.length > 2048) {
    throw new BrowserAssistanceError('The selected password-manager item has no valid password.', 422);
  }

  const passwordFields = session.page.locator('input[type="password"]:visible');
  if (await passwordFields.count() !== 1) {
    throw new BrowserAssistanceError('Credential handoff requires exactly one visible password field. Nothing was filled.', 422);
  }
  const passwordField = passwordFields.first();
  if (!(await passwordField.isEnabled()) || await passwordField.isDisabled() || (await passwordField.inputValue()).trim()) {
    throw new BrowserAssistanceError('The password field is disabled or already contains a value. Nothing was overwritten.', 409);
  }
  const passwordSignal = await passwordField.evaluate((element) => {
    const input = element as HTMLInputElement;
    return [
      input.autocomplete,
      input.name,
      input.id,
      input.getAttribute('aria-label') ?? '',
      Array.from(input.labels ?? []).map((label) => label.textContent ?? '').join(' ')
    ].join(' ').toLowerCase();
  });
  if (!passwordSignal.includes('current-password') && !/(current password|login password|sign in password|sign-in password)/.test(passwordSignal)) {
    throw new BrowserAssistanceError('The password field is not identified as an existing sign-in field. Nothing was filled.', 422);
  }

  let usernameFieldIndex: number | null = null;
  if (credential.username) {
    const usernameCandidates = await session.page.locator('input:visible').evaluateAll((elements) =>
      elements.flatMap((element, index) => {
        const input = element as HTMLInputElement;
        const signal = [
          input.getAttribute('autocomplete') ?? '',
          input.getAttribute('name') ?? '',
          input.id,
          input.getAttribute('aria-label') ?? '',
          input.getAttribute('placeholder') ?? '',
          Array.from(input.labels ?? []).map((label) => label.textContent ?? '').join(' ')
        ].join(' ').toLowerCase();
        if (input.disabled || input.readOnly || input.type === 'password' || !['text', 'email'].includes(input.type)) return [];
        if (input.getClientRects().length === 0 || !(/username|user name|login/.test(signal) || input.autocomplete.toLowerCase() === 'username')) return [];
        return [{ index, value: input.value }];
      })
    );
    if (usernameCandidates.length > 1) {
      throw new BrowserAssistanceError('More than one possible username field was found. Nothing was filled.', 422);
    }
    if (usernameCandidates.length === 1 && !usernameCandidates[0]!.value.trim()) usernameFieldIndex = usernameCandidates[0]!.index;
  }

  if (usernameFieldIndex !== null) {
    await session.page.locator('input:visible').nth(usernameFieldIndex).fill(credential.username!, { timeout: 2500 });
  }
  await passwordField.fill(credential.password, { timeout: 2500 });
  return { usernameFilled: usernameFieldIndex !== null, passwordFilled: true, host: expectedHost };
}



export async function stopBrowserProfileSession(accountId: string): Promise<boolean> {
  const current = activeSession;
  if (!current || current.details.accountId !== accountId) return false;
  return stopApplicationBrowserAssistance(current.details.applicationId);
}

export async function stopApplicationBrowserAssistance(applicationId: string): Promise<boolean> {
  if (!activeSession || activeSession.details.applicationId !== applicationId) return false;
  const current = activeSession;
  activeSession = null;
  if (current.monitor) clearInterval(current.monitor);
  if (current.leaseHeartbeat) clearInterval(current.leaseHeartbeat);
  current.monitor = null;
  current.leaseHeartbeat = null;
  await current.driverSession.close();
  current.details.status = 'stopped';
  current.details.attention = null;
  persistBrowserSession(current.details);
  return true;
}

export function getApplicationBrowserAssistanceSession(applicationId: string): BrowserAssistanceSession | null {
  initializeBrowserSessionRecovery();
  return activeSession?.details.applicationId === applicationId ? activeSession.details : persistedBrowserSession(applicationId);
}
