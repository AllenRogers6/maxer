// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import {
  claimNextApplicationSessionItem,
  confirmApplicationSessionItemDuplicateOverride,
  createApplicationSession,
  getApplicationSessionItemCheckpoint,
  listApplicationAnswerDrafts,
  stableApplicationAnswerQuestionKey,
  getActiveApplicationSessionItemForApplication,
  getApplicationCapabilityStatus,
  pauseApplicationSessionItemForInput,
  resumeApplicationSessionsAfterVerification,
  setApplicationSessionState,
  updateApplicationSessionItem,
  updateApplicationSessionItemCheckpoint
} from './application-automation.js';
import { getApplicationPreparationReview, saveApplicationPreparation, updateApplicationReview } from './application-preparation.js';
import {
  autofillConfirmedProfile,
  classifyConfirmedProfileField,
  advanceApplicationFormStep,
  advanceToApplicationForm,
  attachSelectedApplicationDocuments,
  triggerEmployerResumeAutofill,
  fillReviewedApplicationAnswers,
  getApplicationBrowserAssistanceState,
  hasLiveApplicationBrowserAssistanceSession,
  getApplicationBrowserQuestions,
  getApplicationFormCheckpointHash,
  getBrowserFinalApplicationReview,
  reopenApplicationBrowserAssistanceVisible,
  resumeApplicationBrowserAssistance,
  BrowserAssistanceError,
  pauseApplicationBrowserAssistance,
  startApplicationBrowserAssistance,
  type BrowserFinalApplicationReview
} from './browser-assistance.js';
import { listConnectedAccounts } from './connected-accounts.js';
import { getDatabase } from './db/index.js';
import { getSearchPreferences } from './jobs.js';
import { getApplicationWorkflowPreferences } from './application-workflow-preferences.js';
import { recordBrowserDebug } from './browser-debug.js';
import { recordException } from './diagnostics.js';
import { getConfirmedResumeProfile, getConfirmedResumeSourceDocumentId } from './resumes.js';
import { createResumeTailoring, listResumeTailorings } from './resume-tailorings.js';
import { isVaultUnlocked, requireRecentVaultAuthentication } from './vault.js';
import { approveAndSubmitApplication, getApplicationSubmissionPreview } from './application-submissions.js';
import { runWithApplicationMutex } from './application-run-lock.js';

export type AutoApplyAction = 'start' | 'continue' | 'visible';

const MAX_AUTOMATED_APPLICATION_STEPS = 32;

function isConfirmedProfileControlQuestion(label: string, type: string): boolean {
  return Boolean(classifyConfirmedProfileField({
    tagName: type === 'select' ? 'select' : type === 'textarea' ? 'textarea' : 'input',
    type,
    label
  }));
}

function normalizeAutoApplySkipLabel(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

function normalizeAutoApplyUploadedFilename(filename: string): string {
  return filename.normalize('NFKD')
    .replace(/[^a-zA-Z0-9._ -]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 100)
    .toLocaleLowerCase();
}


export interface AutoApplyResult {
  status: 'paused' | 'awaiting_approval' | 'needs_user' | 'submitted';
  sessionId: string;
  itemId: string;
  applicationId: string;
  message: string;
  headless: boolean;
  missingFields: string[];
  readinessWarnings?: string[];
  profileAutofill?: {
    filledCount: number;
    fields: string[];
    skipped: Array<{ field: string; reason: string }>;
  };
  review: BrowserFinalApplicationReview | null;
}

export function getApplicationAutoApplyState(applicationId: string) {
  return getActiveApplicationSessionItemForApplication(applicationId);
}

function selectApplicationResume(applicationId: string): void {
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT job_posting_id AS jobId FROM applications WHERE id = ?').get(applicationId) as { jobId: string } | undefined;
  if (!row) throw new Error('Application was not found.');
  const preparation = getApplicationPreparationReview(applicationId);
  const preferences = getSearchPreferences();
  const workflowDefaults = getApplicationWorkflowPreferences();
  const tailorings = listResumeTailorings(row.jobId);
  let resumeId = preparation.selection.resumeId;
  let tailoringId = preparation.selection.tailoringId;

  if (!resumeId && tailoringId) {
    const selected = tailorings.find((item) =>
      item.id === tailoringId && !item.stale.isStale && item.status === 'confirmed'
    );
    if (!selected && preferences.autoTailorApplications) {
      const current = tailorings.find((item) =>
        !item.stale.isStale && item.status === 'confirmed' && item.analysis.template === workflowDefaults.lastTemplate
      );
      const tailored = current ?? createResumeTailoring(row.jobId, 'standard', 'confirmed', workflowDefaults.lastTemplate);
      tailoringId = tailored.id;
    }
  } else if (!resumeId && !tailoringId) {
    if (preferences.autoTailorApplications) {
      const current = tailorings.find((item) =>
        !item.stale.isStale && item.status === 'confirmed' && item.analysis.template === workflowDefaults.lastTemplate
      );
      const tailored = current ?? createResumeTailoring(row.jobId, 'standard', 'confirmed', workflowDefaults.lastTemplate);
      tailoringId = tailored.id;
    } else {
      const rememberedResume = workflowDefaults.lastResumeChoice &&
        preparation.resumes.some((resume) => resume.id === workflowDefaults.lastResumeChoice)
        ? workflowDefaults.lastResumeChoice
        : null;
      resumeId = rememberedResume ?? getConfirmedResumeSourceDocumentId();
    }
  }

  if (resumeId !== preparation.selection.resumeId || tailoringId !== preparation.selection.tailoringId) {
    saveApplicationPreparation(applicationId, {
      resumeId,
      tailoringId,
      coverLetterId: preparation.selection.coverLetterId,
      attachmentIds: preparation.selection.attachmentIds
    });
  }
}

function normalizeDuplicateFingerprint(value: string | null | undefined): string {
  return (value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
}

function applicationPostingSignals(jobId: string, manualUrl: string | null): { sourceIds: Set<string>; urls: Set<string> } {
  const client = getDatabase().sqlite;
  const sourceRows = client.prepare(
    'SELECT source_job_id AS sourceId, apply_url AS applyUrl, source_url AS sourceUrl FROM job_source_records WHERE job_posting_id = ? UNION ALL SELECT source_job_id AS sourceId, apply_url AS applyUrl, source_url AS sourceUrl FROM custom_feed_job_records WHERE job_posting_id = ?'
  ).all(jobId, jobId) as Array<{ sourceId: string; applyUrl: string | null; sourceUrl: string | null }>;
  const sourceIds = new Set(sourceRows.map((row) => normalizeDuplicateFingerprint(row.sourceId)).filter(Boolean));
  const urls = new Set<string>();
  for (const value of [manualUrl, ...sourceRows.flatMap((row) => [row.applyUrl, row.sourceUrl])]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol !== 'https:' || url.username || url.password) continue;
      const requisition = ['gh_jid', 'job_id', 'jid', 'req', 'requisition_id', 'opening_id', 'posting_id']
        .map((key) => url.searchParams.get(key)?.trim()).find(Boolean);
      urls.add(url.origin.toLowerCase() + url.pathname.replace(/\/+$/, '').toLowerCase() +
        (requisition ? '#' + requisition.toLowerCase() : ''));
    } catch { /* Ignore malformed source URLs. */ }
  }
  return { sourceIds, urls };
}

interface ApplicationDuplicateMatch {
  kind: 'exact_source_id' | 'exact_apply_url' | 'similar_title_location';
  exact: boolean;
  message: string;
}

