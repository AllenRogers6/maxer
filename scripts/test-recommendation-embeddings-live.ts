import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  constants as fsConstants, accessSync, lstatSync, mkdtempSync, realpathSync,
  openSync, readSync, closeSync, rmSync
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { addManualJob } from '../src/lib/server/jobs.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import {
  getLocalAiSettings,
  getLocalAiRuntimePath,
  getRecommendationEmbeddingModelPath,
  discoverLocalAiFiles
} from '../src/lib/server/local-ai.js';
import {
  embedRecommendationJobsBatch,
  embedRecommendationProfile,
  getSemanticRecommendationCandidates,
  stopRecommendationEmbeddingServer
} from '../src/lib/server/recommendation-embeddings.js';

const CHILD_ARGUMENT = '--isolated-child';

function validateRuntimeAndModel(runtimeValue: string, modelValue: string): { runtime: string; model: string } {
  const requestedRuntime = resolve(runtimeValue);
  const requestedModel = resolve(modelValue);
  // Resolve configured package-manager symlinks, then validate and open the real files.
  const runtime = realpathSync(requestedRuntime);
  const model = realpathSync(requestedModel);
  const runtimeInfo = lstatSync(runtime);
  const modelInfo = lstatSync(model);
  assert.equal(runtimeInfo.isFile(), true, 'llama-server must resolve to a regular executable file');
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
  return { runtime, model };
}

async function runIsolatedSmoke(runtime: string, model: string): Promise<void> {
  const database = getDatabase().sqlite;
  try {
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
      'Live recommendation embedding smoke passed: the configured llama.cpp runtime generated job and profile vectors, persisted 768-dimensional embeddings, preserved idempotency, and ranked the relevant synthetic job ahead of the unrelated fixture.\n'
    );
  } finally {
    stopRecommendationEmbeddingServer();
    database.close();
  }
}

function runParent(): void {
  const runtimeOverride = process.env.MAXER_RECOMMENDATION_LIVE_RUNTIME?.trim();
  const modelOverride = process.env.MAXER_RECOMMENDATION_LIVE_MODEL?.trim();
  let runtimePath: string | null = runtimeOverride || null;
  let modelPath: string | null = modelOverride || null;
  let configurationReadError: unknown;

  // Explicit paths are sufficient for a live smoke run. Do not touch the user's
  // real database when both are supplied; the isolated child owns all test writes.
  if (!runtimePath || !modelPath) {
    let configurationDatabase: ReturnType<typeof getDatabase>['sqlite'] | null = null;
    try {
      configurationDatabase = getDatabase().sqlite;
      // Avoid getLocalAiRuntimePath() when the settings row is absent: its
      // get-or-create helper would otherwise mutate the user's real workspace.
      const hasLocalAiSettings = Boolean(configurationDatabase.prepare(
        'SELECT 1 FROM local_ai_settings WHERE id = 1'
      ).get());
      if (!runtimePath && hasLocalAiSettings) runtimePath = getLocalAiRuntimePath();
      if (!modelPath) modelPath = getRecommendationEmbeddingModelPath();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/encrypted|database key|MAXER_DATABASE_KEY|could not be opened/i.test(message)) throw error;
      configurationReadError = error;
    } finally {
      // Release the read-only configuration connection before the potentially long
      // model run. The child opens only its own isolated data directory.
      configurationDatabase?.close();
    }
  }

  if (!runtimePath || !modelPath) {
    // An encrypted workspace may be opened only through Electron's OS-backed key
    // storage. Discover installed files without trying to bypass or export that key.
    const discovered = discoverLocalAiFiles();
    runtimePath ||= discovered.runtimes[0]?.path ?? null;
    modelPath ||= discovered.models.find((item) =>
      /nomic.*embed.*text.*v?1[._-]?5/i.test(item.filename)
    )?.path ?? null;
  }

  if (!runtimePath || !modelPath) {
    const databaseNote = configurationReadError
      ? ' The saved Local AI settings could not be read because the workspace database is encrypted outside Electron.'
      : '';
    throw new Error(
      databaseNote + 'Install llama.cpp and Nomic Embed Text v1.5 in Maxer Local AI Settings, ' +
      'or set both MAXER_RECOMMENDATION_LIVE_RUNTIME and MAXER_RECOMMENDATION_LIVE_MODEL ' +
      'to the already-installed file paths. The smoke test does not need your database encryption key.'
    );
  }
  const { runtime, model } = validateRuntimeAndModel(runtimePath, modelPath);
  const temporaryDirectory = mkdtempSync(join(tmpdir(), 'maxer-live-embeddings-'));
  try {
    const childEnvironment: NodeJS.ProcessEnv = {
      ...process.env,
      MAXER_DATA_DIR: temporaryDirectory,
      MAXER_LOCAL_MODELS_DIR: dirname(model),
      MAXER_RECOMMENDATION_LIVE_RUNTIME: runtime,
      MAXER_RECOMMENDATION_LIVE_MODEL: model
    };
    // Never pass the user's encryption key into the isolated smoke-test database.
    delete childEnvironment.MAXER_DATABASE_KEY;
    const child = spawnSync(
      process.execPath,
      ['--import', 'tsx', fileURLToPath(import.meta.url), CHILD_ARGUMENT],
      { cwd: process.cwd(), env: childEnvironment, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 }
    );
    if (child.error) throw child.error;
    if (child.status !== 0) {
      throw new Error(
        'The isolated live embedding process failed.' +
        (child.stdout ? '\n' + child.stdout.trim() : '') +
        (child.stderr ? '\n' + child.stderr.trim() : '')
      );
    }
    if (child.stdout) process.stdout.write(child.stdout);
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

if (process.argv.includes(CHILD_ARGUMENT)) {
  const runtimePath = process.env.MAXER_RECOMMENDATION_LIVE_RUNTIME?.trim();
  const modelPath = process.env.MAXER_RECOMMENDATION_LIVE_MODEL?.trim();
  if (!runtimePath || !modelPath) throw new Error('The isolated live embedding process is missing its model configuration.');
  const { runtime, model } = validateRuntimeAndModel(runtimePath, modelPath);
  await runIsolatedSmoke(runtime, model);
} else {
  runParent();
}
