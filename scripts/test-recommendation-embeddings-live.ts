import assert from 'node:assert/strict';
import { constants as fsConstants, accessSync, lstatSync, mkdtempSync, realpathSync, openSync, readSync, closeSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { addManualJob } from '../src/lib/server/jobs.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import {
  getLocalAiRuntimePath,
  getLocalAiSettings,
  getRecommendationEmbeddingModelPath
} from '../src/lib/server/local-ai.js';
import {
  embedRecommendationJobsBatch,
  embedRecommendationProfile,
  getSemanticRecommendationCandidates,
  stopRecommendationEmbeddingServer
} from '../src/lib/server/recommendation-embeddings.js';

// Prefer the exact runtime and Nomic model already configured in Maxer. Explicit
// environment overrides are useful for CI or an alternate local installation.
const runtimeOverride = process.env.MAXER_RECOMMENDATION_LIVE_RUNTIME?.trim();
const modelOverride = process.env.MAXER_RECOMMENDATION_LIVE_MODEL?.trim();
const configuredRuntime = runtimeOverride ? null : getLocalAiRuntimePath();
const configuredModel = modelOverride ? null : getRecommendationEmbeddingModelPath();
const runtimePath = runtimeOverride || configuredRuntime;
const modelPath = modelOverride || configuredModel;
if (!runtimePath || !modelPath) {
  throw new Error(
    'Install llama.cpp and Nomic Embed Text v1.5 in Maxer Local AI Settings, or set ' +
    'MAXER_RECOMMENDATION_LIVE_RUNTIME and MAXER_RECOMMENDATION_LIVE_MODEL to their file paths.'
  );
}

const requestedRuntime = resolve(runtimePath);
const requestedModel = resolve(modelPath);
// Resolve user-configured symlinks before checking/opening the executable and GGUF.
// This keeps the checks strict while supporting common package-manager/model links.
const runtime = realpathSync(requestedRuntime);
const model = realpathSync(requestedModel);
const runtimeInfo = lstatSync(runtime);
const modelInfo = lstatSync(model);
assert.equal(runtimeInfo.isFile(), true, 'llama-server must resolve to a regular file');
assert.equal(modelInfo.isFile(), true, 'the embedding model must resolve to a regular file');
assert.match(basename(requestedModel), /nomic.*embed.*text.*v?1[._-]?5.*\.gguf$/i);
assert.ok(modelInfo.size >= 1_048_576 && modelInfo.size <= 24 * 1024 ** 3);
accessSync(runtime, fsConstants.X_OK);

const descriptor = openSync(model, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
try {
  const magic = Buffer.alloc(4);
  assert.equal(readSync(descriptor, magic, 0, magic.length, 0), 4);
  assert.equal(magic.toString('ascii'), 'GGUF', 'the configured model must have a GGUF header');
} finally {
  closeSync(descriptor);
}

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalModelsDirectory = process.env.MAXER_LOCAL_MODELS_DIR;
const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'maxer-live-embeddings-'));
let database: ReturnType<typeof getDatabase>['sqlite'] | null = null;