function findRecentApplicationDuplicate(applicationId: string): ApplicationDuplicateMatch | null {
  const client = getDatabase().sqlite;
  const current = client.prepare(
    'SELECT a.job_posting_id AS jobId, j.employer_name AS employerName, j.title, j.location_text AS locationText, j.manual_url AS manualUrl FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id = ?'
  ).get(applicationId) as { jobId: string; employerName: string; title: string; locationText: string | null; manualUrl: string | null } | undefined;
  if (!current) return null;
  const employerKey = normalizeDuplicateFingerprint(current.employerName);
  const titleKey = normalizeDuplicateFingerprint(current.title);
  const locationKey = normalizeDuplicateFingerprint(current.locationText);
  if (!employerKey || !titleKey) return null;
  const currentSignals = applicationPostingSignals(current.jobId, current.manualUrl);
  const candidates = client.prepare(
    "SELECT a.id, a.status, a.created_at AS createdAt, a.applied_at AS appliedAt, j.id AS jobId, j.employer_name AS employerName, j.title, j.location_text AS locationText, j.manual_url AS manualUrl FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id <> ? AND (julianday(a.created_at) >= julianday('now', '-90 days') OR a.applied_at IS NOT NULL OR EXISTS (SELECT 1 FROM application_submission_runs r WHERE r.application_id = a.id AND r.status IN ('approved','submitting','submitted','uncertain'))) ORDER BY COALESCE(a.applied_at, a.created_at) DESC LIMIT 500"
  ).all(applicationId) as Array<{
    id: string; status: string; createdAt: string; appliedAt: string | null; jobId: string;
    employerName: string; title: string; locationText: string | null; manualUrl: string | null
  }>;
  let possibleDuplicate: ApplicationDuplicateMatch | null = null;
  for (const candidate of candidates) {
    if (normalizeDuplicateFingerprint(candidate.employerName) !== employerKey) continue;
    const candidateSignals = applicationPostingSignals(candidate.jobId, candidate.manualUrl);
    const exactSourceId = [...currentSignals.sourceIds].some((id) => candidateSignals.sourceIds.has(id));
    const exactApplyUrl = [...currentSignals.urls].some((url) => candidateSignals.urls.has(url));
    const sameTitleAndLocation = normalizeDuplicateFingerprint(candidate.title) === titleKey &&
      normalizeDuplicateFingerprint(candidate.locationText) === locationKey;
    if (!exactSourceId && !exactApplyUrl && !sameTitleAndLocation) continue;
    const kind: ApplicationDuplicateMatch['kind'] = exactSourceId ? 'exact_source_id' : exactApplyUrl ? 'exact_apply_url' : 'similar_title_location';
    const exact = kind !== 'similar_title_location';
    const date = (candidate.appliedAt ?? candidate.createdAt).slice(0, 10);
    const message = exact
      ? 'Exact duplicate posting detected: Maxer already tracks “' + candidate.title.slice(0, 160) + '” at ' +
        current.employerName.slice(0, 120) + ' (' + date + '). Confirm an intentional reapplication before continuing.'
      : 'Possible duplicate: a similar role titled “' + candidate.title.slice(0, 160) + '” at ' +
        current.employerName.slice(0, 120) + ' was tracked on ' + date + '. Verify this is the correct posting.';
    const match = { kind, exact, message };
    if (exact) return match;
    possibleDuplicate ??= match;
  }
  return possibleDuplicate;
}

export interface ApplicationAutoApplyReadiness {
  ready: boolean;
  blockers: string[];
  warnings: string[];
  duplicate: ApplicationDuplicateMatch | null;
}

export class DuplicateApplicationOverrideRequiredError extends Error {
  readonly code = 'DUPLICATE_APPLICATION_OVERRIDE_REQUIRED';

  constructor(message: string) {
    super(message);
    this.name = 'DuplicateApplicationOverrideRequiredError';
  }
}

export function getApplicationAutoApplyReadiness(
  applicationId: string,
  duplicateOverrideConfirmed = false
): ApplicationAutoApplyReadiness {
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT job_posting_id AS jobId FROM applications WHERE id = ?').get(applicationId) as { jobId: string } | undefined;
  if (!row) return { ready: false, blockers: ['The saved application no longer exists.'], warnings: [], duplicate: null };

  const preparation = getApplicationPreparationReview(applicationId);
  const blockers: string[] = [];
  const warnings: string[] = [];
  const duplicate = findRecentApplicationDuplicate(applicationId);
  const activeQueue = getActiveApplicationSessionItemForApplication(applicationId);
  const storedOverride = activeQueue
    ? getDatabase().sqlite.prepare(
        "SELECT duplicate_override_confirmed FROM application_session_items WHERE id = ? AND status IN ('queued','preparing','ready','awaiting_approval','needs_user','paused')"
      ).get(activeQueue.itemId) as { duplicate_override_confirmed: number } | undefined
    : undefined;
  const allowStoredDuplicateOverride = duplicateOverrideConfirmed || storedOverride?.duplicate_override_confirmed === 1;
  if (duplicate?.exact && !allowStoredDuplicateOverride) blockers.push(duplicate.message);
  else if (duplicate) warnings.push(allowStoredDuplicateOverride && duplicate.exact
    ? 'Explicit reapplication override confirmed. The earlier matching application remains in history.'
    : duplicate.message);
  blockers.push(...preparation.missing);
  if (!preparation.selection.resumeId && !preparation.selection.tailoringId) {
    blockers.push('Select a confirmed resume or enable Auto Tailor and prepare a tailored resume.');
  }
  if (preparation.selection.tailoringId) {
    const selected = listResumeTailorings(row.jobId).find((item) =>
      item.id === preparation.selection.tailoringId && !item.stale.isStale && item.status === 'confirmed'
    );
    if (!selected) blockers.push('The selected tailored resume is stale or unconfirmed. Choose or regenerate a current version.');
  }
  const openPermission = getApplicationCapabilityStatus(applicationId, 'open');
  if (!openPermission.allowed) blockers.push(openPermission.reason ?? 'Employer browser access is not permitted.');

  const profile = getConfirmedResumeProfile();
  if (!profile) {
    warnings.push('No confirmed resume profile is available; contact and location fields may need manual entry.');
  } else {
    if (!profile.email?.trim()) warnings.push('The confirmed profile has no email address.');
    if (!profile.phone?.trim()) warnings.push('The confirmed profile has no phone number.');
    if (!profile.location?.trim()) warnings.push('The confirmed profile has no location.');
  }
  if (!isVaultUnlocked()) warnings.push('The credential vault is locked; saved credentials and encrypted reviewed answers will not be available.');
  if (preparation.selection.attachmentIds.length && !getApplicationCapabilityStatus(applicationId, 'attach_documents').allowed) {
    warnings.push('Document attachment is not permitted for this employer; selected files may need manual upload.');
  }
  if (!getApplicationCapabilityStatus(applicationId, 'submit').allowed) {
    warnings.push('Automatic submission is not enabled for this employer; Maxer will prepare the application without submitting it.');
  }

  return { ready: blockers.length === 0, blockers, warnings, duplicate };
}

