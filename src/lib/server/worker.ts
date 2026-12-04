// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { randomUUID } from 'node:crypto';
import { ownerExists } from './auth.js';
import { getSearchSuggestions, rescoreStaleJobMatches, runSearch, geocodeStoredJobLocationsBatch } from './jobs.js';
import { getDatabase } from './db/index.js';
import { runJobAvailabilityChecks } from './job-availability.js';
import { refreshEmployerBoardDirectory } from './employer-board-refresh.js';
import { syncConfiguredJobAlertMailboxes } from './job-alert-mailbox.js';
import { claimDueSourceCrawl, completeSourceCrawl, heartbeatSourceCrawl, heartbeatWorker, getSearchSchedule, releaseSourceCrawlClaim } from './scheduler.js';
import { claimDistributedSourceLease, heartbeatDistributedSourceLease, isClusterManaged, refreshClusterMembership, releaseDistributedSourceLease, type DistributedSourceLease } from './cluster.js';
import { sendPendingEmailNotifications } from './notifications.js';
import { claimRecommendationTask, completeRecommendationTask, enqueueRecommendationTask, failRecommendationTask, assessJobQualityBatch, syncOnetDatabase, trainRecommendationRankingModel } from './recommendation-platform.js';
import { embedRecommendationJobsBatch, embedRecommendationProfile, getRecommendationEmbeddingStatus } from './recommendation-embeddings.js';
import { refreshNationalLaborMarketData } from './labor-market.js';
import { dispatchProgressReminder } from './gamification.js';
import { dispatchApplicationFollowUpReminders } from './application-workflow.js';
import { dispatchComingUpReminders } from './coming-up.js';
import { installProcessDiagnostics, recordException } from './diagnostics.js';
import { processQueuedApplicationResumePrewarms } from './application-auto-apply.js';
import { WorkerTaskDrain } from './worker-task-drain.js';

installProcessDiagnostics('worker');

function logWorkerFailure(event: string, error: unknown, details: Record<string, string | number | boolean> = {}): void {
  recordException(error, { scope: 'worker', event, details });
}

const workerId = randomUUID();
const startedAt = new Date().toISOString();
const POLL_INTERVAL_MS = 5000;
const CRAWL_LEASE_HEARTBEAT_MS = 45000;
const MAX_CONCURRENT_CRAWLS = Math.max(1, Math.min(8, Number.parseInt(process.env.MAXER_SOURCE_WORKER_CONCURRENCY ?? '2', 10) || 2));
const backgroundTaskDrain = new WorkerTaskDrain();
let stopping = false;
let activeCrawls = 0;
let recommendationBusy = false;
let lastNotificationEmailCheck = 0;
let lastAvailabilityCheck = 0;
let availabilityCheckBusy = false;
let geocodeBusy = false;
let lastGeocodeCheck = 0;
let lastEmployerDirectoryRefresh = Date.now();
let employerDirectoryRefreshBusy = false;
let lastMailboxSync = 0;
let mailboxSyncBusy = false;
let lastLaborMarketRefreshCheck = 0;
let laborMarketRefreshBusy = false;
let lastProgressReminderCheck = 0;
let resumePrewarmBusy = false;
let lastResumePrewarmCheck = 0;

function waitForPollOrStop(): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.off('SIGINT', finish);
      process.off('SIGTERM', finish);
      resolve();
    };
    timer = setTimeout(finish, POLL_INTERVAL_MS);
    process.once('SIGINT', finish);
    process.once('SIGTERM', finish);
  });
}

function enqueuePostSearchTasks(resultCount: number): void {
  if (resultCount <= 0) return;
  const batchKey = new Date().toISOString().slice(0, 16);
  enqueueRecommendationTask('quality_batch', 'quality-batch:search:' + batchKey, {}, 2, 1000);
  enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:search:' + batchKey, {}, 2, 1000);
  const semantic = getRecommendationEmbeddingStatus();
  if (semantic.enabled && semantic.modelInstalled && semantic.runtimeInstalled) {
    enqueueRecommendationTask('job_embedding_batch', 'job-embedding-search:' + batchKey, {}, 2, 1000);
    enqueueRecommendationTask('profile_embedding', 'profile-embedding-search:' + batchKey, {}, 2, 1000);
  }
}

