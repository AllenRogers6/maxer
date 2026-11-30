import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
  saveApplicationAdapter,
  updateApplicationSessionItemCheckpoint
} from '../src/lib/server/application-automation.js';
import { updateApplicationReview } from '../src/lib/server/application-preparation.js';
import { addConnectedAccount, listSupportedAccountPlatforms } from '../src/lib/server/connected-accounts.js';
import { createVault, unlockVault } from '../src/lib/server/vault.js';
import {
  getApplicationBrowserProcessIdForTest,
  recoverExpiredBrowserAssistanceSessions,
  startApplicationBrowserAssistance
} from '../src/lib/server/browser-assistance.js';
import { PlaywrightBrowserDriver, setBrowserDriverFactoryForTest } from '../src/lib/server/browser-driver.js';

const VAULT_PASSWORD = 'managed-browser-recovery-vault-password';

async function startManagedBrowserWorker(): Promise<void> {
  const applicationId = process.env.MAXER_BROWSER_RECOVERY_APPLICATION_ID;
  const accountId = process.env.MAXER_BROWSER_RECOVERY_ACCOUNT_ID;
  const password = process.env.MAXER_BROWSER_RECOVERY_VAULT_PASSWORD;
  if (!applicationId || !accountId || !password) {
    throw new Error('Managed-browser recovery worker identifiers are missing.');
  }
  process.env.MAXER_TEST_COMPONENT_HARNESS = '1';
  if (!await unlockVault(password)) {
    throw new Error('The browser recovery worker could not unlock its isolated vault.');
  }

  setBrowserDriverFactoryForTest(() => new PlaywrightBrowserDriver(async (request) => {
    if (new URL(request.url).hostname !== 'jobs.lever.co') return null;
    return {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: '<!doctype html><html><head><title>Recovery fixture</title></head><body><main><h1>Recovery application form</h1><form class="application-form"><label for="email">Email</label><input id="email" name="email" type="email"></form></main></body></html>'
    };
  }));

  await startApplicationBrowserAssistance(applicationId, accountId, true);
  const browserPid = getApplicationBrowserProcessIdForTest(applicationId);
  process.stdout.write('MANAGED_BROWSER_PROCESS_READY:' + browserPid + '\n');
  setInterval(() => undefined, 1_000);
}

async function recoverManagedBrowserAfterRestart(): Promise<void> {
  const database = getDatabase().sqlite;
  try {
    recoverExpiredBrowserAssistanceSessions();
    const sessions = database.prepare(
      'SELECT state, instance_id AS instanceId, attention_type AS attentionType FROM browser_assistance_sessions'
    ).all() as Array<{ state: string; instanceId: string | null; attentionType: string | null }>;
    assert.equal(sessions.length, 1);
    assert.deepEqual(sessions[0], {
      state: 'interrupted',
      instanceId: null,
      attentionType: 'session_interrupted'
    });
    const queue = database.prepare(
      'SELECT i.status AS itemStatus, i.last_error AS lastError, ' +
      'i.checkpoint_step AS checkpointStep, i.checkpoint_answer_hash AS checkpointAnswerHash, ' +
      's.status AS sessionStatus, s.pause_reason_code AS pauseReasonCode ' +
      'FROM application_session_items i JOIN application_sessions s ON s.id = i.session_id LIMIT 1'
    ).get() as {
      itemStatus: string; lastError: string; checkpointStep: number;
      checkpointAnswerHash: string; sessionStatus: string; pauseReasonCode: string;
    };
    assert.equal(queue.itemStatus, 'paused');
    assert.match(queue.lastError, /^Browser interrupted:/);
    assert.equal(queue.checkpointStep, 9);
    assert.equal(queue.checkpointAnswerHash, 'd'.repeat(64));
    assert.equal(queue.sessionStatus, 'paused');
    assert.equal(queue.pauseReasonCode, 'browser_interrupted');
    process.stdout.write('Fresh process recovered the expired managed Chromium lease and preserved the application checkpoint.\n');
  } finally {
    database.close();
  }
}