function resolveAccount(applicationId: string, requestedAccountId?: string | null): { accountId: string | null; platformId: string } {
  const browser = getApplicationBrowserAssistanceState(applicationId);
  if (!browser.supported || !browser.url || !browser.provider) {
    throw new Error('Open a direct employer application page. Job-board listings are not automated.');
  }
  const platformId = browser.provider;
  const accounts = listConnectedAccounts().filter((account) => account.platformId === platformId && account.status !== 'disabled');
  if (!isVaultUnlocked()) return { accountId: null, platformId };
  const account = requestedAccountId
    ? accounts.find((item) => item.id === requestedAccountId)
    : accounts.length === 1 ? accounts[0] : undefined;
  if (requestedAccountId && !account) throw new Error('The selected saved account does not match this application platform.');
  return { accountId: account?.id ?? null, platformId };
}

function ensureApplicationReview(applicationId: string): void {
  const review = getApplicationPreparationReview(applicationId);
  if (review.finalReviewedAt) return;
  updateApplicationReview(applicationId, 'approve');
}

function findOrCreateQueue(applicationId: string, accountId: string | null) {
  let active = getActiveApplicationSessionItemForApplication(applicationId);
  if (!active) {
    const session = createApplicationSession({
      applicationIds: [applicationId],
      mode: 'prepare',
      accountByApplication: accountId ? { [applicationId]: accountId } : {},
      maxConcurrency: 1,
      dailyQuota: 1
    });
    const item = claimNextApplicationSessionItem(session.id);
    if (!item) throw new Error('The application queue could not start.');
    active = getActiveApplicationSessionItemForApplication(applicationId);
  } else {
    if (active.accountId && accountId && active.accountId !== accountId) {
      throw new Error('This application is already queued with a different destination account.');
    }
    if (active.status === 'paused') {
      setApplicationSessionState(active.sessionId, 'resume');
      const item = claimNextApplicationSessionItem(active.sessionId, false);
      if (!item) throw new Error('The application queue could not resume. Check the session status and resolve any verification or uncertain-submission state first.');
      active = getActiveApplicationSessionItemForApplication(applicationId);
    } else if (active.status === 'queued') {
      const item = claimNextApplicationSessionItem(active.sessionId);
      if (!item) throw new Error('The application queue is not ready to continue.');
      active = getActiveApplicationSessionItemForApplication(applicationId);
    }
  }
  if (!active) throw new Error('The active Auto Apply queue item could not be loaded.');
  return active;
}

async function openEmployerApplicationForm(applicationId: string): Promise<void> {
  for (let navigation = 0; navigation < 4; navigation += 1) {
    const followedLink = await advanceToApplicationForm(applicationId);
    if (!followedLink) return;
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'auto-apply', 'followed employer application navigation', {
      navigation: navigation + 1
    });
  }
  throw new Error('Maxer followed four employer application links but could not confirm the actual application form. Open the employer’s final Apply link in the visible browser, then select Continue Auto Apply.');
}

const prewarmingApplicationIds = new Set<string>();

function scheduleNextQueuedResumePrewarm(sessionId: string, currentItemId: string): void {
  const preferences = getSearchPreferences();
  if (!preferences.autoTailorApplications || !getConfirmedResumeProfile()) return;
  const client = getDatabase().sqlite;
  const next = client.prepare(
    "SELECT id, application_id AS applicationId FROM application_session_items WHERE session_id = ? AND id <> ? AND status = 'queued' ORDER BY created_at, id LIMIT 1"
  ).get(sessionId, currentItemId) as { id: string; applicationId: string } | undefined;
  if (!next) return;
  const timestamp = new Date().toISOString();
  client.prepare(
    "INSERT INTO application_resume_prewarms (id, session_id, item_id, application_id, status, attempts, available_at, created_at, updated_at) " +
    "SELECT ?, ?, ?, ?, 'queued', 0, ?, ?, ? WHERE EXISTS (SELECT 1 FROM application_session_items WHERE id = ? AND session_id = ? AND application_id = ? AND status = 'queued') " +
    "ON CONFLICT(item_id) DO UPDATE SET status = CASE WHEN application_resume_prewarms.status IN ('failed','skipped') THEN 'queued' ELSE application_resume_prewarms.status END, " +
    "attempts = CASE WHEN application_resume_prewarms.status IN ('failed','skipped') THEN 0 ELSE application_resume_prewarms.attempts END, " +
    "available_at = excluded.available_at, last_error = NULL, updated_at = excluded.updated_at " +
    "WHERE application_resume_prewarms.status IN ('failed','skipped')"
  ).run(next.id, sessionId, next.id, next.applicationId, timestamp, timestamp, timestamp, next.id, sessionId, next.applicationId);
}

export interface ApplicationResumePrewarmResult {
  claimed: number;
  completed: number;
  skipped: number;
  retried: number;
  failed: number;
}

export function processQueuedApplicationResumePrewarms(workerId: string, limit = 2): ApplicationResumePrewarmResult {
  if (!/^[a-zA-Z0-9-]{8,80}$/.test(workerId)) throw new Error('The resume prewarm worker ID is invalid.');
  const client = getDatabase().sqlite;
  const boundedLimit = Math.max(1, Math.min(8, Math.floor(limit)));
  const cleanupTimestamp = new Date().toISOString();
  client.prepare(
    "UPDATE application_resume_prewarms AS p SET status = 'skipped', lease_owner = NULL, lease_expires_at = NULL, updated_at = ? " +
    "WHERE status IN ('queued','running') AND NOT EXISTS (SELECT 1 FROM application_session_items i WHERE i.id = p.item_id AND i.status = 'queued')"
  ).run(cleanupTimestamp);
  client.prepare(
    "UPDATE application_resume_prewarms SET status = 'failed', lease_owner = NULL, lease_expires_at = NULL, last_error = 'attempt_limit', updated_at = ? " +
    "WHERE status IN ('queued','running') AND attempts >= 8 AND (status = 'queued' OR lease_expires_at IS NULL OR lease_expires_at <= ?)"
  ).run(cleanupTimestamp, cleanupTimestamp);
  const result: ApplicationResumePrewarmResult = { claimed: 0, completed: 0, skipped: 0, retried: 0, failed: 0 };

  for (let index = 0; index < boundedLimit; index += 1) {
    const timestamp = new Date().toISOString();
    const claim = client.transaction(() => {
      const row = client.prepare(
        "SELECT p.id, p.session_id AS sessionId, p.item_id AS itemId, p.application_id AS applicationId, p.attempts " +
        "FROM application_resume_prewarms p JOIN application_session_items i ON i.id = p.item_id " +
        "WHERE i.status = 'queued' AND p.attempts < 8 AND ((p.status = 'queued' AND p.available_at <= ?) OR " +
        "(p.status = 'running' AND (p.lease_expires_at IS NULL OR p.lease_expires_at <= ?))) " +
        "ORDER BY p.available_at, p.created_at, p.id LIMIT 1"
      ).get(timestamp, timestamp) as {
        id: string; sessionId: string; itemId: string; applicationId: string; attempts: number;
      } | undefined;
      if (!row) return undefined;
      const leaseExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
      const changed = client.prepare(
        "UPDATE application_resume_prewarms SET status = 'running', attempts = attempts + 1, lease_owner = ?, " +
        "lease_expires_at = ?, last_error = NULL, updated_at = ? WHERE id = ? AND " +
        "((status = 'queued' AND available_at <= ?) OR (status = 'running' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)))"
      ).run(workerId, leaseExpiresAt, timestamp, row.id, timestamp, timestamp).changes;
      return changed === 1 ? row : undefined;
    }).immediate();
    if (!claim) break;
    result.claimed += 1;
    if (prewarmingApplicationIds.has(claim.applicationId)) {
      client.prepare("UPDATE application_resume_prewarms SET status = 'queued', lease_owner = NULL, lease_expires_at = NULL, available_at = ?, updated_at = ? WHERE id = ? AND lease_owner = ?")
        .run(new Date(Date.now() + 5000).toISOString(), new Date().toISOString(), claim.id, workerId);
      result.skipped += 1;
      continue;
    }
    prewarmingApplicationIds.add(claim.applicationId);
    try {
      const current = client.prepare(
        "SELECT 1 FROM application_session_items WHERE id = ? AND session_id = ? AND application_id = ? AND status = 'queued'"
      ).get(claim.itemId, claim.sessionId, claim.applicationId);
      if (!current || !getSearchPreferences().autoTailorApplications || !getConfirmedResumeProfile()) {
        client.prepare("UPDATE application_resume_prewarms SET status = 'skipped', lease_owner = NULL, lease_expires_at = NULL, updated_at = ? WHERE id = ? AND lease_owner = ?")
          .run(new Date().toISOString(), claim.id, workerId);
        result.skipped += 1;
        continue;
      }
      const preparation = getApplicationPreparationReview(claim.applicationId);
      if (!preparation.selection.resumeId && !preparation.selection.tailoringId) {
        selectApplicationResume(claim.applicationId);
      }
      const updated = getApplicationPreparationReview(claim.applicationId);
      const completed = Boolean(updated.selection.resumeId || updated.selection.tailoringId);
      client.prepare("UPDATE application_resume_prewarms SET status = ?, lease_owner = NULL, lease_expires_at = NULL, last_error = NULL, updated_at = ? WHERE id = ? AND lease_owner = ?")
        .run(completed ? 'completed' : 'skipped', new Date().toISOString(), claim.id, workerId);
      if (completed) result.completed += 1;
      else result.skipped += 1;
    } catch (error) {
      const retry = claim.attempts + 1 < 5;
      const nextAttempt = new Date(Date.now() + Math.min(300_000, 10_000 * Math.pow(2, claim.attempts))).toISOString();
      const errorType = error instanceof Error ? error.name.slice(0, 80) : 'UnknownError';
      client.prepare("UPDATE application_resume_prewarms SET status = ?, available_at = ?, lease_owner = NULL, lease_expires_at = NULL, last_error = ?, updated_at = ? WHERE id = ? AND lease_owner = ?")
        .run(retry ? 'queued' : 'failed', nextAttempt, errorType, new Date().toISOString(), claim.id, workerId);
      if (retry) result.retried += 1;
      else result.failed += 1;
    } finally {
      prewarmingApplicationIds.delete(claim.applicationId);
    }
  }
  return result;
}

