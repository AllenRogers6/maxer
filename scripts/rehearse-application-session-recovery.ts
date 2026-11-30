import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createOwner } from '../src/lib/server/auth.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import { getDatabaseEncryptionKey } from '../src/lib/server/db/database-crypto.js';
import { addManualJob, createApplication } from '../src/lib/server/jobs.js';
import {
  claimNextApplicationSessionItem,
  createApplicationSession,
  getApplicationSession,
  setApplicationSessionState,
  updateApplicationSessionItemCheckpoint
} from '../src/lib/server/application-automation.js';
import { updateApplicationReview } from '../src/lib/server/application-preparation.js';
import { recoverInterruptedApplicationSubmissions } from '../src/lib/server/application-submissions.js';
import { addConnectedAccount, listSupportedAccountPlatforms } from '../src/lib/server/connected-accounts.js';
import { recoverExpiredBrowserAssistanceSessions } from '../src/lib/server/browser-assistance.js';

async function simulateInterruptedSubmission(): Promise<void> {
  const applicationId = process.env.MAXER_RECOVERY_APPLICATION_ID;
  const sessionId = process.env.MAXER_RECOVERY_SESSION_ID;
  const itemId = process.env.MAXER_RECOVERY_ITEM_ID;
  if (!applicationId || !sessionId || !itemId) {
    throw new Error('The interrupted-submission fixture identifiers are missing.');
  }
  const database = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const changed = database.prepare(
    "UPDATE application_session_items SET status = 'submitting', updated_at = ? WHERE id = ? AND application_id = ? AND session_id = ? AND status = 'preparing'"
  ).run(timestamp, itemId, applicationId, sessionId).changes;
  if (changed !== 1) throw new Error('The recovery worker could not claim the synthetic submission boundary.');
  database.prepare(`
    INSERT INTO application_submission_runs (
      id, application_id, session_id, session_item_id, approval_hash, status,
      manual_review_confirmed_at, approved_at, started_at, review_snapshot_json,
      created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, 'submitting', ?, ?, ?, ?, ?, ?)
  `).run(
    randomUUID(), applicationId, sessionId, itemId, 'a'.repeat(64),
    timestamp, timestamp, timestamp, JSON.stringify({ version: 1, synthetic: true }),
    timestamp, timestamp
  );
  process.stdout.write('INTERRUPTED_SUBMISSION_READY\n');
  setInterval(() => undefined, 1_000);
}

async function recoverAfterRestart(): Promise<void> {
  const database = getDatabase().sqlite;
  try {
    recoverExpiredBrowserAssistanceSessions();
    recoverInterruptedApplicationSubmissions();

    const rows = database.prepare(`
      SELECT r.status AS submissionStatus, i.status AS itemStatus, s.status AS sessionStatus,
             s.pause_reason_code AS pauseReasonCode
      FROM application_submission_runs r
      JOIN application_session_items i ON i.id = r.session_item_id
      JOIN application_sessions s ON s.id = r.session_id
      ORDER BY r.created_at
    `).all() as Array<{ submissionStatus: string; itemStatus: string; sessionStatus: string; pauseReasonCode: string | null }>;
    assert.equal(rows.length, 1);
    assert.deepEqual(rows[0], {
      submissionStatus: 'uncertain',
      itemStatus: 'needs_user',
      sessionStatus: 'paused',
      pauseReasonCode: 'uncertain_submission'
    });

    const uncertainSession = database.prepare(
      'SELECT session_id AS id FROM application_submission_runs LIMIT 1'
    ).get() as { id: string };
    assert.throws(() => setApplicationSessionState(uncertainSession.id, 'resume'), /uncertain application outcome/i);

    const interrupted = database.prepare(`
      SELECT i.status, i.last_error AS lastError, i.checkpoint_step AS checkpointStep,
             i.checkpoint_answer_hash AS checkpointAnswerHash, s.status AS sessionStatus,
             s.pause_reason_code AS pauseReasonCode
      FROM application_session_items i
      JOIN application_sessions s ON s.id = i.session_id
      WHERE i.last_error LIKE 'Browser interrupted:%'
      LIMIT 1
    `).get() as { status: string; lastError: string; checkpointStep: number; checkpointAnswerHash: string; sessionStatus: string; pauseReasonCode: string };
    assert.equal(interrupted.status, 'paused');
    assert.match(interrupted.lastError, /^Browser interrupted:/);
    assert.equal(interrupted.sessionStatus, 'paused');
    assert.equal(interrupted.pauseReasonCode, 'browser_interrupted');
    assert.equal(interrupted.checkpointStep, 7);
    assert.equal(interrupted.checkpointAnswerHash, 'c'.repeat(64));
    const interruptedSession = database.prepare(`
      SELECT s.id FROM application_sessions s
      JOIN application_session_items i ON i.session_id = s.id
      WHERE i.last_error LIKE 'Browser interrupted:%'
      LIMIT 1
    `).get() as { id: string };
    assert.throws(
      () => setApplicationSessionState(interruptedSession.id, 'resume'),
      /restore each interrupted browser/i
    );

    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM application_submission_runs').get()?.count, 1);
    process.stdout.write('Application recovery child verified uncertain submission quarantine and durable interrupted-browser pause.\n');
  } finally {
    database.close();
  }
}

