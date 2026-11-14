import { randomUUID } from 'node:crypto';
import { ownerExists } from './auth.js';
import { getSearchSuggestions, runSearch } from './jobs.js';
import { getDatabase } from './db/index.js';
import { claimDueTask, completeTask, failTask, heartbeatWorker } from './scheduler.js';
import { sendPendingEmailNotifications } from './notifications.js';
import { claimRecommendationTask, completeRecommendationTask, enqueueRecommendationTask, failRecommendationTask, assessJobQualityBatch, syncOnetDatabase, trainRecommendationRankingModel } from './recommendation-platform.js';
import { embedRecommendationJobsBatch, embedRecommendationProfile, getRecommendationEmbeddingStatus } from './recommendation-embeddings.js';

const workerId = randomUUID();
const startedAt = new Date().toISOString();
const POLL_INTERVAL_MS = 5000;
let stopping = false;
let busy = false;
let lastNotificationEmailCheck = 0;
let recommendationTasksSinceSearch = 0;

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
  if (recommendationTasksSinceSearch >= 3) {
    const prioritySearchTask = claimDueTask(workerId);
    if (prioritySearchTask) {
      busy = true;
      try {
        const result = await runSearch();
        if (result.status !== 'failed' && result.resultCount > 0) {
          const batchKey = new Date().toISOString().slice(0, 16);
          enqueueRecommendationTask('quality_batch', 'quality-batch:search:' + batchKey, {}, 2, 1000);
          enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:search:' + batchKey, {}, 2, 1000);
          const semantic = getRecommendationEmbeddingStatus();
          if (semantic.enabled && semantic.modelInstalled && semantic.runtimeInstalled) {
            enqueueRecommendationTask('job_embedding_batch', 'job-embedding-search:' + batchKey, {}, 2, 1000);
            enqueueRecommendationTask('profile_embedding', 'profile-embedding-search:' + batchKey, {}, 2, 1000);
          }
        }
        if (result.status === 'failed') failTask(prioritySearchTask, workerId, new Error('All ' + result.errorCount + ' configured job source(s) failed.'));
        else completeTask(prioritySearchTask, workerId);
      } catch (error) {
        failTask(prioritySearchTask, workerId, error);
      } finally {
        busy = false;
        recommendationTasksSinceSearch = 0;
      }
      return;
    }
  }
  const recommendationTask = claimRecommendationTask(workerId);
  if (recommendationTask) {
    recommendationTasksSinceSearch += 1;
    busy = true;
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
        case 'recommendation_precompute':
          getSearchSuggestions();
          break;
        case 'model_training':
          trainRecommendationRankingModel();
          break;
      }
      completeRecommendationTask(recommendationTask.id, workerId);
    } catch (error) {
      failRecommendationTask(recommendationTask, workerId, error);
    } finally {
      busy = false;
    }
    return;
  }
  const task = claimDueTask(workerId);
  if (!task) return;
  busy = true;
  try {
    const result = await runSearch();
    if (result.status !== 'failed' && result.resultCount > 0) {
      const batchKey = new Date().toISOString().slice(0, 16);
      enqueueRecommendationTask('quality_batch', 'quality-batch:search:' + batchKey, {}, 2, 1000);
      enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:search:' + batchKey, {}, 2, 1000);
      const semantic = getRecommendationEmbeddingStatus();
      if (semantic.enabled && semantic.modelInstalled && semantic.runtimeInstalled) {
        enqueueRecommendationTask('job_embedding_batch', 'job-embedding-search:' + batchKey, {}, 2, 1000);
        enqueueRecommendationTask('profile_embedding', 'profile-embedding-search:' + batchKey, {}, 2, 1000);
      }
    }
    if (result.status === 'failed') {
      failTask(task, workerId, new Error('All ' + result.errorCount + ' configured job source(s) failed.'));
    } else {
      completeTask(task, workerId);
    }
  } catch (error) {
    failTask(task, workerId, error);
  } finally {
    busy = false;
    recommendationTasksSinceSearch = 0;
  }
}

async function main(): Promise<void> {
  getDatabase();
  if (ownerExists()) {
    heartbeatWorker(workerId, startedAt);
    const client = getDatabase().sqlite;
    const onetCount = (client.prepare('SELECT COUNT(*) AS count FROM onet_occupations').get() as { count: number }).count;
    const qualityCount = (client.prepare('SELECT COUNT(*) AS count FROM recommendation_job_quality').get() as { count: number }).count;
    const jobCount = (client.prepare('SELECT COUNT(*) AS count FROM job_postings').get() as { count: number }).count;
    if (onetCount < 800) enqueueRecommendationTask('onet_sync', 'onet-sync:31.0', {}, 5);
    if (qualityCount < jobCount) enqueueRecommendationTask('quality_batch', 'quality-bootstrap:' + new Date().toISOString().slice(0,10), {}, 3);
    const semantic = getRecommendationEmbeddingStatus();
    if (semantic.enabled && semantic.modelInstalled && semantic.runtimeInstalled) {
      enqueueRecommendationTask('job_embedding_batch', 'job-embedding-bootstrap:' + new Date().toISOString().slice(0,10), {}, 2);
      enqueueRecommendationTask('profile_embedding', 'profile-embedding-bootstrap:' + new Date().toISOString().slice(0,10), {}, 3);
    }
    enqueueRecommendationTask('recommendation_precompute', 'recommendation-precompute:worker-start:' + new Date().toISOString().slice(0,10), {}, 1);
  }
  process.stdout.write('Maxer recommendation and scheduled-search worker started.\n');
  while (!stopping) {
    await poll();
    await wait(POLL_INTERVAL_MS);
  }
  process.stdout.write('Maxer recommendation and scheduled-search worker stopped.\n');
}

process.once('SIGINT', () => { stopping = true; });
process.once('SIGTERM', () => { stopping = true; });

main().catch(() => {
  process.stderr.write('Maxer worker stopped after an unrecoverable error.\n');
  process.exitCode = 1;
});
