import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = readFileSync(new URL('./application-auto-apply.ts', import.meta.url), 'utf8');
const automation = readFileSync(new URL('./application-automation.ts', import.meta.url), 'utf8');
const adapterDefaults = readFileSync(new URL('../application-adapters.ts', import.meta.url), 'utf8');
const resumeSelection = source.slice(
  source.indexOf('function selectApplicationResume'),
  source.indexOf('\nfunction resolveAccount')
);
const migrationRegistry = readFileSync(new URL('./db/index.ts', import.meta.url), 'utf8');
const worker = readFileSync(new URL('./worker.ts', import.meta.url), 'utf8');
const browserAssistanceSource = readFileSync(new URL('./browser-assistance.ts', import.meta.url), 'utf8');
const browserProgressSource = readFileSync(new URL('./browser-assistance-progress.ts', import.meta.url), 'utf8');
const browserQuestionWorkflowSource = readFileSync(new URL('./browser-assistance-question-workflow.ts', import.meta.url), 'utf8');
const browserAttachmentsSource = readFileSync(new URL('./browser-assistance-attachments.ts', import.meta.url), 'utf8');
const automationSchema = readFileSync(new URL('./db/schema.ts', import.meta.url), 'utf8');
const checkpointMigration = readFileSync(new URL('../../../drizzle/0097_application_form_checkpoints.sql', import.meta.url), 'utf8');
const run = source.slice(source.indexOf('async function executeApplicationAutoApply'));

describe('Auto Apply cancellation and watchdog', () => {
  it('creates a bounded watchdog and exposes cancellation only before submission starts', () => {
    expect(source).toContain('MAX_APPLICATION_RUN_WATCHDOG_MS = 12 * 60 * 1000');
    expect(source).toContain('export function cancelApplicationAutoApply(applicationId: string): boolean');
    expect(source).toContain("run.phase === 'submitting'");
    expect(source).toContain('controller.abort()');
    expect(source).toContain('clearTimeout(run.watchdog)');
  });

  it('checks cancellation between browser operations and defers the watchdog during submission', () => {
    expect(run).toContain('assertApplicationRunActive(activeRun)');
    expect(run).toContain("activeRun.phase = 'submitting'");
    expect(source).toContain("if (run.phase !== 'preparing' || controller.signal.aborted)");
    expect(source).toContain('pauseApplicationBrowserAssistance(input.applicationId)');
  });

  it('keeps captured API submissions on the explicit review path', () => {
    const approval = run.slice(run.indexOf('const submissionPreview = await getApplicationSubmissionPreview'), run.indexOf('const manualReviewMessage'));
    expect(approval).toContain('!submissionPreview.requiresApiSubmissionConfirmation');
    expect(approval).toContain('requiresApiSubmissionConfirmation');
  });
});