async function rehearse(): Promise<void> {
  const originalDataDirectory = process.env.MAXER_DATA_DIR;
  const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
  const root = mkdtempSync(join(tmpdir(), 'maxer-application-recovery-'));
  process.env.MAXER_DATA_DIR = root;
  const databaseKey = getDatabaseEncryptionKey();
  if (databaseKey) process.env.MAXER_DATABASE_KEY = databaseKey.toString('hex');
  const database = getDatabase().sqlite;
  let child: ReturnType<typeof spawn> | null = null;
  try {
    await createOwner('application-recovery-rehearsal-password');
    const createFixture = (suffix: string) => {
      const job = addManualJob({
        title: 'Recovery fixture ' + suffix,
        employerName: 'Synthetic Recovery Employer',
        locationText: 'Minneapolis, MN',
        url: 'https://jobs.lever.co/maxer-recovery/' + suffix
      });
      const application = createApplication(job.id);
      updateApplicationReview(application.id, 'approve');
      const session = createApplicationSession({ applicationIds: [application.id], mode: 'prepare', maxConcurrency: 1, dailyQuota: 5 });
      const item = claimNextApplicationSessionItem(session.id);
      if (!item) throw new Error('The recovery fixture queue did not claim its application.');
      return { applicationId: application.id, sessionId: session.id, itemId: item.id };
    };

    const interruptedSubmission = createFixture('uncertain-submit-' + randomUUID());
    const interruptedBrowser = createFixture('lost-browser-' + randomUUID());
    const liveBrowser = createFixture('live-browser-' + randomUUID());
    updateApplicationSessionItemCheckpoint(interruptedBrowser.itemId, 7, 'c'.repeat(64));
    const leverPlatform = listSupportedAccountPlatforms().find((platform) => platform.id === 'lever');
    if (!leverPlatform) throw new Error('The recovery rehearsal requires the seeded Lever platform.');
    const browserAccount = addConnectedAccount({
      platformId: leverPlatform.id,
      displayName: 'Synthetic browser recovery account'
    });
    const browserSessionInsert = database.prepare(`
      INSERT INTO browser_assistance_sessions (
        id, application_id, account_id, provider, state, headless,
        attention_type, attention_message, started_at, interrupted_at,
        instance_id, heartbeat_at, lease_expires_at, updated_at
      ) VALUES (?, ?, ?, 'lever', 'running', 1, NULL, NULL, ?, NULL, ?, ?, ?, ?)
    `);
    const browserNow = new Date().toISOString();
    browserSessionInsert.run(
      randomUUID(), interruptedBrowser.applicationId, browserAccount.id,
      browserNow, randomUUID(), browserNow,
      new Date(Date.now() - 1_000).toISOString(), browserNow
    );
    browserSessionInsert.run(
      randomUUID(), liveBrowser.applicationId, browserAccount.id,
      browserNow, randomUUID(), browserNow,
      new Date(Date.now() + 60_000).toISOString(), browserNow
    );

    const childEnv = {
      ...process.env,
      MAXER_DATA_DIR: root,
      ...(databaseKey ? { MAXER_DATABASE_KEY: databaseKey.toString('hex') } : {})
    };
    const childScript = fileURLToPath(new URL('./rehearse-application-session-recovery.ts', import.meta.url));
    const crashWorker = spawn(process.execPath, ['--import', 'tsx', childScript, '--simulate-crash'], {
      cwd: process.cwd(),
      env: {
        ...childEnv,
        MAXER_RECOVERY_APPLICATION_ID: interruptedSubmission.applicationId,
        MAXER_RECOVERY_SESSION_ID: interruptedSubmission.sessionId,
        MAXER_RECOVERY_ITEM_ID: interruptedSubmission.itemId
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    child = crashWorker;
    let crashOutput = '';
    let crashError = '';
    const crashExit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      crashWorker.once('error', reject);
      crashWorker.once('exit', (code, signal) => resolve({ code, signal }));
    });
    const crashReady = new Promise<void>((resolve, reject) => {
      crashWorker.stdout?.setEncoding('utf8').on('data', (value: string) => {
        crashOutput += value;
        if (crashOutput.includes('INTERRUPTED_SUBMISSION_READY')) resolve();
      });
      crashWorker.stderr?.setEncoding('utf8').on('data', (value: string) => { crashError += value; });
      crashWorker.once('error', reject);
      crashWorker.once('exit', (code) => {
        if (!crashOutput.includes('INTERRUPTED_SUBMISSION_READY')) {
          reject(new Error(crashError || 'The recovery worker exited before reaching its submission boundary (code ' + code + ').'));
        }
      });
    });
    await crashReady;
    assert.equal(crashWorker.kill('SIGKILL'), true);
    const killedWorker = await crashExit;
    assert.equal(killedWorker.signal, 'SIGKILL');
    assert.equal(killedWorker.code, null);
    child = null;

    child = spawn(process.execPath, ['--import', 'tsx', childScript, '--recover'], {
      cwd: process.cwd(),
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.setEncoding('utf8').on('data', (value: string) => { stdout += value; });
    child.stderr?.setEncoding('utf8').on('data', (value: string) => { stderr += value; });
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child?.once('error', reject);
      child?.once('exit', (code) => resolve(code));
    });
    assert.equal(exitCode, 0, stderr || stdout || 'Recovery child failed.');
    assert.match(stdout, /verified uncertain submission quarantine/i);

    const submission = database.prepare(
      'SELECT status FROM application_submission_runs WHERE session_item_id = ?'
    ).get(interruptedSubmission.itemId) as { status: string };
    assert.equal(submission.status, 'uncertain');
    const submittedItem = getApplicationSession(interruptedSubmission.sessionId)?.items[0];
    assert.equal(submittedItem?.status, 'needs_user');
    assert.equal(getApplicationSession(interruptedBrowser.sessionId)?.items[0]?.status, 'paused');
    assert.equal(getApplicationSession(liveBrowser.sessionId)?.items[0]?.status, 'preparing');

    const recoveredBrowserSession = database.prepare(
      'SELECT state, instance_id AS instanceId, attention_type AS attentionType FROM browser_assistance_sessions WHERE application_id = ?'
    ).get(interruptedBrowser.applicationId) as { state: string; instanceId: string | null; attentionType: string | null };
    assert.deepEqual(recoveredBrowserSession, {
      state: 'interrupted',
      instanceId: null,
      attentionType: 'session_interrupted'
    });
    const stillLeasedBrowserSession = database.prepare(
      'SELECT state, instance_id AS instanceId FROM browser_assistance_sessions WHERE application_id = ?'
    ).get(liveBrowser.applicationId) as { state: string; instanceId: string | null };
    assert.equal(stillLeasedBrowserSession.state, 'running');
    assert.ok(stillLeasedBrowserSession.instanceId);

    process.stdout.write(
      'Application session recovery rehearsal passed: a fresh process quarantined an interrupted submission, recovered an expired managed-browser lease, preserved its queue checkpoint, and left a separate unexpired browser lease untouched. No retry or duplicate submission was issued.\\n'
    );
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    database.close();
    databaseKey?.fill(0);
    if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
    else process.env.MAXER_DATA_DIR = originalDataDirectory;
    if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
    else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv.includes('--simulate-crash')) {
  await simulateInterruptedSubmission();
} else if (process.argv.includes('--recover')) {
  await recoverAfterRestart();
} else {
  await rehearse();
}