async function runCrawl(task: NonNullable<ReturnType<typeof claimDueSourceCrawl>>): Promise<void> {
  let distributedLease: DistributedSourceLease | null = null;
  let distributedLeaseValid = true;
  let leaseHeartbeat: ReturnType<typeof setInterval> | null = null;
  try {
    if (isClusterManaged()) {
      distributedLease = await claimDistributedSourceLease(task.sourceKind, task.identifier, workerId);
      if (!distributedLease) {
        releaseSourceCrawlClaim(task, workerId);
        return;
      }
    }

    leaseHeartbeat = setInterval(() => {
      try {
        heartbeatSourceCrawl(task, workerId);
      } catch (error) {
        logWorkerFailure('worker.source_lease.heartbeat_failed', error, { sourceKind: task.sourceKind });
      }
      if (distributedLease) {
        backgroundTaskDrain.track(heartbeatDistributedSourceLease(distributedLease).then((valid) => {
          if (!valid) {
            distributedLeaseValid = false;
            logWorkerFailure('worker.distributed_lease.lost', new Error('Distributed source lease ownership was lost.'), { sourceKind: task.sourceKind });
          }
          return valid;
        }).catch((error) => {
          distributedLeaseValid = false;
          logWorkerFailure('worker.distributed_lease.heartbeat_failed', error, { sourceKind: task.sourceKind });
        }));
      }
    }, CRAWL_LEASE_HEARTBEAT_MS);

    try {
      const activeDistributedLease = distributedLease;
      const result = await runSearch({
        sourceIds: [task.sourceId],
        assertSourceLease: activeDistributedLease
          ? () => heartbeatDistributedSourceLease(activeDistributedLease)
          : undefined
      });
      if (!distributedLeaseValid) throw new Error('Distributed source lease was lost during the crawl.');
      const sourceResult = result.sourceResults.find((item) => item.sourceId === task.sourceId);
      if (!sourceResult || sourceResult.status === 'failed') {
        throw new Error(sourceResult?.error ?? 'Source was not included in the crawl result.');
      }
      completeSourceCrawl(task, workerId, {
        success: true,
        jobsReturned: sourceResult.jobsReturned,
        jobsRelevant: Math.max(0, sourceResult.jobsParsed - sourceResult.jobsExcluded)
      });
      enqueuePostSearchTasks(result.resultCount);
    } catch (error) {
      logWorkerFailure('worker.source_crawl.failed', error, { sourceKind: task.sourceKind });
      completeSourceCrawl(task, workerId, {
        success: false,
        jobsReturned: 0,
        error: error instanceof Error ? error.message : 'Source crawl failed.'
      });
    }
  } finally {
    if (leaseHeartbeat) clearInterval(leaseHeartbeat);
    try {
      if (distributedLease) await releaseDistributedSourceLease(distributedLease);
    } finally {
      activeCrawls = Math.max(0, activeCrawls - 1);
    }
  }
}