const MAX_APPLICATION_RUN_WATCHDOG_MS = 12 * 60 * 1000;

interface ActiveApplicationRun {
  controller: AbortController;
  stopReason: 'cancelled' | 'watchdog_timeout' | null;
  phase: 'preparing' | 'submitting';
  watchdog: ReturnType<typeof setTimeout>;
}

const activeApplicationRuns = new Map<string, ActiveApplicationRun>();

export function cancelApplicationAutoApply(applicationId: string): boolean {
  const run = activeApplicationRuns.get(applicationId);
  if (!run || run.phase === 'submitting' || run.controller.signal.aborted) return false;
  run.stopReason = 'cancelled';
  run.controller.abort();
  return true;
}

function assertApplicationRunActive(run: ActiveApplicationRun): void {
  if (!run.controller.signal.aborted) return;
  throw new BrowserAssistanceError(
    run.stopReason === 'watchdog_timeout'
      ? 'Auto Apply reached its run watchdog limit. The employer browser and queue were paused safely. Continue to resume from the last verified checkpoint.'
      : 'Auto Apply was cancelled. The employer browser and queue were paused safely; continue to resume from the last verified checkpoint.',
    409,
    'AUTO_APPLY_CANCELLED'
  );
}

export function runApplicationAutoApply(input: {
  applicationId: string;
  accountId?: string | null;
  action: AutoApplyAction;
  duplicateOverrideConfirmed?: boolean;
}): Promise<AutoApplyResult> {
  return runWithApplicationMutex(input.applicationId, async () => {
    const controller = new AbortController();
    const run: ActiveApplicationRun = {
      controller,
      stopReason: null,
      phase: 'preparing',
      watchdog: setTimeout(() => {
        if (run.phase !== 'preparing' || controller.signal.aborted) {
          if (run.phase === 'submitting') {
            recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'auto-apply', 'run watchdog deferred during irreversible submission');
          }
          return;
        }
        run.stopReason = 'watchdog_timeout';
        controller.abort();
      }, MAX_APPLICATION_RUN_WATCHDOG_MS)
    };
    run.watchdog.unref?.();
    activeApplicationRuns.set(input.applicationId, run);
    controller.signal.addEventListener('abort', () => {
      if (run.phase !== 'preparing') return;
      void pauseApplicationBrowserAssistance(input.applicationId).catch((error) => {
        recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'auto-apply', 'browser pause after cancellation did not complete', {
          errorType: error instanceof Error ? error.name : 'UnknownError'
        }, 'warn');
      });
    }, { once: true });
    try {
      return await executeApplicationAutoApply(input, run);
    } finally {
      clearTimeout(run.watchdog);
      if (activeApplicationRuns.get(input.applicationId) === run) activeApplicationRuns.delete(input.applicationId);
    }
  });
}

