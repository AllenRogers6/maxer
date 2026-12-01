import { EventEmitter } from 'node:events';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const dependencies = vi.hoisted(() => ({
  runtimePath: '',
  modelPath: '',
  spawn: vi.fn<typeof import('node:child_process').spawn>()
}));

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof import('node:child_process')>();
  return { ...actual, spawn: dependencies.spawn };
});
vi.mock('./local-ai.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./local-ai.js')>();
  return {
    ...actual,
    getLocalAiRuntimePath: () => dependencies.runtimePath,
    getRecommendationEmbeddingModelPath: () => dependencies.modelPath
  };
});

import { addManualJob } from './jobs.js';
import { getDatabase } from './db/index.js';
import { updateLocalAiSettings } from './local-ai.js';
import {
  embedRecommendationJobsBatch,
  embedRecommendationProfile,
  getRecommendationEmbeddingStatus,
  getSemanticRecommendationCandidates,
  stopRecommendationEmbeddingServer
} from './recommendation-embeddings.js';

const MODEL_INDEX = 'nomic-embed-text-v1.5:layernorm-matryoshka-v2';
const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalAllowUnsandboxed = process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED;
let testDirectory: string;
let database: ReturnType<typeof getDatabase>['sqlite'];

function vector(first: number, second = 0): Buffer {
  const values = new Float32Array(768);
  values[0] = first;
  values[1] = second;
  return Buffer.from(values.buffer);
}

function spawnFakeRuntime(): ChildProcess {
  return Object.assign(new EventEmitter(), {
    exitCode: null,
    signalCode: null,
    kill: vi.fn<() => boolean>(() => true),
    pid: 12345,
    killed: false,
    connected: false
  }) as unknown as ChildProcess;
}

function installSuccessfulEmbeddingApi(): void {
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    if (String(input).endsWith('/health')) return new Response('ok', { status: 200 });
    const body = JSON.parse(String(init?.body ?? '{}')) as { input?: string[] };
    const data = (body.input ?? []).map((_text, index) => ({
      index,
      embedding: Array.from({ length: 768 }, (_value, dimension) =>
        dimension === 0 ? 1 : dimension === 1 ? (index + 1) / 100 : 0
      )
    }));
    return new Response(JSON.stringify({ data }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  }));
}

function addJob(title: string): string {
  return addManualJob({
    title,
    employerName: 'Semantic Fixture Employer',
    locationText: 'Remote · US',
    url: 'https://semantic-fixture.example.test/jobs/' + encodeURIComponent(title.toLowerCase().replace(/\\s+/g, '-')),
    descriptionText: 'Troubleshoot customer systems, document technical issues, and resolve support requests.'
  }).id;
}

beforeAll(async () => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-recommendation-embeddings-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED = '1';
  dependencies.runtimePath = join(testDirectory, 'llama-server');
  dependencies.modelPath = join(
    testDirectory,
    'local-ai',
    'models',
    'recommendation-embeddings',
    'nomic-embed-text-v1.5.Q4_K_M.gguf'
  );
  writeFileSync(dependencies.runtimePath, 'synthetic runtime');
  mkdirSync(join(dependencies.modelPath, '..'), { recursive: true });
  const modelBytes = Buffer.alloc(1024 * 1024);
  modelBytes.write('GGUF', 0, 'ascii');
  writeFileSync(dependencies.modelPath, modelBytes);
  writeFileSync(
    dependencies.modelPath + '.sha256',
    createHash('sha256').update(modelBytes).digest('hex') + '\n'
  );
  database = getDatabase().sqlite;
  await updateLocalAiSettings({
    runtimePath: dependencies.runtimePath,
    runtimeSha256: createHash('sha256').update('synthetic runtime').digest('hex')
  });
  const timestamp = new Date().toISOString();
  database.prepare(
    'INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)'
  ).run(timestamp, timestamp);
});

afterEach(() => {
  stopRecommendationEmbeddingServer();
  vi.unstubAllGlobals();
  dependencies.spawn.mockReset();
  database.exec('DELETE FROM recommendation_job_embeddings; DELETE FROM recommendation_profile_embeddings; DELETE FROM recommendation_tasks; DELETE FROM job_dispositions; DELETE FROM job_postings;');
  database.prepare("UPDATE preferences SET search_query = '', target_titles_json = '[]', recommendation_semantic_enabled = 1, recommendation_embedding_dimensions = 768 WHERE id = 1").run();
});

afterAll(() => {
  stopRecommendationEmbeddingServer();
  database.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalAllowUnsandboxed === undefined) delete process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED;
  else process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED = originalAllowUnsandboxed;
  rmSync(testDirectory, { recursive: true, force: true });
});