async function poll(): Promise<void> {
  if (stopping || !ownerExists()) return;
  heartbeatWorker(workerId, startedAt);
  if (isClusterManaged()) await refreshClusterMembership();
  if (stopping) return;
  if (Date.now() - lastNotificationEmailCheck >= 60000) {
    lastNotificationEmailCheck = Date.now();
    await sendPendingEmailNotifications().catch((error) => {
      logWorkerFailure('worker.email_notifications.failed', error);
      return { sent: 0, configured: false };
    });
    if (stopping) return;
  }
  if (!geocodeBusy && Date.now() - lastGeocodeCheck >= 60000) {
    lastGeocodeCheck = Date.now();
    geocodeBusy = true;
    try {
      geocodeStoredJobLocationsBatch(250);
    } catch (error) {
      logWorkerFailure('worker.geocode_batch.failed', error);
    } finally {
      geocodeBusy = false;
    }
  }
  if (!availabilityCheckBusy && Date.now() - lastAvailabilityCheck >= 15 * 60 * 1000) {
    lastAvailabilityCheck = Date.now();
    availabilityCheckBusy = true;
    backgroundTaskDrain.track(runJobAvailabilityChecks(8).catch((error) => {
      logWorkerFailure('worker.availability_checks.failed', error);
      return { checked: 0, active: 0, closed: 0, unknown: 0 };
    }).finally(() => { availabilityCheckBusy = false; }));
  }
  if (!mailboxSyncBusy && Date.now() - lastMailboxSync >= 5 * 60 * 1000) {
    lastMailboxSync = Date.now();
    mailboxSyncBusy = true;
    backgroundTaskDrain.track(syncConfiguredJobAlertMailboxes(20).catch((error) => {
      logWorkerFailure('worker.mailbox_sync.failed', error);
      return { configured: 0, checked: 0, imported: 0, failed: 0 };
    }).finally(() => { mailboxSyncBusy = false; }));
  }
  if (!employerDirectoryRefreshBusy && Date.now() - lastEmployerDirectoryRefresh >= 30 * 60 * 1000) {
    lastEmployerDirectoryRefresh = Date.now();
    employerDirectoryRefreshBusy = true;
    backgroundTaskDrain.track(refreshEmployerBoardDirectory(20).catch((error) => {
      logWorkerFailure('worker.employer_directory_refresh.failed', error);
      return { checked: 0, live: 0, empty: 0, failed: 0 };
    }).finally(() => { employerDirectoryRefreshBusy = false; }));
  }
  if (!laborMarketRefreshBusy && Date.now() - lastLaborMarketRefreshCheck >= 60000) {
    lastLaborMarketRefreshCheck = Date.now();
    laborMarketRefreshBusy = true;
    backgroundTaskDrain.track(refreshNationalLaborMarketData().catch((error) => {
      logWorkerFailure('worker.labor_market_refresh.failed', error);
      return null;
    }).finally(() => { laborMarketRefreshBusy = false; }));
  }
  if (Date.now() - lastProgressReminderCheck >= 60000) {
    lastProgressReminderCheck = Date.now();
    try {
      dispatchProgressReminder();
    } catch (error) {
      logWorkerFailure('worker.progress_reminder.failed', error);
    }
    try {
      dispatchApplicationFollowUpReminders();
    } catch (error) {
      logWorkerFailure('worker.application_follow_up_reminder.failed', error);
    }
    try {
      dispatchComingUpReminders();
    } catch (error) {
      logWorkerFailure('worker.coming_up_reminder.failed', error);
    }
  }
  if (!resumePrewarmBusy && Date.now() - lastResumePrewarmCheck >= 15000) {
    lastResumePrewarmCheck = Date.now();
    resumePrewarmBusy = true;
    try {
      processQueuedApplicationResumePrewarms(workerId, 2);
    } catch (error) {
      logWorkerFailure('worker.application_resume_prewarm.failed', error);
    } finally {
      resumePrewarmBusy = false;
    }
  }
  if (recommendationBusy) return;
  if (getSearchSchedule().enabled) {
    while (activeCrawls < MAX_CONCURRENT_CRAWLS) {
      const crawlTask = claimDueSourceCrawl(workerId);
      if (!crawlTask) break;
      activeCrawls++;
      backgroundTaskDrain.track(runCrawl(crawlTask).catch((error) => {
        logWorkerFailure('worker.source_crawl.unhandled', error, { sourceKind: crawlTask.sourceKind });
      }));
    }
  }
  if (activeCrawls > 0) return;
  const recommendationTask = claimRecommendationTask(workerId);
  if (recommendationTask) {
    recommendationBusy = true;
    try {
      switch (recommendationTask.taskType) {
        case 'onet_sync':
          await syncOnetDatabase();
          break;
        case 'quality_batch': {
          const result = assessJobQualityBatch(250);
          if (result.scanned === 250) enqueueRecommendationTask('quality_batch', 'quality-batch:continuation:' + randomUUID(), {}, 1, 1000);
          break;
        }
        case 'job_embedding_batch': {
          const status = getRecommendationEmbeddingStatus();
          if (status.enabled && status.runtimeInstalled && status.modelInstalled) {
            const result = await embedRecommendationJobsBatch(16);
            if (result.remaining > 0) enqueueRecommendationTask('job_embedding_batch', 'job-embedding-batch:continuation:' + randomUUID(), {}, 1, 1000);
          }
          break;
        }
        case 'profile_embedding': {
          const status = getRecommendationEmbeddingStatus();
          if (status.enabled && status.runtimeInstalled && status.modelInstalled) await embedRecommendationProfile();
          break;
        }
        case 'recommendation_precompute': {
          const rescored = rescoreStaleJobMatches(50);
          if (rescored === 50) {
            enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:rescore:' + randomUUID(), {}, 1, 1000);
          } else {
            getSearchSuggestions({ allowCompute: true });
          }
          break;
        }
        case 'model_training':
          trainRecommendationRankingModel();
          break;
      }
      completeRecommendationTask(recommendationTask.id, workerId);
    } catch (error) {
      logWorkerFailure('worker.recommendation_task.failed', error, { taskType: recommendationTask.taskType });
      failRecommendationTask(recommendationTask, workerId, error);
    } finally {
      recommendationBusy = false;
    }
    return;
  }
}