try {
  process.env.MAXER_DATA_DIR = temporaryDirectory;
  process.env.MAXER_LOCAL_MODELS_DIR = dirname(model);
  delete process.env.MAXER_DATABASE_KEY;

  database = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  database.prepare(
    'INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)'
  ).run(timestamp, timestamp);
  getLocalAiSettings();
  database.prepare(
    'UPDATE local_ai_settings SET runtime_path = ?, updated_at = ? WHERE id = 1'
  ).run(runtime, timestamp);

  assert.equal(getLocalAiRuntimePath(), runtime, 'Maxer must resolve the selected llama-server executable');
  assert.equal(getRecommendationEmbeddingModelPath(), model, 'Maxer must resolve the selected Nomic GGUF model');

  database.prepare(
    "UPDATE preferences SET search_query = ?, target_titles_json = ?, recommendation_semantic_enabled = 1, recommendation_embedding_dimensions = 768, updated_at = ? WHERE id = 1"
  ).run(
    'customer support technical troubleshooting software systems',
    JSON.stringify(['Support Engineer', 'Technical Support Specialist']),
    new Date().toISOString()
  );

  const job = addManualJob({
    title: 'Live embedding smoke Support Engineer',
    employerName: 'Maxer Live Embedding Fixture',
    locationText: 'Remote · US',
    url: 'https://live-embedding-smoke.example.test/support',
    descriptionText: 'Troubleshoot software systems, investigate customer issues, document technical resolutions, and support users.'
  });
  const unrelatedJob = addManualJob({
    title: 'Live embedding smoke Astrophysics Researcher',
    employerName: 'Maxer Live Embedding Fixture',
    locationText: 'On-site · US',
    url: 'https://live-embedding-smoke.example.test/astrophysics',
    descriptionText: 'Develop numerical models of stellar evolution, analyze telescope observations, simulate gravitational systems, and publish astrophysics research.'
  });

  const jobs = await embedRecommendationJobsBatch(2);
  assert.equal(jobs.embedded, 2, 'the real model must generate and persist both job embeddings');
  const jobVectors = database.prepare(
    'SELECT job_posting_id AS jobId, model_id AS modelId, dimensions, length(embedding) AS byteLength FROM recommendation_job_embeddings WHERE job_posting_id IN (?, ?) ORDER BY job_posting_id'
  ).all(job.id, unrelatedJob.id) as Array<{ jobId: string; modelId: string; dimensions: number; byteLength: number }>;
  assert.equal(jobVectors.length, 2);
  for (const vector of jobVectors) {
    assert.equal(vector.modelId, 'nomic-embed-text-v1.5:layernorm-matryoshka-v2');
    assert.equal(vector.dimensions, 768);
    assert.equal(vector.byteLength, 3072);
  }
  const repeatedBatch = await embedRecommendationJobsBatch(2);
  assert.equal(repeatedBatch.embedded, 0, 'unchanged real-model embeddings must be idempotent');

  database.prepare(
    "UPDATE preferences SET recommendation_semantic_enabled = 1 WHERE id = 1"
  ).run();

  const profile = await embedRecommendationProfile();
  assert.equal(profile.embedded, true, 'the real model must generate and persist the search-profile embedding');
  assert.match(profile.profileHash, /^[a-f0-9]{64}$/);
  const profileVector = database.prepare(
    'SELECT dimensions, length(embedding) AS byteLength FROM recommendation_profile_embeddings WHERE id = 1'
  ).get() as { dimensions: number; byteLength: number } | undefined;
  assert.deepEqual(profileVector, { dimensions: 768, byteLength: 3072 });

  const ranked = getSemanticRecommendationCandidates(20);
  const relevantIndex = ranked.findIndex((candidate) => candidate.id === job.id);
  const unrelatedIndex = ranked.findIndex((candidate) => candidate.id === unrelatedJob.id);
  assert.notEqual(relevantIndex, -1, 'the live model must retrieve the profile-relevant support job');
  assert.ok(
    unrelatedIndex === -1 || relevantIndex < unrelatedIndex,
    'the live model must rank the support job above the unrelated astrophysics job'
  );

  process.stdout.write(
    'Live recommendation embedding smoke passed: the configured llama.cpp runtime generated job and profile vectors, persisted 768-dimensional embeddings, preserved idempotency, and ranked the relevant synthetic job ahead of the unrelated fixture.\\n'
  );
} finally {
  stopRecommendationEmbeddingServer();
  database?.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalModelsDirectory === undefined) delete process.env.MAXER_LOCAL_MODELS_DIR;
  else process.env.MAXER_LOCAL_MODELS_DIR = originalModelsDirectory;
  if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
  rmSync(temporaryDirectory, { recursive: true, force: true });
}
