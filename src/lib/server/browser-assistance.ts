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
  shouldUseConfirmedProfileComboboxFreeTextFallback,
  readBrowserControlValidity,
  selectBrowserComboboxOption,
  ensureInternationalPhoneCountry,
  parseInternationalPhoneValue,
  validateInternationalPhoneValue,
  phoneWidgetNationalValue,
  confirmedProfileReadbackMatches
} from './browser-assistance-widgets.js';
import type { BrowserControlValidity } from './browser-assistance-widgets.js';
export { shouldRetryBrowserComboboxPointerOpen, shouldRetryBrowserComboboxKeyboardOpen, shouldUseConfirmedProfileComboboxFreeTextFallback, shouldSelectConfirmedPhoneCountry, resolveConfirmedPhoneCountryPreference, waitForBrowserControlValidity, parseInternationalPhoneValue, validateInternationalPhoneValue } from './browser-assistance-widgets.js';
import { BrowserAssistanceError, BrowserSubmissionPayloadRejectedError } from './browser-assistance-errors.js';
import type { BrowserAssistanceErrorCode } from './browser-assistance-errors.js';
import { captureBrowserApiSubmissionPayloadForSession, submitReviewedBrowserApplicationForSession } from './browser-assistance-submission.js';
import type { BrowserSubmissionRuntime, BrowserAutofillRuntime } from './browser-assistance-runtime.js';
import { handoffExternalCredentialToActiveBrowserForSession } from './browser-assistance-credentials.js';
import type { BrowserCredentialRuntime } from './browser-assistance-credentials.js';
import { getBrowserFinalApplicationReviewForSession } from './browser-assistance-review-workflow.js';
import type { BrowserReviewWorkflowRuntime } from './browser-assistance-review-workflow.js';
export { buildBrowserReviewValueFingerprints } from './browser-assistance-review.js';

import { fillReviewedApplicationAnswersForSession, getApplicationBrowserQuestionsForSession } from './browser-assistance-question-workflow.js';
import type { BrowserQuestionCache, BrowserQuestionWorkflowRuntime } from './browser-assistance-question-workflow.js';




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
import type { VerifiedEmployerAttachment, PendingEmployerAttachment, BrowserAttachmentRuntime } from './browser-assistance-attachments.js';
import {
  isEmployerFileInputAvailable,
  shouldClearUnconfirmedEmployerFileSelection,
  resolveEmployerAttachmentReviewFiles,
  hasSuccessfulGreenhouseUploadStorageResponse,
  isConfirmedGreenhouseUploadAttachment
} from './browser-assistance-attachments.js';
export {
  isEmployerFileInputAvailable,
  canReplaceEmployerFileInputSelection,
  isEmployerPendingFileSelectionMatch,
  shouldClearUnconfirmedEmployerFileSelection,
  resolveEmployerAttachmentReviewFiles,
  hasSuccessfulGreenhouseUploadStorageResponse,
  isConfirmedGreenhouseUploadAttachment
} from './browser-assistance-attachments.js';

import { autofillConfirmedProfileForSession, triggerEmployerResumeAutofillForSession } from './browser-assistance-autofill.js';
import type { BrowserAutofillResult, EmployerResumeAutofillResult } from './browser-assistance-autofill.js';
export { triggerEmployerResumeAutofillForSession, isEmployerResumeAutofillControlLabel, countVerifiedEmployerResumeAttachments, isConfirmedProfileRepairAllowed } from './browser-assistance-autofill.js';
export type { BrowserAutofillResult, EmployerResumeAutofillResult } from './browser-assistance-autofill.js';