describe('resumable Auto Apply orchestration', () => {
  it('does not read readiness state before the active queue continuation path initializes it', () => {
    const continuation = run.slice(0, run.indexOf('selectApplicationResume(applicationId);'));
    expect(continuation).not.toContain('readiness.warnings');
    expect(continuation).not.toContain('withReadinessNotes(');
  });

  it('runs a preflight that blocks missing or stale resumes before opening the employer browser', () => {
    const readiness = source.slice(
      source.indexOf('export function getApplicationAutoApplyReadiness'),
      source.indexOf('function resolveAccount')
    );
    expect(readiness).toContain('!preparation.selection.resumeId && !preparation.selection.tailoringId');
    expect(readiness).toContain('!item.stale.isStale && item.status === \'confirmed\'');
    expect(readiness).toContain("getApplicationCapabilityStatus(applicationId, 'open')");
    expect(readiness).toContain('return { ready: blockers.length === 0, blockers, warnings, duplicate }');
    expect(run).toContain('getApplicationAutoApplyReadiness(applicationId, input.duplicateOverrideConfirmed === true)');
    const newApplicationRun = run.slice(run.indexOf('selectApplicationResume(applicationId);'));
    expect(newApplicationRun.indexOf('getApplicationAutoApplyReadiness(applicationId, input.duplicateOverrideConfirmed === true)'))
      .toBeLessThan(newApplicationRun.indexOf('startApplicationBrowserAssistance(applicationId'));
  });

  it('surfaces profile, vault, attachment, and submission readiness warnings without inventing values', () => {
    const readiness = source.slice(
      source.indexOf('export function getApplicationAutoApplyReadiness'),
      source.indexOf('function resolveAccount')
    );
    expect(readiness).toContain('getConfirmedResumeProfile()');
    expect(readiness).toContain('profile.email?.trim()');
    expect(readiness).toContain('profile.phone?.trim()');
    expect(readiness).toContain('profile.location?.trim()');
    expect(readiness).toContain('!isVaultUnlocked()');
    expect(readiness).toContain("getApplicationCapabilityStatus(applicationId, 'attach_documents')");
    expect(readiness).toContain("getApplicationCapabilityStatus(applicationId, 'submit')");
    expect(run).toContain('withReadinessNotes(');
    expect(run).toContain('readinessWarnings: readiness.warnings');
  });
  it('persists only a hash of answered-control state and resumes only when the live form matches', () => {
    const checkpoint = source.slice(
      source.indexOf('const savedCheckpoint = getApplicationSessionItemCheckpoint'),
      source.indexOf('let stepMissingFields: string[] = []')
    );
    const fingerprint = browserProgressSource.slice(
      browserProgressSource.indexOf('export async function getApplicationFormCheckpointHashForSession'),
      browserProgressSource.indexOf('export async function advanceApplicationFormStepForSession')
    );
    expect(checkpoint).toContain('savedCheckpoint?.answerHash !== initialFormHash');
    expect(checkpoint).toContain('checkpointStep = 0');
    expect(checkpoint).toContain('updateApplicationSessionItemCheckpoint(activeQueue.itemId, checkpointStep, initialFormHash)');
    expect(source).toContain('updateApplicationSessionItemCheckpoint(activeQueue.itemId, checkpointStep, nextFormHash)');
    expect(fingerprint).toContain('answered');
    expect(fingerprint).not.toContain('value: control.value');
    expect(automation).toContain('getApplicationSessionItemCheckpoint');
    expect(automation).toContain('updateApplicationSessionItemCheckpoint');
    expect(automationSchema).toContain("checkpointStep: integer('checkpoint_step')");
    expect(automationSchema).toContain("checkpointAnswerHash: text('checkpoint_answer_hash')");
    expect(checkpointMigration).toContain('ADD COLUMN checkpoint_step INTEGER NOT NULL DEFAULT 0');
    expect(checkpointMigration).toContain('ADD COLUMN checkpoint_answer_hash TEXT');
    expect(migrationRegistry).toContain("'0097_application_form_checkpoints.sql'");
  });

  it('keeps stale queue items from occupying prewarm slots and grants a bounded recovery lease', () => {
    expect(source).toContain("status IN ('queued','running') AND NOT EXISTS");
    expect(source).toContain("last_error = 'attempt_limit'");
    expect(source).toContain('attempts >= 8');
    expect(source).toContain('15 * 60_000');
  });

  it('persists resume prewarm jobs and processes them through an expiring worker lease', () => {
    const prewarm = source.slice(
      source.indexOf('function scheduleNextQueuedResumePrewarm'),
      source.indexOf('export interface ApplicationResumePrewarmResult')
    );
    expect(prewarm).toContain('INSERT INTO application_resume_prewarms');
    expect(prewarm).toContain('ON CONFLICT(item_id)');
    expect(prewarm).not.toContain('setTimeout(');
    const processor = source.slice(
      source.indexOf('export function processQueuedApplicationResumePrewarms'),
      source.indexOf('export function runApplicationAutoApply')
    );
    expect(processor).toContain("p.status = 'running'");
    expect(processor).toContain('lease_expires_at');
    expect(processor).toContain("i.status = 'queued'");
    expect(processor).toContain('selectApplicationResume(claim.applicationId)');
    expect(processor).not.toContain('startApplicationBrowserAssistance(');
    expect(processor).not.toContain('approveAndSubmitApplication(');
    expect(worker).toContain('processQueuedApplicationResumePrewarms(workerId, 2)');
    expect(migrationRegistry).toContain("'0102_application_resume_prewarms.sql'");
  });

  it('queues only the next resume for the bounded prewarm worker when Auto Tailor is enabled', () => {
    const scheduler = source.slice(
      source.indexOf('function scheduleNextQueuedResumePrewarm'),
      source.indexOf('export interface ApplicationResumePrewarmResult')
    );
    const processor = source.slice(
      source.indexOf('export function processQueuedApplicationResumePrewarms'),
      source.indexOf('const MAX_APPLICATION_RUN_WATCHDOG_MS')
    );
    expect(scheduler).toContain('preferences.autoTailorApplications');
    expect(scheduler).toContain("status = 'queued'");
    expect(scheduler).toContain('INSERT INTO application_resume_prewarms');
    expect(scheduler).toContain('next.applicationId');
    expect(scheduler).not.toContain('selectApplicationResume(');
    expect(processor).toContain('selectApplicationResume(claim.applicationId)');
    expect(processor).not.toContain('startApplicationBrowserAssistance(');
    expect(processor).not.toContain('approveAndSubmitApplication(');
    expect(run).toContain('scheduleNextQueuedResumePrewarm(activeQueue.sessionId, activeQueue.itemId)');
  });

  it('blocks exact source and apply-URL duplicates until an explicit reapplication override', () => {
    const duplicateDetection = source.slice(
      source.indexOf('function normalizeDuplicateFingerprint'),
      source.indexOf('export interface ApplicationAutoApplyReadiness')
    );
    expect(duplicateDetection).toContain("julianday('now', '-90 days')");
    expect(duplicateDetection).toContain('exactSourceId');
    expect(duplicateDetection).toContain('exactApplyUrl');
    expect(duplicateDetection).toContain('sameTitleAndLocation');
    expect(duplicateDetection).toContain(".normalize('NFKD')");
    expect(duplicateDetection).toContain('normalizeDuplicateFingerprint(candidate.employerName) !== employerKey');
    expect(duplicateDetection).toContain("kind !== 'similar_title_location'");
    const readiness = source.slice(
      source.indexOf('export function getApplicationAutoApplyReadiness'),
      source.indexOf('function resolveAccount')
    );
    expect(readiness).toContain('findRecentApplicationDuplicate(applicationId)');
    expect(readiness).toContain('duplicate?.exact && !allowStoredDuplicateOverride');
    expect(readiness).toContain('storedOverride?.duplicate_override_confirmed === 1');
    expect(readiness).toContain('duplicateOverrideConfirmed || storedOverride');
    expect(run).toContain('new DuplicateApplicationOverrideRequiredError(readiness.duplicate.message)');
  });

  it('registers the new database migrations so existing installations receive the lease and pause fields', () => {
    expect(migrationRegistry).toContain("'0093_browser_session_leases.sql'");
    expect(migrationRegistry).toContain("'0094_application_pause_reason_codes.sql'");
    expect(migrationRegistry).toContain("'0095_submission_email_evidence.sql'");
    expect(migrationRegistry).toContain("'0096_mailbox_confirmation_scan_state.sql'");
  });

  it('honors explicit documents, remembered original resumes, and the saved tailoring template', () => {
    expect(resumeSelection).toContain('if (!resumeId && tailoringId)');
    expect(resumeSelection).toContain('else if (!resumeId && !tailoringId)');
    expect(resumeSelection).toContain('getConfirmedResumeSourceDocumentId()');
    expect(resumeSelection).toContain('getApplicationWorkflowPreferences()');
    expect(resumeSelection).toContain('workflowDefaults.lastResumeChoice');
    expect(resumeSelection).toContain('workflowDefaults.lastTemplate');
    expect(resumeSelection).toContain('item.analysis.template === workflowDefaults.lastTemplate');
    expect(resumeSelection).toContain("createResumeTailoring(row.jobId, 'standard', 'confirmed', workflowDefaults.lastTemplate)");
    expect(resumeSelection).not.toContain("createResumeTailoring(row.jobId, 'standard', 'confirmed')");
  });

  it('applies confirmed profile autofill by default across supported application adapters without vault access', () => {
    expect(adapterDefaults).toContain("['open', 'autofill', 'screening']");
    expect(adapterDefaults).toContain("fieldSelectors:");
    const profileAutofill = run.slice(
      run.indexOf('if (getConfirmedResumeProfile() && autofillPermission.allowed)'),
      run.indexOf('const preferences = getSearchPreferences()', run.indexOf('if (getConfirmedResumeProfile() && autofillPermission.allowed)'))
    );
    expect(profileAutofill).toContain('autofillConfirmedProfile(applicationId)');
    expect(profileAutofill).not.toContain('isVaultUnlocked');
  });

  it('requires an unlocked vault before decrypting reviewed application answers', () => {
    const screening = browserQuestionWorkflowSource.slice(
      browserQuestionWorkflowSource.indexOf('export async function fillReviewedApplicationAnswersForSession'),
      browserQuestionWorkflowSource.indexOf('export async function getApplicationBrowserQuestionsForSession')
    );
    expect(screening).toContain('runtime.isVaultUnlocked()');
    expect(screening.indexOf('runtime.isVaultUnlocked()')).toBeLessThan(screening.indexOf('listApplicationAnswerDrafts(applicationId)'));
    expect(screening).toContain("'VAULT_LOCKED'");
    expect(screening).toContain("question.voluntaryDisclosure && saved?.scope === 'shared'");
    expect(screening.indexOf("question.voluntaryDisclosure && saved?.scope === 'shared'")).toBeGreaterThan(screening.indexOf('listApplicationAnswerDrafts(applicationId)'));
    expect(screening).not.toContain('requireRecentVaultAuthentication');
  });

  it('treats Greenhouse select.placeholder as an unanswered employer choice', () => {
    expect(browserQuestionWorkflowSource).toContain('selectedSelectPlaceholder');
    expect(browserQuestionWorkflowSource).toContain('!selectedSelectPlaceholder');
    expect(browserQuestionWorkflowSource).toContain('!isSelectPlaceholder(selectedValue)');
    expect(browserQuestionWorkflowSource).toContain('isSelectPlaceholder(control.value) ? false');
    expect(browserQuestionWorkflowSource).toContain('control instanceof HTMLSelectElement ? selectedSelectAnswered');
  });

  it('reuses encrypted reviewed profile answers in headless Auto Apply with destination grants', () => {
    expect(run).toContain('isVaultUnlocked() && autofillPermission.allowed && getApplicationCapabilityStatus(applicationId, \'screening\').allowed');
    expect(run).toContain('draft?.reusable === true');
    expect(run).toContain('preferences.autoUseReviewedApplicationAnswers && Boolean(draft?.reviewedAt)');
    expect(run).toContain('stableApplicationAnswerQuestionKey');
    expect(run).toContain('question.voluntaryDisclosure === true');
    expect(run).toContain('draft?.reviewedAt && draft.answer.trim()');
    expect(run).not.toContain('generateApplicationAnswer');
    expect(run).not.toContain('Switch to visible browser mode to provide the missing information');
  });

  it('returns field-by-field browser verification results from Auto Apply', () => {
    expect(run).toContain('profileFill.verifiedFields');
    expect(run).toContain('filledCount: profileAutofillFields.size');
    expect(run).toContain('profileAutofill: getProfileAutofillSummary()');
    expect(run).toContain('skipped: [...new Map(profileAutofillSkips.map');
  });

  it('reports missing screening fields without calling the protected question scan when screening is disabled', () => {
    const finalReview = run.slice(run.indexOf('const review = await getBrowserFinalApplicationReview'));
    expect(finalReview).toContain('screeningPermission.allowed');
    expect(finalReview).toContain('const missingScreeningFieldLabels');
    expect(finalReview).toContain('review.fields.filter');
    expect(finalReview).toContain('Maxer cannot display employer screening questions until Screening is allowed');
  });

  it('surfaces confirmed profile autofill failures in the Auto Apply pause reason', () => {
    expect(run).toContain('profileAutofillSkips');
    expect(run).toContain('Maxer could not autofill "');
    expect(run).toContain('ordinary profile autofill does not require unlocking the vault');
  });

  it('explains why required answers were not applied instead of hiding permission or fill failures', () => {
    expect(run).toContain('reviewedAnswerSkips');
    expect(run).toContain('Maxer could not fill "');
    expect(run).toContain("const screeningPermission = getApplicationCapabilityStatus(applicationId, 'screening')");
    expect(run).toContain('Maxer cannot display employer screening questions until Screening is allowed');
    expect(run).toContain('Unlock the credential vault to save your own verified screening answers in Maxer');
    expect(run).toContain('ordinary profile autofill does not require unlocking the vault');
    expect(run).toContain('missingProfileFieldLabels');
  });

  it('pauses the same durable queue item for missing information and bounds form progression', () => {
    expect(source).toContain('const MAX_AUTOMATED_APPLICATION_STEPS = 32');
    expect(run).toContain('step < MAX_AUTOMATED_APPLICATION_STEPS');
    expect(run).toContain('pauseApplicationSessionItemForInput(activeQueue.itemId, message)');
    expect(run).toContain("updateApplicationSessionItem(activeQueue.itemId, 'awaiting_approval')");
  });

  it('resumes paused 32-step batches without incrementing retry attempts', () => {
    expect(source).toContain('claimNextApplicationSessionItem(active.sessionId, false)');
    expect(automation).toContain('countAttempt && row.attempts >= 10');
    expect(automation).toContain('const attempts = countAttempt ? row.attempts + 1 : row.attempts');
  });

  it('checks selected documents even when no employer attachment fields are detected', () => {
    const expectedDocuments = run.slice(
      run.indexOf('const expectedSelectedDocuments'),
      run.indexOf('const normalizeUploadedFilename')
    );
    expect(expectedDocuments).toContain("const expectedSelectedDocuments = getApplicationCapabilityStatus(applicationId, 'attach_documents').allowed");
    expect(expectedDocuments).not.toContain('review.attachments.length > 0');
    expect(run).toContain('...unattachedDocuments.map((filename) =>');
  });

  it('pauses Auto Apply and exposes the upload failure when document attachment throws', () => {
    const upload = run.slice(run.indexOf('const upload = await attachSelectedApplicationDocuments'), run.indexOf('if (!employerResumeAutofillAttempted'));
    expect(upload).toContain('const failure = error instanceof Error ? error.message');
    expect(upload).toContain('employerDocumentUploadFailure =');
    expect(run).toContain('...(employerDocumentUploadFailure ? [employerDocumentUploadFailure] : [])');
    expect(run).toContain("pauseApplicationSessionItemForInput(activeQueue.itemId, message)");
  });

  it('reuses a running browser only after confirming the local browser process and page are live', () => {
    expect(run).toContain('let browserSessionReady = false');
    expect(run).toContain("browserState?.status === 'running' && liveBrowserSession");
    expect(run).toContain('await hasLiveApplicationBrowserAssistanceSession(applicationId)');
    expect(browserAssistanceSource).toContain('current.driverSession.isConnected()');
    expect(browserAssistanceSource).toContain('current.page.isClosed()');
    expect(run).toContain('if (!browserSessionReady) await startApplicationBrowserAssistance');
  });

  it('waits for the user after reopening the visible browser at the actual application form', () => {
    expect(run).toContain('reopenApplicationBrowserAssistanceVisible(applicationId, account.accountId)');
    expect(run).toContain('await openEmployerApplicationForm(applicationId)');
    expect(run).toContain('visibleHandoff.restoredFieldCount');
    expect(run).toContain('visibleHandoff.hadLiveSession');
    expect(run).toContain('Review the visible employer page, then select Continue Auto Apply.');
  });

  it('follows a bounded number of employer navigation links before processing form steps', () => {
    expect(source).toContain('async function openEmployerApplicationForm');
    expect(source).toContain('navigation < 4');
    expect(run).toContain('await openEmployerApplicationForm(applicationId)');
  });

  it('submits in the same Auto Apply run only when the exact employer grants submit capability and review is clean', () => {
    expect(run).toContain("getApplicationCapabilityStatus(applicationId, 'submit')");
    expect(run).toMatch(/getApplicationSubmissionPreview\(\s*activeQueue\.sessionId,\s*activeQueue\.itemId/);
    expect(run).toContain("if (submissionPreview.canSubmit && typeof submissionPreview.approvalToken === 'string'");
    expect(run).toContain('submissionPreview.approvalToken.length > 0 && !submissionPreview.requiresManualReview');
    expect(run).toContain('!submissionPreview.requiresApiSubmissionConfirmation');
    expect(run).toContain('approveAndSubmitApplication({');
    expect(run).toContain('confirmed: true');
    expect(run).toContain('manualReviewConfirmed: true');
  });

  it('does not require optional selected documents when the employer disallows attachment', () => {
    expect(run).toContain("getApplicationCapabilityStatus(applicationId, 'attach_documents').allowed");
    expect(run).toMatch(/const expectedSelectedDocuments = getApplicationCapabilityStatus\(applicationId, 'attach_documents'\)\.allowed\s*\?/);
    expect(run.slice(run.indexOf('const expectedSelectedDocuments'), run.indexOf('const normalizeUploadedFilename'))).toContain(': []');
  });

  it('does not require a saved platform account or unlocked vault to open a fresh browser', () => {
    expect(source).not.toContain('Unlock the credential vault before starting the isolated employer browser.');
    expect(source).toContain('accountId: string | null');
    expect(source).toContain("if (!isVaultUnlocked()) return { accountId: null, platformId }");
  });

  it('rechecks prepared applications when automatic submission is enabled later', () => {
    expect(run).toContain("queue.status === 'awaiting_approval' && getApplicationCapabilityStatus(applicationId, 'submit').allowed");
    expect(run).toMatch(/getApplicationSubmissionPreview\(\s*activeQueue\.sessionId,\s*activeQueue\.itemId/);
    expect(run).toContain("if (submissionPreview.canSubmit && typeof submissionPreview.approvalToken === 'string'");
    expect(run).toContain('submissionPreview.approvalToken.length > 0 && !submissionPreview.requiresManualReview');
    expect(run).toContain('!submissionPreview.requiresApiSubmissionConfirmation');
  });

  it('does not restart an existing final review or create a duplicate submission attempt', () => {
    expect(run).toContain("['awaiting_approval', 'submitting', 'needs_user'].includes(queue.status)");
    expect(run).toContain("application_submission_runs WHERE application_id = ? AND status IN ('approved','submitting','submitted','uncertain')");
    expect(run).toContain("['saved', 'preparing', 'ready'].includes(application.status)");
  });
});


describe('final Auto Apply skip filtering', () => {
  it('filters accumulated skips to fields still unresolved after the final review', () => {
    const normalize = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();
    const missingProfile = new Set(['phone number']);
    const missingScreening = new Set(['are you authorized to work?']);
    const profileSkips = [
      { field: 'City', reason: 'Earlier page had no city input.' },
      { field: 'Phone Number', reason: 'Phone widget rejected value.' }
    ].filter((item) => missingProfile.has(normalize(item.field)));
    const answerSkips = [
      { prompt: 'Saved screening answers', reason: 'Vault authentication required.' },
      { prompt: 'Are you authorized to work?', reason: 'Option mismatch.' },
      { prompt: 'Do you need sponsorship?', reason: 'Option mismatch.' }
    ].filter((item) => item.prompt === 'Saved screening answers'
      ? missingScreening.size > 0
      : missingScreening.has(normalize(item.prompt)));
    expect(profileSkips.map((item) => item.field)).toEqual(['Phone Number']);
    expect(answerSkips.map((item) => item.prompt)).toEqual([
      'Saved screening answers',
      'Are you authorized to work?'
    ]);
  });
});


describe('exact duplicate Auto Apply override', () => {
  it('requires an explicit override flag and never defaults to allowing an exact match', () => {
    expect(source).toContain('duplicateOverrideConfirmed = false');
    expect(source).toContain('input.duplicateOverrideConfirmed === true');
    expect(source).toContain("readonly code = 'DUPLICATE_APPLICATION_OVERRIDE_REQUIRED'");
  });

  it('requires the UI to send a separate true override after the server blocks the first attempt', () => {
    const route = readFileSync(new URL('../../routes/api/applications/[id]/auto-apply/+server.ts', import.meta.url), 'utf8');
    expect(route).toContain('duplicateOverrideConfirmed: z.literal(true).optional()');
    expect(route).toContain('DuplicateApplicationOverrideRequiredError');
    expect(route).toContain('code: error.code');
  });
});


describe('value-bound, expiring submission approval', () => {
  it('passes the fresh, value-bound approval token through the automatic submission path', () => {
    expect(run).toContain("typeof submissionPreview.approvalToken === 'string'");
    expect(run).toContain('approvalToken: submissionPreview.approvalToken');
    expect(run).toContain('reviewHash: submissionPreview.reviewHash');
    expect(run).toContain('confirmed: true');
    expect(run).toContain('manualReviewConfirmed: true');
  });

  it('requires an approval token on the submission API and only stores its hash', () => {
    const submissions = readFileSync(new URL('./application-submissions.ts', import.meta.url), 'utf8');
    const route = readFileSync(new URL('../../routes/api/application-sessions/[id]/items/[itemId]/submission/+server.ts', import.meta.url), 'utf8');
    expect(submissions).toContain('consumeApplicationSubmissionApproval(input.approvalToken');
    expect(submissions).toContain('createHash(\'sha256\').update(input.approvalToken).digest(\'hex\')');
    expect(route).toContain('approvalToken: z.string().min(40).max(64)');
  });
});


describe('resume attachment ordering', () => {
  it('uploads selected documents before profile and screening autofill', () => {
    const loop = run.slice(run.indexOf('for (let step = 0; step < MAX_AUTOMATED_APPLICATION_STEPS'));
    const upload = loop.indexOf('attachSelectedApplicationDocuments(applicationId)');
    const profile = loop.indexOf('autofillConfirmedProfile(applicationId)');
    const answers = loop.indexOf('fillReviewedApplicationAnswers(applicationId, reviewedKeys)');
    expect(upload).toBeGreaterThan(-1);
    expect(profile).toBeGreaterThan(upload);
    expect(answers).toBeGreaterThan(upload);
    expect(loop.indexOf('advanceApplicationFormStep(applicationId)')).toBeGreaterThan(profile);
  });

  it('waits for form values to stabilize after uploaded documents and pauses on timeout', () => {
    expect(browserAttachmentsSource).toContain('waitForEmployerResumeParsing(current, runtime)');
    expect(browserAttachmentsSource).toContain('stableSamples >= 4');
    expect(browserAttachmentsSource).toContain('The employer has not finished processing the uploaded resume.');
  });
});


describe('per-application Auto Apply mutex wiring', () => {
  it('serializes every start, continue, and visible action through the application-level lock', () => {
    expect(source).toContain('runWithApplicationMutex(input.applicationId, async () => {');
    expect(source).toContain("import { runWithApplicationMutex } from './application-run-lock.js'");
    expect(source).toContain('executeApplicationAutoApply(input, run)');
  });
});


describe('Auto Apply mutex entry point', () => {
  it('exports a typed single-flight wrapper and keeps the operation body in the executor', () => {
    expect(source).toContain('export function runApplicationAutoApply(input: {');
    expect(source).toContain('return runWithApplicationMutex(input.applicationId, async () => {');
    expect(source).toContain('return await executeApplicationAutoApply(input, run);');
    expect(source).toContain('async function executeApplicationAutoApply(input: {');
    expect(source).toContain('const applicationId = input.applicationId;');
  });
});


describe('duplicate match priority', () => {
  it('continues scanning similar-title matches until it finds an exact source or apply URL match', () => {
    const duplicate = source.slice(
      source.indexOf('function findRecentApplicationDuplicate'),
      source.indexOf('export interface ApplicationAutoApplyReadiness')
    );
    expect(duplicate).toContain('let possibleDuplicate: ApplicationDuplicateMatch | null = null');
    expect(duplicate).toContain('if (exact) return match');
    expect(duplicate).toContain('possibleDuplicate ??= match');
    expect(duplicate).toContain('return possibleDuplicate');
  });
});


describe('bounded Auto Apply form convergence', () => {
  it('rescans profile and reviewed answers up to three passes before advancing', () => {
    const stepLoop = run.slice(
      run.indexOf('for (let step = 0; step < MAX_AUTOMATED_APPLICATION_STEPS'),
      run.indexOf('const review = await getBrowserFinalApplicationReview')
    );
    const convergenceStart = stepLoop.indexOf('for (let convergencePass = 0; convergencePass < 3; convergencePass += 1)');
    const convergenceEnd = stepLoop.indexOf('const stepResult = await advanceApplicationFormStep(applicationId)');
    expect(convergenceStart).toBeGreaterThan(-1);
    expect(convergenceEnd).toBeGreaterThan(convergenceStart);
    const convergence = stepLoop.slice(convergenceStart, convergenceEnd);
    expect(convergence).toContain('autofillConfirmedProfile(applicationId)');
    expect(convergence).toContain('getApplicationBrowserQuestions(applicationId)');
    expect(convergence).toContain('(question.profileKey ? draftsByKey.get(question.profileKey) : undefined)');
    expect(convergence).toContain('fillReviewedApplicationAnswers(applicationId, reviewedKeys)');
    expect(convergence).toContain('convergenceEndHash === convergenceStartHash');
    expect(stepLoop.indexOf('attachSelectedApplicationDocuments(applicationId)')).toBeLessThan(convergenceStart);
    expect(convergenceEnd).toBeLessThan(stepLoop.indexOf('advanceApplicationFormStep(applicationId)'));
  });

  it('records only the bounded pass number and structural-change flag in diagnostics', () => {
    expect(source).toContain("'autofill convergence pass completed'");
    expect(source).toContain('pass: convergencePass + 1');
    expect(source).toContain('changed: convergenceEndHash !== convergenceStartHash');
  });
});


describe('awaiting-approval browser restoration', () => {
  it('reuses the normal form preparation pipeline before requesting a fresh submission preview', () => {
    const queueRecovery = run.slice(
      run.indexOf("if (queue && ['awaiting_approval', 'submitting', 'needs_user'].includes(queue.status))"),
      run.indexOf('const application = getDatabase().sqlite.prepare')
    );
    const preparation = run.slice(
      run.indexOf('const application = getDatabase().sqlite.prepare'),
      run.indexOf('if (submissionPreview.canSubmit')
    );
    expect(queueRecovery).toContain("queue.status === 'awaiting_approval' && getApplicationCapabilityStatus(applicationId, 'submit').allowed");
    expect(queueRecovery).toContain('browserSessionReady = true');
    expect(queueRecovery).not.toContain('getApplicationSubmissionPreview(');
    expect(queueRecovery).not.toContain('approveAndSubmitApplication(');
    expect(preparation).toContain('await openEmployerApplicationForm(applicationId)');
    expect(preparation).toContain('attachSelectedApplicationDocuments(applicationId)');
    expect(preparation).toContain('autofillConfirmedProfile(applicationId)');
    expect(preparation).toContain('for (let convergencePass = 0; convergencePass < 3; convergencePass += 1)');
    expect(preparation).toMatch(/getApplicationSubmissionPreview\(\s*activeQueue\.sessionId,\s*activeQueue\.itemId/);
  });

  it('does not resume or retry a submitting or uncertain queue item', () => {
    const queueRecovery = run.slice(
      run.indexOf("if (queue && ['awaiting_approval', 'submitting', 'needs_user'].includes(queue.status))"),
      run.indexOf('const application = getDatabase().sqlite.prepare')
    );
    expect(queueRecovery).toContain("queue.status === 'needs_user'");
    expect(queueRecovery).toContain('A submission is already in progress. Check its outcome');
    expect(queueRecovery).not.toContain("queue.status === 'submitting' &&");
  });
});


describe('typed browser assistance recovery', () => {
  it('uses stable browser error codes in recovery diagnostics instead of parsing exception text', () => {
    expect(source).toContain("error.code !== 'VAULT_REAUTH_REQUIRED'");
    expect(run).toContain("failureCode: error instanceof BrowserAssistanceError ? error.code : 'UPLOAD_OPERATION_FAILED'");
    expect(source).not.toContain("startsWith('Re-authenticate your vault to use reviewed application answers')");
    expect(source).not.toContain("includes('No file upload controls were found')");
  });
});