describe('local recommendation embeddings', () => {
  it('generates and persists job vectors, then skips unchanged content on the next batch', async () => {
    const jobId = addJob('Support Engineer');
    installSuccessfulEmbeddingApi();
    dependencies.spawn.mockImplementation(() => spawnFakeRuntime());

    const result = await embedRecommendationJobsBatch(4);
    expect(result).toEqual({ embedded: 1, remaining: 0 });
    const row = database.prepare(
      'SELECT model_id AS modelId, dimensions, length(embedding) AS byteLength, content_hash AS contentHash FROM recommendation_job_embeddings WHERE job_posting_id = ?'
    ).get(jobId) as { modelId: string; dimensions: number; byteLength: number; contentHash: string };
    expect(row).toMatchObject({
      modelId: MODEL_INDEX,
      dimensions: 768,
      byteLength: 3072
    });
    expect(row.contentHash).toMatch(/^[a-f0-9]{64}$/);
    await expect(embedRecommendationJobsBatch(4)).resolves.toEqual({ embedded: 0, remaining: 0 });
    expect(getRecommendationEmbeddingStatus()).toMatchObject({
      running: true,
      indexedJobs: 1,
      totalJobs: 1
    });
  });

  it('embeds a non-empty saved search profile once and reuses its matching hash', async () => {
    database.prepare("UPDATE preferences SET search_query = 'customer support systems engineer' WHERE id = 1").run();
    installSuccessfulEmbeddingApi();
    dependencies.spawn.mockImplementation(() => spawnFakeRuntime());

    const first = await embedRecommendationProfile();
    expect(first.embedded).toBe(true);
    expect(first.profileHash).toMatch(/^[a-f0-9]{64}$/);
    expect(database.prepare('SELECT dimensions, length(embedding) AS byteLength FROM recommendation_profile_embeddings WHERE id = 1')
      .get()).toEqual({ dimensions: 768, byteLength: 3072 });

    await expect(embedRecommendationProfile()).resolves.toEqual({
      embedded: false,
      profileHash: first.profileHash
    });
  });

  it('does not persist incomplete or failed model responses', async () => {
    const jobId = addJob('Failed Embedding Fixture');
    dependencies.spawn.mockImplementation(() => spawnFakeRuntime());
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/health')) return new Response('ok', { status: 200 });
      return new Response(JSON.stringify({ data: [{ index: 0, embedding: [1, 0, 0] }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' }
      });
    }));
    await expect(embedRecommendationJobsBatch(1)).rejects.toThrow(/unexpected vector size/i);
    expect(database.prepare('SELECT COUNT(*) AS count FROM recommendation_job_embeddings WHERE job_posting_id = ?')
      .get(jobId)).toMatchObject({ count: 0 });

    stopRecommendationEmbeddingServer();
    dependencies.spawn.mockImplementation(() => spawnFakeRuntime());
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      if (String(input).endsWith('/health')) return new Response('ok', { status: 200 });
      return new Response('model unavailable', { status: 503 });
    }));
    await expect(embedRecommendationJobsBatch(1)).rejects.toThrow(/HTTP 503/i);
    expect(database.prepare('SELECT COUNT(*) AS count FROM recommendation_job_embeddings WHERE job_posting_id = ?')
      .get(jobId)).toMatchObject({ count: 0 });
  });

  it('ranks indexed jobs by profile cosine similarity and respects semantic opt-out', () => {
    const best = addJob('Best Match Support Engineer');
    const unrelated = addJob('Unrelated Design Specialist');
    const opposite = addJob('Opposite Match Specialist');
    const timestamp = new Date().toISOString();
    database.prepare('UPDATE preferences SET recommendation_semantic_enabled = 1, recommendation_embedding_dimensions = 768 WHERE id = 1').run();
    database.prepare(
      'INSERT INTO recommendation_profile_embeddings (id, model_id, dimensions, embedding, profile_hash, embedded_at) VALUES (1, ?, 768, ?, ?, ?)'
    ).run(MODEL_INDEX, vector(1), 'a'.repeat(64), timestamp);
    const insert = database.prepare(
      'INSERT INTO recommendation_job_embeddings (job_posting_id, model_id, dimensions, embedding, content_hash, embedded_at) VALUES (?, ?, 768, ?, ?, ?)'
    );
    insert.run(best, MODEL_INDEX, vector(1), 'b'.repeat(64), timestamp);
    insert.run(unrelated, MODEL_INDEX, vector(0, 1), 'c'.repeat(64), timestamp);
    insert.run(opposite, MODEL_INDEX, vector(-1), 'd'.repeat(64), timestamp);

    expect(getSemanticRecommendationCandidates(10)).toEqual([{ id: best, similarity: 1 }]);
    database.prepare('UPDATE preferences SET recommendation_semantic_enabled = 0 WHERE id = 1').run();
    expect(getSemanticRecommendationCandidates(10)).toEqual([]);
  });
});