import {
  cleanBrowserLabel, fieldSignal, isCurrentEmploymentCheckbox, classifyConfirmedProfileField,
  isConfirmedPhoneCountryControl, isConfirmedCurrentResidenceCountry, profileLocationParts,
  formatProfileDateForControl, profileCollectionValues, confirmedProfileOptionMatches,
  confirmedProfileFieldValueForControl, resolveConfirmedProfileControlIndex
} from './browser-assistance-profile.js';
import type { ConfirmedProfileField, BrowserFormField, ConfirmedProfileControlIdentity } from './browser-assistance-profile.js';
import {
  cleanQuestionText, humanizeQuestionName, buildBrowserApplicationQuestions, normalizeApplicationAnswerOption,
  applicationCityOptionMatches, normalizeApplicationCountryOption, applicationCountryOptionMatches, confirmedProfileValueForMaxLength,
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

export { cleanBrowserLabel, fieldSignal, isCurrentEmploymentCheckbox, isExplicitManualEmploymentQuestion, classifyConfirmedProfileField, isConfirmedPhoneCountryControl, isConfirmedCurrentResidenceCountry, isConfirmedLocationAutocompleteControl, parseConfirmedProfileName, parseProfileMonthYear, formatProfileDateForControl, confirmedProfileOptionMatches, confirmedProfileFieldValueForControl, confirmedProfileFieldValue, matchesConfirmedProfileControl, resolveConfirmedProfileControlIndex } from './browser-assistance-profile.js';
export type { ConfirmedProfileField, BrowserFormField, ConfirmedProfileControlIdentity } from './browser-assistance-profile.js';
export { buildBrowserApplicationQuestions, filterBrowserApplicationQuestionsForPermissions, filterRequiredUnansweredBrowserQuestions, shouldReplaceInvalidEmployerAnswer, applicationCityOptionMatches, applicationCountryOptionMatches, applicationPhoneCountryOptionMatches, applicationCountrySearchVariants, confirmedProfileValueForMaxLength, browserTextValueFitsMaxLength, reviewedApplicationValueReadbackMatches, splitApplicationMultiSelectAnswer, applicationAnswerMatchesOption, resolveBrowserQuestionControlIndices } from './browser-assistance-questions.js';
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
import { BrowserSessionManager } from './browser-session-manager.js';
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
import { isVaultUnlocked, registerVaultLockHandler } from './vault.js';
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
  monitorCleanup: Array<() => void>;
  monitorTimer: NodeJS.Timeout | null;
  leaseHeartbeat: NodeJS.Timeout | null;
  evidenceLedger: BrowserFieldEvidenceRecord[];
  verifiedAttachments: VerifiedEmployerAttachment[];
  pendingAttachments: PendingEmployerAttachment[];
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
const sessionManager = new BrowserSessionManager<ActiveBrowserSession, BrowserAssistanceSession>();

function initializeBrowserSessionRecovery(): void {
  if (sessionManager.recoveryInitialized) return;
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
  sessionManager.recoveryInitialized = true;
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

function stopBrowserSessionMonitor(session: ActiveBrowserSession): void {
  if (session.monitorTimer) clearTimeout(session.monitorTimer);
  session.monitorTimer = null;
  for (const cleanup of session.monitorCleanup) cleanup();
  session.monitorCleanup = [];
}

function scheduleBrowserSessionInspection(session: ActiveBrowserSession): void {
  if (sessionManager.activeSession !== session) return;
  if (session.monitorTimer) clearTimeout(session.monitorTimer);
  session.monitorTimer = setTimeout(() => {
    session.monitorTimer = null;
    void inspectActiveBrowserSession(session);
  }, 200);
  session.monitorTimer.unref?.();
}

function startBrowserSessionMonitor(session: ActiveBrowserSession): void {
  const onChange = () => scheduleBrowserSessionInspection(session);
  session.monitorCleanup = [
    session.page.onNavigation?.(onChange),
    session.page.onRelevantResponse?.(onChange)
  ].filter((cleanup): cleanup is () => void => typeof cleanup === 'function');
}

async function handleLostBrowserSessionLease(session: ActiveBrowserSession): Promise<void> {
  if (sessionManager.activeSession !== session) return;
  sessionManager.activeSession = null;
  stopBrowserSessionMonitor(session);
  if (session.leaseHeartbeat) clearInterval(session.leaseHeartbeat);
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
  stopBrowserSessionMonitor(session);
  if (session.leaseHeartbeat) clearInterval(session.leaseHeartbeat);
  session.leaseHeartbeat = null;
  if (sessionManager.activeSession === session) sessionManager.activeSession = null;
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
  if (sessionManager.activeSession !== session) return;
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
  if (session.monitorCleanup.length === 0) await inspectActiveBrowserSession(session);
  if (session.details.status === 'interrupted') {
    throw new BrowserAssistanceError(session.details.attention?.message ?? 'The browser session was interrupted. Reopen it to restore the last encrypted profile checkpoint.', 503);
  }
  if (session.details.attention) throw new BrowserAssistanceError(session.details.attention.message, 423);
  if (session.details.status === 'paused' || await session.driverSession.isPaused()) {
    throw new BrowserAssistanceError('Browser assistance is paused. Resume it from Applications after reviewing the visible employer page.', 423);
  }
}

registerVaultLockHandler(async () => {
  const current = sessionManager.activeSession;
  if (!current?.details.accountId) return;
  try { await stopApplicationBrowserAssistance(current.details.applicationId); }
  catch { /* Driver cleanup still runs; vault lock remains mandatory. */ }
});


interface BrowserTargetSourceRecord {
  kind: 'source' | 'feed' | 'federated';
  applyUrl: string | null;
  sourceUrl: string | null;
}

interface BrowserTargetRow {
  applicationId: string;
  browserApplicationUrl: string | null;
  title: string;
  employerName: string;
  manualUrl: string | null;
  sourceRecordsJson: string;
}

interface BrowserTargetStatement {
  get(applicationId: string): BrowserTargetRow | undefined;
}

const browserTargetStatements = new WeakMap<object, BrowserTargetStatement>();

function getBrowserTargetStatement(client: ReturnType<typeof getDatabase>['sqlite']): BrowserTargetStatement {
  const cached = browserTargetStatements.get(client);
  if (cached) return cached;
  const statement = client.prepare(`
    SELECT
      a.id AS applicationId,
      a.browser_application_url AS browserApplicationUrl,
      j.title,
      j.employer_name AS employerName,
      j.manual_url AS manualUrl,
      (
        SELECT json_group_array(json_object(
          'kind', record_kind,
          'applyUrl', apply_url,
          'sourceUrl', source_url
        ))
        FROM (
          SELECT 1 AS source_order, retrieved_at AS sort_at, id AS sort_id,
            'source' AS record_kind, apply_url, source_url
          FROM job_source_records WHERE job_posting_id = a.job_posting_id
          UNION ALL
          SELECT 2 AS source_order, retrieved_at AS sort_at, id AS sort_id,
            'feed' AS record_kind, apply_url, source_url
          FROM custom_feed_job_records WHERE job_posting_id = a.job_posting_id
          UNION ALL
          SELECT 3 AS source_order, last_synced_at AS sort_at, origin_node_id || ':' || remote_job_id AS sort_id,
            'federated' AS record_kind, apply_url, source_url
          FROM federated_job_records WHERE job_posting_id = a.job_posting_id
          ORDER BY source_order, sort_at DESC, sort_id
        )
      ) AS sourceRecordsJson
    FROM applications a
    JOIN job_postings j ON j.id = a.job_posting_id
    WHERE a.id = ?
  `) as unknown as BrowserTargetStatement;
  browserTargetStatements.set(client, statement);
  return statement;
}

function getBrowserTarget(applicationId: string): BrowserTarget | null {
  const client = getDatabase().sqlite;
  const row = getBrowserTargetStatement(client).get(applicationId);
  if (!row) return null;

  let records: BrowserTargetSourceRecord[] = [];
  try {
    const parsed: unknown = JSON.parse(row.sourceRecordsJson);
    if (Array.isArray(parsed)) {
      records = parsed.filter((item): item is BrowserTargetSourceRecord =>
        Boolean(item) && typeof item === 'object' &&
        ['source', 'feed', 'federated'].includes((item as BrowserTargetSourceRecord).kind) &&
        ((item as BrowserTargetSourceRecord).applyUrl === null || typeof (item as BrowserTargetSourceRecord).applyUrl === 'string') &&
        ((item as BrowserTargetSourceRecord).sourceUrl === null || typeof (item as BrowserTargetSourceRecord).sourceUrl === 'string')
      );
    }
  } catch { /* Missing or invalid source metadata does not invalidate the application row. */ }

  const sourceRecords = records.filter((record) => record.kind === 'source');
  const customFeedRecords = records.filter((record) => record.kind === 'feed');
  const federatedRecords = records.filter((record) => record.kind === 'federated');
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
  const session = sessionManager.activeSession?.details.applicationId === applicationId ? sessionManager.activeSession.details : persistedBrowserSession(applicationId, target);
  return { supported: target !== null, session, url: target?.url ?? null, provider: target?.provider ?? session?.provider ?? null };
}

export async function hasLiveApplicationBrowserAssistanceSession(applicationId: string): Promise<boolean> {
  const current = sessionManager.activeSession;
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
  const current = sessionManager.activeSession;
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
    const handoffSession = sessionManager.activeSession;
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

  if (sessionManager.activeSession) {
    if (!(await sessionManager.activeSession.driverSession.isConnected().catch(() => false))) {
      await markBrowserSessionInterrupted(sessionManager.activeSession);
    } else if (sessionManager.activeSession.details.applicationId === applicationId && sessionManager.activeSession.details.host === target.host) {
      await inspectActiveBrowserSession(sessionManager.activeSession);
      return sessionManager.activeSession.details;
    } else {
      throw new BrowserAssistanceError('Another assisted browser session is already open. Stop it before opening another application.', 409);
    }
  }
  if (sessionManager.startingSession) throw new BrowserAssistanceError('A browser session is already starting. Try again after it opens.', 409);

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
        details, driverSession, page: driverSession.page, monitorCleanup: [], monitorTimer: null, leaseHeartbeat: null,
        evidenceLedger: [], verifiedAttachments: [], pendingAttachments: [], submissionPayloadKey: randomBytes(32).toString('hex'), submissionPayloadSnapshot: null, questionCache: null
      };
      sessionManager.activeSession = current;
      if (!persistBrowserSession(details)) throw new BrowserAssistanceError('The employer browser session lease was lost during startup. Reopen it from this Maxer process.', 409);
      current.leaseHeartbeat = setInterval(() => {
        if (sessionManager.activeSession !== current) return;
        if (!refreshBrowserSessionLease(current)) {
          void handleLostBrowserSessionLease(current);
          return;
        }
        void current.driverSession.isConnected().then(async (connected) => {
          if (!connected || await current.page.isClosed().catch(() => true)) {
            await markBrowserSessionInterrupted(current);
          }
        }).catch(() => markBrowserSessionInterrupted(current));
      }, BROWSER_SESSION_HEARTBEAT_MS);
      current.leaseHeartbeat.unref?.();
      startBrowserSessionMonitor(current);
      await inspectActiveBrowserSession(current);
      return details;
    } catch (error) {
      const failedSession = sessionManager.activeSession?.details.id === details.id ? sessionManager.activeSession : null;
      if (failedSession) stopBrowserSessionMonitor(failedSession);
      if (failedSession?.leaseHeartbeat) clearInterval(failedSession.leaseHeartbeat);
      if (failedSession) sessionManager.activeSession = null;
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

  sessionManager.startingSession = launch;
  try { return await launch; }
  finally { if (sessionManager.startingSession === launch) sessionManager.startingSession = null; }
}

export async function inspectApplicationBrowserAssistanceSession(applicationId: string): Promise<BrowserAssistanceSession | null> {
  initializeBrowserSessionRecovery();
  const current = sessionManager.activeSession;
  if (current?.details.applicationId === applicationId && current.monitorCleanup.length === 0) await inspectActiveBrowserSession(current);
  return current?.details.applicationId === applicationId ? current.details : persistedBrowserSession(applicationId);
}

export async function pauseApplicationBrowserAssistance(applicationId: string): Promise<BrowserAssistanceSession> {
  const current = sessionManager.activeSession;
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
  const current = sessionManager.activeSession;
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



const browserReviewWorkflowRuntime: BrowserReviewWorkflowRuntime = {
  getSession: (applicationId) => sessionManager.activeSession?.details.applicationId === applicationId ? sessionManager.activeSession : null,
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession),
  isPermittedBrowserRequestUrl
};

export async function getBrowserFinalApplicationReview(applicationId: string): Promise<BrowserFinalApplicationReview> {
  return getBrowserFinalApplicationReviewForSession(applicationId, browserReviewWorkflowRuntime);
}

const browserQuestionWorkflowRuntime: BrowserQuestionWorkflowRuntime = {
  getSession: (applicationId) => sessionManager.activeSession?.details.applicationId === applicationId ? sessionManager.activeSession : null,
  requireApplicationCapability: (applicationId, capability) => requireApplicationCapability(applicationId, capability),
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession),
  isVaultUnlocked: () => isVaultUnlocked(),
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
  getSession: (applicationId) => sessionManager.activeSession?.details.applicationId === applicationId ? sessionManager.activeSession : null,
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
  getSession: (applicationId) => sessionManager.activeSession?.details.applicationId === applicationId ? sessionManager.activeSession : null,
  requireApplicationCapability: (applicationId, capability) => requireApplicationCapability(applicationId, capability),
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession),
  getMappingConfig: (applicationId) => getApplicationAdapterMappingConfig(applicationId),
  isBrowserDebugEnabled: () => getSearchPreferences().browserDebugEnabled ?? false
};