async function executeApplicationAutoApply(input: {
  applicationId: string;
  accountId?: string | null;
  action: AutoApplyAction;
  duplicateOverrideConfirmed?: boolean;
}, activeRun: ActiveApplicationRun): Promise<AutoApplyResult> {
  const applicationId = input.applicationId;
  const debugEnabled = getSearchPreferences().browserDebugEnabled ?? false;
  assertApplicationRunActive(activeRun);
  recordBrowserDebug(debugEnabled, 'auto-apply', 'Auto Apply run started', { action: input.action });
  const account = resolveAccount(applicationId, input.accountId);
  const openPermission = getApplicationCapabilityStatus(applicationId, 'open');
  const autofillPermission = getApplicationCapabilityStatus(applicationId, 'autofill');
  if (!openPermission.allowed) throw new Error(openPermission.reason ?? 'The employer permission does not allow opening this application.');

  let queue = getActiveApplicationSessionItemForApplication(applicationId);
  const existingBrowserSession = getApplicationBrowserAssistanceState(applicationId).session;
  const requestedHeadless = input.action === 'visible' ? false
    : existingBrowserSession?.status === 'running'
      ? existingBrowserSession.headless
      : getSearchPreferences().browserHeadless ?? false;
  let browserSessionReady = false;
  if (queue && ['awaiting_approval', 'submitting', 'needs_user'].includes(queue.status)) {
    if (queue.status === 'awaiting_approval' && getApplicationCapabilityStatus(applicationId, 'submit').allowed) {
      assertApplicationRunActive(activeRun);
      const restored = await startApplicationBrowserAssistance(applicationId, account.accountId, requestedHeadless);
      assertApplicationRunActive(activeRun);
      if (restored.status === 'paused' || restored.attention) {
        return {
          status: 'awaiting_approval', sessionId: queue.sessionId, itemId: queue.itemId, applicationId,
          message: restored.attention?.message ?? 'The employer browser needs attention before Maxer can verify and submit this application.',
          headless: requestedHeadless, missingFields: [],
          review: null
        };
      }
      browserSessionReady = true;
    } else {
      return {
        status: queue.status === 'awaiting_approval' ? 'awaiting_approval' : 'needs_user',
        sessionId: queue.sessionId,
        itemId: queue.itemId,
        applicationId,
        message: queue.status === 'awaiting_approval'
          ? 'The form is prepared. Enable Submit in workspace and employer permissions to allow one-run automatic submission, or finish it manually in Application Sessions.'
          : queue.status === 'needs_user'
            ? 'A previous submission outcome needs manual verification. Check the employer account and resolve the uncertain result in Application Sessions before any retry.'
            : 'A submission is already in progress. Check its outcome in Application Sessions; Auto Apply will not start another attempt.',
        headless: requestedHeadless,
        missingFields: [],
        review: null
      };
    }
  }

  const application = getDatabase().sqlite.prepare('SELECT status FROM applications WHERE id = ?').get(applicationId) as { status: string } | undefined;
  if (!application) throw new Error('Application was not found.');
  if (!['saved', 'preparing', 'ready'].includes(application.status)) {
    throw new Error('This application is already beyond preparation. Update its status only after verifying the employer outcome; Auto Apply will not start a duplicate attempt.');
  }
  const priorSubmission = getDatabase().sqlite.prepare(
    "SELECT status FROM application_submission_runs WHERE application_id = ? AND status IN ('approved','submitting','submitted','uncertain') ORDER BY created_at DESC LIMIT 1"
  ).get(applicationId) as { status: string } | undefined;
  if (priorSubmission) {
    throw new Error(priorSubmission.status === 'uncertain'
      ? 'A previous submission outcome is uncertain. Verify directly with the employer before starting another attempt.'
      : 'A submission has already been approved or recorded for this application. Auto Apply will not create a duplicate attempt.');
  }

  selectApplicationResume(applicationId);
  const readiness = getApplicationAutoApplyReadiness(applicationId, input.duplicateOverrideConfirmed === true);
  if (!readiness.ready) {
    if (readiness.duplicate?.exact && input.duplicateOverrideConfirmed !== true) {
      throw new DuplicateApplicationOverrideRequiredError(readiness.duplicate.message);
    }
    throw new Error('Auto Apply readiness check failed: ' + readiness.blockers.join(' '));
  }
  const readinessNotice = readiness.warnings.length ? 'Readiness notes: ' + readiness.warnings.join(' ') : '';
  const withReadinessNotes = (message: string) => readinessNotice ? message + ' ' + readinessNotice : message;
  ensureApplicationReview(applicationId);

  if (input.action === 'visible') {
    if (!queue || queue.status !== 'paused') {
      throw new Error('Pause the Auto Apply queue before reopening it in a visible browser.');
    }
    assertApplicationRunActive(activeRun);
    const visibleHandoff = await reopenApplicationBrowserAssistanceVisible(applicationId, account.accountId);
    assertApplicationRunActive(activeRun);
    const visibleSession = visibleHandoff.session;
    if (!visibleSession.attention) await openEmployerApplicationForm(applicationId);
    const progressMessage = visibleSession.attention
      ? 'The visible browser is paused for employer verification. Complete the employer’s requested step before continuing.'
      : visibleHandoff.restoredFieldCount
        ? 'The visible browser is on the employer application form. Maxer restored ' + visibleHandoff.restoredFieldCount + ' confirmed contact/location field(s); screening, legal, consent answers, and file inputs remain manual.'
        : visibleHandoff.hadLiveSession
          ? 'The visible browser is on the employer application form. Review any screening, legal, consent, and document fields manually.'
          : 'The previous browser process was no longer active. Maxer reopened the saved URL and followed the employer’s supported Apply link. Sign in again if requested.';
    const attentionMessage = visibleSession.attention?.message ?? '';
    return {
      status: 'paused',
      sessionId: queue.sessionId,
      itemId: queue.itemId,
      applicationId,
      message: withReadinessNotes([attentionMessage, progressMessage, 'Review the visible employer page, then select Continue Auto Apply.'].filter(Boolean).join(' ')),
      headless: false,
      missingFields: [],
          readinessWarnings: readiness.warnings,
      review: null
    };
  } else if (queue?.status === 'paused') {
    const browserState = existingBrowserSession;
    const liveBrowserSession = await hasLiveApplicationBrowserAssistanceSession(applicationId);
    if (browserState?.status === 'paused' && liveBrowserSession) {
      try {
        await resumeApplicationBrowserAssistance(applicationId);
        browserSessionReady = true;
      } catch (error) {
        return {
          status: 'paused',
          sessionId: queue.sessionId,
          itemId: queue.itemId,
          applicationId,
          message: withReadinessNotes((error instanceof Error ? error.message : 'Complete the required verification in the visible employer browser.') +
            ' Then select Continue Auto Apply again.'),
          headless: requestedHeadless,
          missingFields: [],
          readinessWarnings: readiness.warnings,
          review: null
        };
      }
    } else if (browserState?.status === 'running' && liveBrowserSession) {
      browserSessionReady = true;
    } else {
      try {
        const recovered = await startApplicationBrowserAssistance(applicationId, account.accountId, requestedHeadless);
        if (recovered.status === 'paused' || recovered.attention) {
          return {
            status: 'paused',
            sessionId: queue.sessionId,
            itemId: queue.itemId,
            applicationId,
            message: withReadinessNotes((recovered.attention?.message ?? 'The recovered employer browser needs your attention.') +
              ' Complete the required step, then select Continue Auto Apply.'),
            headless: requestedHeadless,
            missingFields: [],
            readinessWarnings: readiness.warnings,
            review: null
          };
        }
        browserSessionReady = true;
        resumeApplicationSessionsAfterVerification(applicationId);
      } catch (error) {
        return {
          status: 'paused',
          sessionId: queue.sessionId,
          itemId: queue.itemId,
          applicationId,
          message: withReadinessNotes((error instanceof Error ? error.message : 'The previous browser session could not be recovered.') +
            ' Resolve the browser-session conflict, then select Continue Auto Apply again.'),
          headless: requestedHeadless,
          missingFields: [],
          readinessWarnings: readiness.warnings,
          review: null
        };
      }
    }
  }

  queue = findOrCreateQueue(applicationId, account.accountId);
  if (input.duplicateOverrideConfirmed === true) {
    confirmApplicationSessionItemDuplicateOverride(queue.itemId);
  }
  const activeQueue = queue;
  const profileAutofillFields = new Set<string>();
  let profileAutofillSkips: Array<{ field: string; reason: string }> = [];
  let employerResumeAutofillAttempted = false;
  let employerResumeAutofillNotice = '';
  let employerDocumentUploadFailure = '';
  const getProfileAutofillSummary = () => ({
    filledCount: profileAutofillFields.size,
    fields: [...profileAutofillFields],
    skipped: [...new Map(profileAutofillSkips.map((item) => [item.field + '\u0000' + item.reason, item])).values()].slice(0, 30)
  });
  try {
    assertApplicationRunActive(activeRun);
    if (!browserSessionReady) await startApplicationBrowserAssistance(applicationId, account.accountId, requestedHeadless);
    assertApplicationRunActive(activeRun);
    await openEmployerApplicationForm(applicationId);
    assertApplicationRunActive(activeRun);
    const savedCheckpoint = getApplicationSessionItemCheckpoint(activeQueue.itemId);
    const initialFormHash = await getApplicationFormCheckpointHash(applicationId);
    let checkpointStep = savedCheckpoint?.step ?? 0;
    if (checkpointStep > 0 && savedCheckpoint?.answerHash !== initialFormHash) {
      recordBrowserDebug(debugEnabled, 'auto-apply', 'form checkpoint changed; rescanning the live employer form', {
        previousStep: checkpointStep
      }, 'warn');
      checkpointStep = 0;
    } else if (checkpointStep > 0) {
      recordBrowserDebug(debugEnabled, 'auto-apply', 'resuming from matching form checkpoint', {
        step: checkpointStep
      });
    }
    updateApplicationSessionItemCheckpoint(activeQueue.itemId, checkpointStep, initialFormHash);
    let stepMissingFields: string[] = [];
    let stepValidationErrors: string[] = [];
    let reviewedAnswerSkips: Array<{ prompt: string; reason: string }> = [];
    let exceededStepLimit = false;
    let preparation = getApplicationPreparationReview(applicationId);
    for (let step = 0; step < MAX_AUTOMATED_APPLICATION_STEPS; step += 1) {
      assertApplicationRunActive(activeRun);
      recordBrowserDebug(debugEnabled, 'auto-apply', 'processing automation step', {
        step: checkpointStep + 1,
        batchStep: step + 1,
        limit: MAX_AUTOMATED_APPLICATION_STEPS
      });
      preparation = getApplicationPreparationReview(applicationId);
      const selectedDocumentCount = Number(Boolean(preparation.selection.resumeId || preparation.selection.tailoringId)) +
        Number(Boolean(preparation.selection.coverLetterId)) + preparation.selection.attachmentIds.length;
      if (selectedDocumentCount && getApplicationCapabilityStatus(applicationId, 'attach_documents').allowed) {
        try {
          assertApplicationRunActive(activeRun);
          const upload = await attachSelectedApplicationDocuments(applicationId);
          assertApplicationRunActive(activeRun);
          employerDocumentUploadFailure = '';
          if (upload.attachedCount > 0) {
            recordBrowserDebug(debugEnabled, 'auto-apply', 'resume and supporting documents uploaded before autofill', {
              attachedCount: upload.attachedCount,
              unmatchedCount: upload.notAttached.length
            });
          }
        } catch (error) {
          assertApplicationRunActive(activeRun);
          const failure = error instanceof Error ? error.message : 'The selected documents could not be uploaded.';
          employerDocumentUploadFailure = 'Selected document upload was not confirmed: ' + failure +
            '. Review the employer attachment field and retry, or attach the file manually before continuing.';
          employerResumeAutofillNotice = employerDocumentUploadFailure;
          recordBrowserDebug(debugEnabled, 'auto-apply', 'employer document upload did not complete', {
            errorType: error instanceof Error ? error.name : 'UnknownError',
            failureCode: error instanceof BrowserAssistanceError ? error.code : 'UPLOAD_OPERATION_FAILED'
          }, 'warn');
        }
        if (!employerResumeAutofillAttempted &&
            (preparation.selection.resumeId || preparation.selection.tailoringId) &&
            autofillPermission.allowed) {
          employerResumeAutofillAttempted = true;
          try {
            const nativeAutofill = await triggerEmployerResumeAutofill(applicationId);
            if (nativeAutofill.triggered) {
              employerResumeAutofillNotice = 'The employer’s native resume autofill action was activated before Maxer profile autofill; review the resulting field values.';
            } else if (!employerResumeAutofillNotice) {
              employerResumeAutofillNotice = nativeAutofill.reason === 'The employer does not expose a supported native resume-autofill action.'
                ? 'The employer does not expose a supported native resume-autofill action. Maxer continued with confirmed-profile autofill.'
                : 'Maxer could not safely run the employer’s native resume-autofill action: ' + nativeAutofill.reason + ' It continued with confirmed-profile autofill.';
            }
            recordBrowserDebug(debugEnabled, 'auto-apply',
              nativeAutofill.triggered ? 'employer native resume autofill activated' : 'employer native resume autofill not used',
              { triggered: nativeAutofill.triggered, reason: nativeAutofill.reason },
              nativeAutofill.triggered ? 'info' : 'warn');
          } catch (error) {
            employerResumeAutofillNotice = 'Maxer could not safely run the employer’s native resume-autofill action. It continued with confirmed-profile autofill.';
            recordBrowserDebug(debugEnabled, 'auto-apply', 'employer native resume autofill failed; using Maxer profile autofill', {
              errorType: error instanceof Error ? error.name : 'UnknownError'
            }, 'warn');
          }
        }
      }
      for (let convergencePass = 0; convergencePass < 3; convergencePass += 1) {
        assertApplicationRunActive(activeRun);
        const convergenceStartHash = await getApplicationFormCheckpointHash(applicationId);
        if (getConfirmedResumeProfile() && autofillPermission.allowed) {
          assertApplicationRunActive(activeRun);
          const profileFill = await autofillConfirmedProfile(applicationId);
          assertApplicationRunActive(activeRun);
          for (const field of profileFill.verifiedFields) profileAutofillFields.add(field);
          profileAutofillSkips = [...profileAutofillSkips, ...profileFill.skipped];
          recordBrowserDebug(debugEnabled, 'auto-apply', 'confirmed profile autofill completed', {
            filledCount: profileFill.filledCount,
            fields: profileFill.verifiedFields.join(','),
            skippedCount: profileFill.skipped.length,
            skippedFields: profileFill.skipped.map((item) => item.field).join(',')
          });
        }
        const preferences = getSearchPreferences();
        if (isVaultUnlocked() && autofillPermission.allowed && getApplicationCapabilityStatus(applicationId, 'screening').allowed) {
          let recentlyAuthenticated = true;
          try { requireRecentVaultAuthentication(); }
          catch { recentlyAuthenticated = false; }
          if (!recentlyAuthenticated) {
            reviewedAnswerSkips.push({
              prompt: 'Saved screening answers',
              reason: 'Re-authenticate your vault to insert reviewed application answers, then continue Auto Apply.'
            });
            recordBrowserDebug(debugEnabled, 'auto-apply', 'reviewed answer autofill requires vault reauthentication', {
              stage: 'reauthentication_required'
            }, 'warn');
          } else {
            assertApplicationRunActive(activeRun);
            const questions = await getApplicationBrowserQuestions(applicationId);
            assertApplicationRunActive(activeRun);
            const drafts = listApplicationAnswerDrafts(applicationId);
            const draftsByKey = new Map(drafts.map((draft) => [stableApplicationAnswerQuestionKey(draft.questionKey), draft]));
            const reviewedKeys = questions.filter((question) => {
              if (question.voluntaryDisclosure === true) return false;
              const draft = draftsByKey.get(stableApplicationAnswerQuestionKey(question.id)) ??
                (question.profileKey ? draftsByKey.get(question.profileKey) : undefined);
              const reusable = draft?.reusable === true;
              const applicationOptIn = preferences.autoUseReviewedApplicationAnswers && Boolean(draft?.reviewedAt);
              return ((question.required && !question.answered) || question.invalid === true) && Boolean(draft?.reviewedAt && draft.answer.trim()) && (reusable || applicationOptIn);
            }).map((question) => question.id);
            if (reviewedKeys.length) {
              try {
                assertApplicationRunActive(activeRun);
                const fillResult = await fillReviewedApplicationAnswers(applicationId, reviewedKeys);
                assertApplicationRunActive(activeRun);
                reviewedAnswerSkips = [...reviewedAnswerSkips, ...fillResult.skipped];
                recordBrowserDebug(debugEnabled, 'auto-apply', 'reviewed answers applied', {
                  filledCount: fillResult.filledCount,
                  skippedCount: fillResult.skipped.length
                });
              } catch (error) {
                if (!(error instanceof BrowserAssistanceError) ||
                    error.code !== 'VAULT_REAUTH_REQUIRED') throw error;
                reviewedAnswerSkips.push({
                  prompt: 'Saved screening answers',
                  reason: 'Re-authenticate your vault to insert reviewed application answers, then continue Auto Apply.'
                });
                recordBrowserDebug(debugEnabled, 'auto-apply', 'reviewed answer autofill requires vault reauthentication', {
                  stage: 'reauthentication_required'
                }, 'warn');
              }
            }
          }
        }
  
        const convergenceEndHash = await getApplicationFormCheckpointHash(applicationId);
        recordBrowserDebug(debugEnabled, 'auto-apply', 'autofill convergence pass completed', {
          pass: convergencePass + 1,
          changed: convergenceEndHash !== convergenceStartHash
        });
        if (convergenceEndHash === convergenceStartHash) break;
      }
      preparation = getApplicationPreparationReview(applicationId);
      assertApplicationRunActive(activeRun);
      const stepResult = await advanceApplicationFormStep(applicationId);
      assertApplicationRunActive(activeRun);
      stepMissingFields = stepResult.missingFields;
      stepValidationErrors = stepResult.validationErrors;
      const nextFormHash = await getApplicationFormCheckpointHash(applicationId);
      if (stepResult.advanced) checkpointStep = Math.min(10_000, checkpointStep + 1);
      updateApplicationSessionItemCheckpoint(activeQueue.itemId, checkpointStep, nextFormHash);
      recordBrowserDebug(debugEnabled, 'auto-apply', 'automation step result', {
        step: checkpointStep,
        advanced: stepResult.advanced,
        missingFields: stepMissingFields.length,
        validationErrors: stepValidationErrors.length
      });
      if (stepMissingFields.length || stepValidationErrors.length || !stepResult.advanced) break;
      if (step === MAX_AUTOMATED_APPLICATION_STEPS - 1) exceededStepLimit = true;
    }
    assertApplicationRunActive(activeRun);
    const review = await getBrowserFinalApplicationReview(applicationId);
    assertApplicationRunActive(activeRun);
    const screeningPermission = getApplicationCapabilityStatus(applicationId, 'screening');
    const unresolvedQuestions = screeningPermission.allowed
      ? (await getApplicationBrowserQuestions(applicationId)).filter((question) => question.required && !question.answered)
      : [];
    const missingProfileFieldLabels = [...new Set([
      ...unresolvedQuestions.filter((question) => isConfirmedProfileControlQuestion(
        question.prompt,
        question.kind === 'single-choice' || question.kind === 'multi-select' ? 'select' : question.kind === 'long-text' ? 'textarea' : 'text'
      )).map((question) => question.prompt),
      ...review.fields.filter((field) => field.required && field.status === 'empty' && isConfirmedProfileControlQuestion(field.label, field.type))
        .map((field) => field.label)
    ])];
    const missingScreeningFieldLabels = [...new Set([
      ...unresolvedQuestions.filter((question) => !isConfirmedProfileControlQuestion(
        question.prompt,
        question.kind === 'single-choice' || question.kind === 'multi-select' ? 'select' : question.kind === 'long-text' ? 'textarea' : 'text'
      )).map((question) => question.prompt),
      ...review.fields.filter((field) => field.required && field.status === 'empty' && !isConfirmedProfileControlQuestion(field.label, field.type))
        .map((field) => field.label)
    ])];
    const unresolvedProfileLabels = new Set(missingProfileFieldLabels.map(normalizeAutoApplySkipLabel));
    const unresolvedScreeningLabels = new Set(missingScreeningFieldLabels.map(normalizeAutoApplySkipLabel));
    profileAutofillSkips = [...new Map(
      profileAutofillSkips
        .filter((item) => unresolvedProfileLabels.has(normalizeAutoApplySkipLabel(item.field)))
        .map((item) => [normalizeAutoApplySkipLabel(item.field), item])
    ).values()];
    reviewedAnswerSkips = [...new Map(
      reviewedAnswerSkips
        .filter((item) => item.prompt === 'Saved screening answers'
          ? unresolvedScreeningLabels.size > 0
          : unresolvedScreeningLabels.has(normalizeAutoApplySkipLabel(item.prompt)))
        .map((item) => [normalizeAutoApplySkipLabel(item.prompt), item])
    ).values()];
    recordBrowserDebug(debugEnabled, 'auto-apply', 'required application questions classified', {
      profileFieldCount: missingProfileFieldLabels.length,
      screeningQuestionCount: missingScreeningFieldLabels.length,
      screeningPermission: screeningPermission.allowed
    });
    recordBrowserDebug(debugEnabled, 'auto-apply', 'final application review completed', { fields: review.fields.length, attachments: review.attachments.length, submitControls: review.submitControlCount, exceededStepLimit });
    const missingFields = [...new Set([
      ...stepMissingFields,
      ...review.fields.filter((field) => field.required && field.status === 'empty').map((field) => field.label)
    ])];
    const missingAttachments = review.attachments
      .filter((field) => field.required && field.files.length === 0)
      .map((field) => field.label);
    const expectedSelectedDocuments = getApplicationCapabilityStatus(applicationId, 'attach_documents').allowed
      ? [
          preparation.selectedDocuments.resume?.filename,
          ...(preparation.selection.coverLetterId ? [(preparation.jobTitle || 'application') + '-cover-letter.pdf'] : []),
          ...preparation.selectedDocuments.attachments.map((item) => item.filename)
        ].filter((filename): filename is string => Boolean(filename))
      : [];
    const uploadedDocumentCounts = new Map<string, number>();
    for (const file of review.attachments.flatMap((field) => field.files)) {
      const key = normalizeAutoApplyUploadedFilename(file.name);
      uploadedDocumentCounts.set(key, (uploadedDocumentCounts.get(key) ?? 0) + 1);
    }
    const unattachedDocuments: string[] = [];
    for (const filename of expectedSelectedDocuments) {
      const key = normalizeAutoApplyUploadedFilename(filename);
      const count = uploadedDocumentCounts.get(key) ?? 0;
      if (count > 0) uploadedDocumentCounts.set(key, count - 1);
      else unattachedDocuments.push(filename);
    }
    const reasons = [
      ...missingFields.map((field) => 'Complete the required field: ' + field + '.'),
      ...stepValidationErrors.map((error) => 'Employer validation: ' + error),
      ...missingAttachments.map((field) => 'Attach the required document: ' + field + '.'),
      ...(employerDocumentUploadFailure ? [employerDocumentUploadFailure] : []),
      ...unattachedDocuments.map((filename) => 'Attach or clear the selected document: ' + filename + '.'),
      ...reviewedAnswerSkips.slice(0, 5).map(({ prompt, reason }) => 'Maxer could not fill "' + prompt + '": ' + reason),
      ...profileAutofillSkips.slice(0, 5).map(({ field, reason }) => 'Maxer could not autofill "' + field + '": ' + reason),
      ...(exceededStepLimit ? [`This application exceeded the ${MAX_AUTOMATED_APPLICATION_STEPS}-step automation safety limit. Continue Auto Apply to process the next batch of supported steps.`] : []),
      ...(review.additionalFieldCount > 0 ? ['The form contains additional fields beyond the safe review limit; inspect them manually.'] : []),
      ...(review.fields.length === 0 && review.submitControlCount === 0 ? ['The employer page does not appear to be an application form yet. Open the employer Apply control and continue Auto Apply.'] : []),

    ];
    if (reasons.length) {
      const message = reasons.join(' ');
      pauseApplicationSessionItemForInput(activeQueue.itemId, message);
      scheduleNextQueuedResumePrewarm(activeQueue.sessionId, activeQueue.itemId);
      const hints: string[] = [];
      if (missingProfileFieldLabels.length) {
        hints.push(!autofillPermission.allowed
          ? ' Confirmed profile autofill is disabled for this employer. Enable Autofill in workspace defaults or this employer board’s permissions.'
          : ' Maxer tried your confirmed profile for these fields but the employer still reports them as incomplete: ' + missingProfileFieldLabels.join(', ') + '. Check the saved values and field format; ordinary profile autofill does not require unlocking the vault.');
      }
      if (missingScreeningFieldLabels.length) {
        hints.push(!screeningPermission.allowed
          ? ' Maxer cannot display employer screening questions until Screening is allowed for this employer. ' + (screeningPermission.reason ?? '')
          : !isVaultUnlocked()
            ? ' Unlock the credential vault to save your own verified screening answers in Maxer, then continue Auto Apply.'
            : ' Complete the required screening questions in the Maxer panel, mark each answer reviewed, and save it before continuing Auto Apply.');
      }
      if (!hints.length && missingFields.length) {
        hints.push('Some required employer controls could not be classified. Refresh the question scan and inspect the employer page for unsupported fields.');
      }
      const visibleHint = ' ' + hints.join(' ') + ' The employer browser can remain headless.';
      return {
        status: 'paused',
        sessionId: activeQueue.sessionId,
        itemId: activeQueue.itemId,
        applicationId,
        message: withReadinessNotes(message + (employerResumeAutofillNotice ? ' ' + employerResumeAutofillNotice : '') + visibleHint),
        headless: requestedHeadless,
        missingFields: [...missingFields, ...missingAttachments, ...unattachedDocuments],
        readinessWarnings: readiness.warnings,
        profileAutofill: getProfileAutofillSummary(),
        review
      };
    }

    updateApplicationSessionItem(activeQueue.itemId, 'awaiting_approval');
    scheduleNextQueuedResumePrewarm(activeQueue.sessionId, activeQueue.itemId);
    const submitPermission = getApplicationCapabilityStatus(applicationId, 'submit');
    if (submitPermission.allowed) {
      assertApplicationRunActive(activeRun);
      const submissionPreview = await getApplicationSubmissionPreview(
        activeQueue.sessionId,
        activeQueue.itemId,
        true,
        input.duplicateOverrideConfirmed === true
      );
      if (submissionPreview.canSubmit && typeof submissionPreview.approvalToken === 'string' &&
          submissionPreview.approvalToken.length > 0 && !submissionPreview.requiresManualReview &&
          !submissionPreview.requiresApiSubmissionConfirmation) {
        assertApplicationRunActive(activeRun);
        activeRun.phase = 'submitting';
        const submission = await approveAndSubmitApplication({
          sessionId: activeQueue.sessionId,
          itemId: activeQueue.itemId,
          reviewHash: submissionPreview.reviewHash,
          approvalToken: submissionPreview.approvalToken,
          confirmed: true,
          manualReviewConfirmed: true,
          duplicateOverrideConfirmed: input.duplicateOverrideConfirmed === true
        });
        if (submission.status === 'submitted') {
          return {
            status: 'submitted', sessionId: activeQueue.sessionId, itemId: activeQueue.itemId, applicationId,
            message: withReadinessNotes(submission.result ?? 'The employer confirmed receipt of the application.'),
            headless: requestedHeadless, missingFields: [],
            readinessWarnings: readiness.warnings,
            profileAutofill: getProfileAutofillSummary(),
            review
          };
        }
        return {
          status: 'needs_user', sessionId: activeQueue.sessionId, itemId: activeQueue.itemId, applicationId,
          message: withReadinessNotes(submission.error ?? 'The employer submission outcome is uncertain. Verify it directly before retrying.'),
          headless: requestedHeadless, missingFields: [],
          readinessWarnings: readiness.warnings,
          profileAutofill: getProfileAutofillSummary(),
          review
        };
      }
      const manualReviewMessage = submissionPreview.requiresManualReview
        ? ' Required manual review: ' + submissionPreview.manualReviewFields.join(', ') + '.'
        : submissionPreview.requiresApiSubmissionConfirmation
          ? ' A captured API submission endpoint requires separate explicit confirmation in Application Sessions before Maxer can send it.'
          : '';
      const readinessMessage = submissionPreview.reasons.length ? ' ' + submissionPreview.reasons.join(' ') : '';
      return {
        status: 'awaiting_approval', sessionId: activeQueue.sessionId, itemId: activeQueue.itemId, applicationId,
        message: withReadinessNotes('The application is prepared, but Maxer did not submit it automatically.' + (employerResumeAutofillNotice ? ' ' + employerResumeAutofillNotice : '') + manualReviewMessage + readinessMessage),
        headless: requestedHeadless, missingFields: [],
        readinessWarnings: readiness.warnings,
        profileAutofill: getProfileAutofillSummary(),
        review
      };
    }
    return {
      status: 'awaiting_approval', sessionId: activeQueue.sessionId, itemId: activeQueue.itemId, applicationId,
      message: withReadinessNotes('The application is prepared. ' + (employerResumeAutofillNotice ? employerResumeAutofillNotice + ' ' : '') + 'Automatic submission is not enabled for this employer; finish and submit in the visible employer browser.'),
      headless: requestedHeadless, missingFields: [],
          readinessWarnings: readiness.warnings,
      profileAutofill: getProfileAutofillSummary(),
      review
    };
  } catch (error) {
    const message = activeRun.stopReason === 'watchdog_timeout'
      ? 'Auto Apply reached its run watchdog limit. The browser and queue were paused safely; continue to resume from the last verified checkpoint.'
      : activeRun.stopReason === 'cancelled'
        ? 'Auto Apply was cancelled. The browser and queue were paused safely; continue to resume from the last verified checkpoint.'
        : error instanceof Error ? error.message : 'Auto Apply stopped before the application could be prepared.';
    if (activeRun.stopReason) {
      recordBrowserDebug(debugEnabled, 'auto-apply', activeRun.stopReason === 'watchdog_timeout' ? 'application run watchdog stopped preparation' : 'application run cancelled', {
        action: input.action
      }, 'warn');
    } else {
      recordException(error, {
        scope: 'auto-apply',
        event: 'Auto Apply paused after error',
        details: {
          action: input.action,
          ...(error instanceof BrowserAssistanceError ? { httpStatus: error.status } : {})
        }
      });
    }
    const current = getActiveApplicationSessionItemForApplication(applicationId);
    if (current && current.status !== 'paused') {
      pauseApplicationSessionItemForInput(current.itemId, message);
    }
    return {
      status: 'paused',
      sessionId: activeQueue.sessionId,
      itemId: activeQueue.itemId,
      applicationId,
      message,
      headless: requestedHeadless,
      missingFields: [],
      readinessWarnings: readiness.warnings,
      profileAutofill: getProfileAutofillSummary(),
      review: null
    };
  }
}
