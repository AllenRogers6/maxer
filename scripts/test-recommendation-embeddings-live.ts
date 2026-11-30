import assert from 'node:assert/strict';
import { constants as fsConstants, accessSync, lstatSync, mkdtempSync, openSync, readSync, closeSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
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
  stopRecommendationEmbeddingServer
} from '../src/lib/server/recommendation-embeddings.js';

const runtimePath = process.env.MAXER_RECOMMENDATION_LIVE_RUNTIME?.trim();
const modelPath = process.env.MAXER_RECOMMENDATION_LIVE_MODEL?.trim();
if (!runtimePath || !modelPath) {
  throw new Error(
    'Set MAXER_RECOMMENDATION_LIVE_RUNTIME to an executable llama-server path and ' +
    'MAXER_RECOMMENDATION_LIVE_MODEL to an existing Nomic Embed Text v1.5 GGUF file.'
  );
}

const runtime = resolve(runtimePath);
const model = resolve(modelPath);
const runtimeInfo = lstatSync(runtime);
const modelInfo = lstatSync(model);
assert.equal(runtimeInfo.isFile(), true, 'llama-server must be a regular file');
assert.equal(runtimeInfo.isSymbolicLink(), false, 'llama-server must not be a symlink');
assert.equal(modelInfo.isFile(), true, 'the embedding model must be a regular file');
assert.equal(modelInfo.isSymbolicLink(), false, 'the embedding model must not be a symlink');
assert.match(model.split(/[\\/]/).at(-1) ?? '', /nomic.*embed.*text.*v?1[._-]?5.*\\.gguf$/i);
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

  const jobs = await embedRecommendationJobsBatch(1);
  assert.equal(jobs.embedded, 1, 'the real model must generate and persist one job embedding');
  const jobVector = database.prepare(
    'SELECT model_id AS modelId, dimensions, length(embedding) AS byteLength FROM recommendation_job_embeddings WHERE job_posting_id = ?'
  ).get(job.id) as { modelId: string; dimensions: number; byteLength: number } | undefined;
  assert.deepEqual(jobVector, {
    modelId: 'nomic-embed-text-v1.5:layernorm-matryoshka-v2',
    dimensions: 768,
    byteLength: 3072
  });

  const profile = await embedRecommendationProfile();
  assert.equal(profile.embedded, true, 'the real model must generate and persist the search-profile embedding');
  assert.match(profile.profileHash, /^[a-f0-9]{64}$/);
  const profileVector = database.prepare(
    'SELECT dimensions, length(embedding) AS byteLength FROM recommendation_profile_embeddings WHERE id = 1'
  ).get() as { dimensions: number; byteLength: number } | undefined;
  assert.deepEqual(profileVector, { dimensions: 768, byteLength: 3072 });

  process.stdout.write(
    'Live recommendation embedding smoke passed using the configured local llama.cpp executable and Nomic GGUF model.\\n'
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