async function rehearseManagedBrowserRecovery(): Promise<void> {
  const originalDataDirectory = process.env.MAXER_DATA_DIR;
  const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
  const root = mkdtempSync(join(tmpdir(), 'maxer-managed-browser-recovery-'));
  process.env.MAXER_DATA_DIR = root;
  const databaseKey = getDatabaseEncryptionKey();
  if (databaseKey) process.env.MAXER_DATABASE_KEY = databaseKey.toString('hex');
  const database = getDatabase().sqlite;
  let browserWorker: ReturnType<typeof spawn> | null = null;
  let recoveryWorker: ReturnType<typeof spawn> | null = null;
  let browserPid: number | null = null;

  try {
    await createOwner('managed-browser-recovery-owner-password');
    await createVault(VAULT_PASSWORD);

    const job = addManualJob({
      title: 'Managed browser process recovery fixture',
      employerName: 'Synthetic Managed Browser Recovery Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.lever.co/maxer-managed-recovery/application',
      descriptionText: 'Synthetic local application used only to verify managed browser process recovery.'
    });
    const application = createApplication(job.id);
    updateApplicationReview(application.id, 'approve');
    const queue = createApplicationSession({
      applicationIds: [application.id],
      mode: 'prepare',
      maxConcurrency: 1,
      dailyQuota: 1
    });
    const item = claimNextApplicationSessionItem(queue.id);
    if (!item) throw new Error('The managed-browser recovery queue could not claim its application.');
    updateApplicationSessionItemCheckpoint(item.id, 9, 'd'.repeat(64));

    const platform = listSupportedAccountPlatforms().find((candidate) => candidate.id === 'lever');
    if (!platform) throw new Error('The managed-browser recovery rehearsal requires a seeded Lever platform.');
    const account = addConnectedAccount({
      platformId: platform.id,
      displayName: 'Synthetic managed-browser recovery account',
      status: 'connected'
    });
    const adapter = saveApplicationAdapter({
      platformId: 'lever',
      employerName: 'Synthetic Managed Browser Recovery Employer',
      host: 'jobs.lever.co',
      evidenceUrl: 'https://jobs.lever.co/maxer-managed-recovery/application',
      permissionNotes: 'Synthetic local browser recovery fixture; no real employer is contacted.',
      capabilities: ['open'],
      inheritPermissionDefaults: false,
      permissionConfirmed: true,
      maxDailySubmissions: 1,
      maxConcurrency: 1
    });
    assert.equal(adapter.permissionStatus, 'approved');
    assert.deepEqual(adapter.allowedCapabilities, ['open']);

    const script = fileURLToPath(new URL('./rehearse-managed-browser-recovery.ts', import.meta.url));
    const childEnv = {
      ...process.env,
      MAXER_DATA_DIR: root,
      MAXER_TEST_COMPONENT_HARNESS: '1',
      MAXER_BROWSER_RECOVERY_APPLICATION_ID: application.id,
      MAXER_BROWSER_RECOVERY_ACCOUNT_ID: account.id,
      MAXER_BROWSER_RECOVERY_VAULT_PASSWORD: VAULT_PASSWORD,
      ...(databaseKey ? { MAXER_DATABASE_KEY: databaseKey.toString('hex') } : {})
    };
    browserWorker = spawn(process.execPath, ['--import', 'tsx', script, '--browser-worker'], {
      cwd: process.cwd(),
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const runningBrowserWorker = browserWorker;
    let browserOutput = '';
    let browserError = '';
    const workerExit = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
      runningBrowserWorker.once('error', reject);
      runningBrowserWorker.once('exit', (code, signal) => resolve({ code, signal }));
    });
    const browserReady = new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Managed Chromium did not start within 90 seconds. ' + browserError)), 90_000);
      runningBrowserWorker.stdout?.setEncoding('utf8').on('data', (value: string) => {
        browserOutput += value;
        const match = browserOutput.match(/MANAGED_BROWSER_PROCESS_READY:(\d+)/);
        if (match) {
          clearTimeout(timeout);
          resolve(Number(match[1]));
        }
      });
      runningBrowserWorker.stderr?.setEncoding('utf8').on('data', (value: string) => { browserError += value; });
      runningBrowserWorker.once('exit', (code, signal) => {
        if (!browserOutput.includes('MANAGED_BROWSER_PROCESS_READY:')) {
          clearTimeout(timeout);
          reject(new Error(browserError || 'Managed-browser worker exited before launching Chromium (' + (signal ?? code) + ').'));
        }
      });
    });
    browserPid = await browserReady;
    assert.ok(Number.isSafeInteger(browserPid) && browserPid > 0);
    const startedLease = database.prepare(
      'SELECT state, lease_expires_at AS leaseExpiresAt FROM browser_assistance_sessions WHERE application_id = ?'
    ).get(application.id) as { state: string; leaseExpiresAt: string } | undefined;
    assert.equal(startedLease?.state, 'running');
    assert.ok(Date.parse(startedLease?.leaseExpiresAt ?? '') > Date.now());

    assert.equal(runningBrowserWorker.kill('SIGKILL'), true);
    const killedWorker = await workerExit;
    assert.equal(killedWorker.signal, 'SIGKILL');
    browserWorker = null;

    try {
      process.kill(browserPid, 'SIGKILL');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
    }
    const expiredAt = new Date(Date.now() - 1_000).toISOString();
    const expired = database.prepare(
      "UPDATE browser_assistance_sessions SET lease_expires_at = ?, heartbeat_at = ? WHERE application_id = ? AND state = 'running'"
    ).run(expiredAt, expiredAt, application.id).changes;
    assert.equal(expired, 1);

    recoveryWorker = spawn(process.execPath, ['--import', 'tsx', script, '--recover'], {
      cwd: process.cwd(),
      env: childEnv,
      stdio: ['ignore', 'pipe', 'pipe']
    });
    const runningRecoveryWorker = recoveryWorker;
    let recoveryOutput = '';
    let recoveryError = '';
    runningRecoveryWorker.stdout?.setEncoding('utf8').on('data', (value: string) => { recoveryOutput += value; });
    runningRecoveryWorker.stderr?.setEncoding('utf8').on('data', (value: string) => { recoveryError += value; });
    const recoveryExit = await new Promise<number | null>((resolve, reject) => {
      runningRecoveryWorker.once('error', reject);
      runningRecoveryWorker.once('exit', (code) => resolve(code));
    });
    assert.equal(recoveryExit, 0, recoveryError || recoveryOutput || 'Managed-browser recovery worker failed.');
    assert.match(recoveryOutput, /fresh process recovered the expired managed chromium lease/i);

    const session = database.prepare(
      'SELECT state, instance_id AS instanceId, attention_type AS attentionType FROM browser_assistance_sessions WHERE application_id = ?'
    ).get(application.id) as { state: string; instanceId: string | null; attentionType: string | null };
    assert.deepEqual(session, {
      state: 'interrupted',
      instanceId: null,
      attentionType: 'session_interrupted'
    });
    const recoveredQueue = getApplicationSession(queue.id);
    assert.equal(recoveredQueue?.items[0]?.status, 'paused');
    assert.equal(database.prepare('SELECT COUNT(*) AS count FROM application_submission_runs').get()?.count, 0);
    process.stdout.write('Managed browser crash recovery rehearsal passed: Maxer worker and Chromium were killed, and a fresh process quarantined the expired lease without losing its queue checkpoint.\n');
  } finally {
    if (browserWorker && browserWorker.exitCode === null && browserWorker.signalCode === null) browserWorker.kill('SIGKILL');
    if (browserPid) {
      try { process.kill(browserPid, 'SIGKILL'); } catch { /* The browser may already have exited. */ }
    }
    if (recoveryWorker && recoveryWorker.exitCode === null && recoveryWorker.signalCode === null) recoveryWorker.kill('SIGKILL');
    database.close();
    databaseKey?.fill(0);
    if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
    else process.env.MAXER_DATA_DIR = originalDataDirectory;
    if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
    else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
    rmSync(root, { recursive: true, force: true });
  }
}

if (process.argv.includes('--browser-worker')) {
  await startManagedBrowserWorker();
} else if (process.argv.includes('--recover')) {
  await recoverManagedBrowserAfterRestart();
} else {
  await rehearseManagedBrowserRecovery();
}