const browserSubmissionRuntime: BrowserSubmissionRuntime = {
  getSession: (applicationId) => sessionManager.activeSession?.details.applicationId === applicationId ? sessionManager.activeSession : null,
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
    getSession: (id) => sessionManager.activeSession?.details.applicationId === id ? sessionManager.activeSession : null,
    requireApplicationCapability: (id, capability) => requireApplicationCapability(id, capability),
    requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession)
  });
}

export async function autofillConfirmedProfile(
  applicationId: string,
  repairFields: readonly ConfirmedProfileField[] = []
): Promise<BrowserAutofillResult> {
  return autofillConfirmedProfileForSession(applicationId, browserAutofillRuntime, repairFields);
}

export async function triggerEmployerResumeAutofill(applicationId: string): Promise<EmployerResumeAutofillResult> {
  return triggerEmployerResumeAutofillForSession(applicationId, browserAutofillRuntime);
}




const browserCredentialRuntime: BrowserCredentialRuntime = {
  getSession: () => sessionManager.activeSession,
  getTarget: (applicationId) => getBrowserTarget(applicationId),
  requireRunningBrowserSession: (session) => requireRunningBrowserSession(session as unknown as ActiveBrowserSession),
  isPermittedBrowserRequestUrl
};

export async function handoffExternalCredentialToActiveBrowser(
  expectedHost: string,
  credential: { username: string | null; password: string }
) {
  return handoffExternalCredentialToActiveBrowserForSession(expectedHost, credential, browserCredentialRuntime);
}

export async function stopBrowserProfileSession(accountId: string): Promise<boolean> {
  const current = sessionManager.activeSession;
  if (!current || current.details.accountId !== accountId) return false;
  return stopApplicationBrowserAssistance(current.details.applicationId);
}

export async function stopApplicationBrowserAssistance(applicationId: string): Promise<boolean> {
  if (!sessionManager.activeSession || sessionManager.activeSession.details.applicationId !== applicationId) return false;
  const current = sessionManager.activeSession;
  sessionManager.activeSession = null;
  stopBrowserSessionMonitor(current);
  if (current.leaseHeartbeat) clearInterval(current.leaseHeartbeat);
  current.leaseHeartbeat = null;
  await current.driverSession.close();
  current.details.status = 'stopped';
  current.details.attention = null;
  persistBrowserSession(current.details);
  return true;
}

export function getApplicationBrowserAssistanceSession(applicationId: string): BrowserAssistanceSession | null {
  initializeBrowserSessionRecovery();
  return sessionManager.activeSession?.details.applicationId === applicationId ? sessionManager.activeSession.details : persistedBrowserSession(applicationId);
}