async function main(): Promise<void> {
  getDatabase();
  lastLaborMarketRefreshCheck = Date.now();
  laborMarketRefreshBusy = true;
  backgroundTaskDrain.track(refreshNationalLaborMarketData().catch((error) => {
    logWorkerFailure('worker.labor_market_refresh.failed', error);
    return null;
  }).finally(() => { laborMarketRefreshBusy = false; }));
  if (isClusterManaged()) await refreshClusterMembership(true);
  if (ownerExists() && process.env.MAXER_SKIP_STARTUP_RECOMMENDATION_BOOTSTRAP !== '1') {
    heartbeatWorker(workerId, startedAt);
    const client = getDatabase().sqlite;
    const onetCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupations').get() as { count: number }).count;
    const careerInterestCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_career_interests').get() as { count: number }).count;
    const careerTaskCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_tasks').get() as { count: number }).count;
    const careerWorkValueCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_work_values').get() as { count: number }).count;
    const careerJobZoneCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_job_zones').get() as { count: number }).count;
    const transferableSkillCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_transferable_skills').get() as { count: number }).count;
    const softwareSkillCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupation_software_skills').get() as { count: number }).count;
    const qualityCount = (client.prepare('SELECT COUNT(*) AS count FROM recommendation_job_quality').get() as { count: number }).count;
    const jobCount = (client.prepare('SELECT COUNT(*) AS count FROM job_postings').get() as { count: number }).count;
    if (onetCount < 800 || careerInterestCount < 4000 || careerTaskCount < 15000 || careerWorkValueCount < 4000 || careerJobZoneCount < 800 || transferableSkillCount < 15000 || softwareSkillCount < 20000) enqueueRecommendationTask('onet_sync', 'onet-sync:31.0-zones+transferable+software+30.2-work-values:career-data', {}, 5);
    if (qualityCount < jobCount) enqueueRecommendationTask('quality_batch', 'quality-bootstrap:' + new Date().toISOString().slice(0,10), {}, 3);
    const semantic = getRecommendationEmbeddingStatus();
    if (semantic.enabled && semantic.modelInstalled && semantic.runtimeInstalled) {
      enqueueRecommendationTask('job_embedding_batch', 'job-embedding-bootstrap:' + new Date().toISOString().slice(0,10), {}, 2);
      enqueueRecommendationTask('profile_embedding', 'profile-embedding-bootstrap:' + new Date().toISOString().slice(0,10), {}, 3);
    }
    enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:worker-start:' + new Date().toISOString().slice(0,10), {}, 1);
  }
  process.stdout.write('Maxer recommendation and tiered source-crawl worker started.\n');
  // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- signal handlers set stopping asynchronously.
  while (!stopping) {
    await poll();
    if (!stopping) await waitForPollOrStop();
  }
  await backgroundTaskDrain.drain();
  process.stdout.write('Maxer recommendation and tiered source-crawl worker stopped.\n');
}

process.once('SIGINT', () => { stopping = true; });
process.once('SIGTERM', () => { stopping = true; });

main().catch((error) => {
  logWorkerFailure('worker.startup_or_poll.unrecoverable', error);
  process.stderr.write('Maxer worker stopped after an unrecoverable error. Diagnostic details were saved locally.\n');
  process.exitCode = 1;
});
