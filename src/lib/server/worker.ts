import { randomUUID } from 'node:crypto';
import { ownerExists } from './auth.js';
import { runSearch } from './jobs.js';
import { getDatabase } from './db/index.js';
import { claimDueTask, completeTask, failTask, heartbeatWorker } from './scheduler.js';
import { sendPendingEmailNotifications } from './notifications.js';

const workerId = randomUUID();
const startedAt = new Date().toISOString();
const POLL_INTERVAL_MS = 5000;
let stopping = false;
let busy = false;
let lastNotificationEmailCheck = 0;

function wait(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function poll(): Promise<void> {
  if (!ownerExists()) return;
  heartbeatWorker(workerId, startedAt);
  if (Date.now() - lastNotificationEmailCheck >= 60000) {
    lastNotificationEmailCheck = Date.now();
    await sendPendingEmailNotifications().catch(() => ({ sent: 0, configured: false }));
  }
  if (busy) return;
  const task = claimDueTask(workerId);
  if (!task) return;
  busy = true;
  try {
    const result = await runSearch();
    if (result.status === 'failed') {
      failTask(task, workerId, new Error('All ' + result.errorCount + ' configured job source(s) failed.'));
    } else {
      completeTask(task, workerId);
    }
  } catch (error) {
    failTask(task, workerId, error);
  } finally {
    busy = false;
  }
}

async function main(): Promise<void> {
  getDatabase();
  if (ownerExists()) heartbeatWorker(workerId, startedAt);
  process.stdout.write('Maxer scheduled-search worker started.\n');
  while (!stopping) {
    await poll();
    await wait(POLL_INTERVAL_MS);
  }
  process.stdout.write('Maxer scheduled-search worker stopped.\n');
}

process.once('SIGINT', () => { stopping = true; });
process.once('SIGTERM', () => { stopping = true; });

main().catch(() => {
  process.stderr.write('Maxer worker stopped after an unrecoverable error.\n');
  process.exitCode = 1;
});
