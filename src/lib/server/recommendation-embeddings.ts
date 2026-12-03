// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash, randomUUID } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { getDatabase } from './db/index.js';
import { JOB_CONTENT_PARSER_VERSION, parseJobContent } from '#lib/job-content.js';
import { buildPossibleEvidenceSuggestions, cosineSimilarityInt8, isEligibilityOrScreeningRequirement, prefixNomicEmbeddingText, quantizeEmbeddingInt8, truncateMatryoshkaEmbedding } from './local-ai-intelligence.js';
import {
  assertRecommendationEmbeddingModelIntegrity,
  assertLocalAiRuntimeIntegrity,
  assertLocalAiSandboxAvailable,
  createLocalAiLaunchSpec,
  getLocalAiRuntimePath,
  getRecommendationEmbeddingModelPath,
  installRecommendationEmbeddingModel
} from './local-ai.js';
import { enqueueRecommendationTask } from './recommendation-platform.js';
import { recordDiagnostic, recordException } from './diagnostics.js';
import { listResumeTailorings } from './resume-tailorings.js';

const MODEL_ID = 'nomic-embed-text-v1.5';
const INDEX_MODEL_ID = MODEL_ID + ':layernorm-matryoshka-v2';
const EMBEDDING_PIPELINE_VERSION = 'nomic-embed-text-v1.5:layernorm-matryoshka-v2';
const DIMENSIONS = 768;

function selectedDimensions(): 256 | 768 {
  const row = getDatabase().sqlite.prepare('SELECT recommendation_embedding_dimensions AS dimensions FROM preferences WHERE id=1').get() as { dimensions: number } | undefined;
  return row?.dimensions === 256 ? 256 : 768;
}
const MAX_TEXT_LENGTH = 5200;
const IDLE_TIMEOUT_MS = 90000;
let child: ChildProcess | null = null;
let port: number | null = null;
let apiKey: string | null = null;
let modelPath: string | null = null;
let systemdService: string | null = null;
let startPromise: Promise<string> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let activeRequests = 0;
process.once('exit', stopRecommendationEmbeddingServer);

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function scheduleStop(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = setTimeout(stopRecommendationEmbeddingServer, IDLE_TIMEOUT_MS);
  idleTimer.unref?.();
}

export function stopRecommendationEmbeddingServer(): void {
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  const previous = child;
  child = null;
  port = null;
  apiKey = null;
  modelPath = null;
  startPromise = null;
  const service = systemdService;
  systemdService = null;
  if (service) {
    const stop = spawn('systemctl', ['--user', 'stop', service], { stdio: 'ignore', windowsHide: true });
    stop.unref?.();
  }
  if (previous && previous.exitCode === null) previous.kill('SIGTERM');
}

async function getFreePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const address = server.address();
  const selected = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  if (!selected) throw new Error('Could not allocate a local semantic-search port.');
  return selected;
}

async function startServer(): Promise<string> {
  const runtime = getLocalAiRuntimePath();
  const model = getRecommendationEmbeddingModelPath();
  if (!runtime) throw new Error('Install the llama.cpp runtime in Local AI Settings before enabling semantic recommendations.');
  if (!model) throw new Error('Install the recommendation embedding model in Settings before enabling semantic recommendations.');
  const runtimeInfo = lstatSync(runtime), modelInfo = lstatSync(model);
  if (!runtimeInfo.isFile() || runtimeInfo.isSymbolicLink() || !modelInfo.isFile() || modelInfo.isSymbolicLink()) {
    throw new Error('The local semantic model or runtime path is not a regular file.');
  }
  await assertLocalAiSandboxAvailable();
  await assertLocalAiRuntimeIntegrity(runtime);
  await assertRecommendationEmbeddingModelIntegrity(model);
  const selectedPort = await getFreePort(), key = randomUUID().replaceAll('-', '');
  const args = [
    '--model', model,
    '--host', '127.0.0.1',
    '--port', String(selectedPort),
    '--api-key', key,
    '--ctx-size', '2048',
    '--threads', '2',
    '--threads-batch', '2',
    '--batch-size', '256',
    '--ubatch-size', '128',
    '--parallel', '1',
    '--n-gpu-layers', '0',
    '--pooling', 'mean',
    '--embedding',
    '--no-webui'
  ];
  const launch = createLocalAiLaunchSpec(runtime, args, {
    platform: process.platform,
    allowUnsandboxed: process.env.NODE_ENV !== 'production' &&
      process.platform === 'linux' && process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED === '1',
    requireIsolation: process.env.NODE_ENV === 'production',
    scopeName: 'maxer-local-ai-embedding-' + randomUUID().slice(0, 8) + '.service',
    filesystemPaths: [...new Set([dirname(runtime), model])]
  });
  const environment: NodeJS.ProcessEnv = { ...globalThis.process.env, GGML_LOG_LEVEL: 'error' };
  delete environment.MAXER_DATABASE_KEY;
  const childProcess = spawn(launch.command, launch.args, {
    cwd: dirname(runtime),
    stdio: 'ignore',
    windowsHide: true,
    env: environment
  });
  child = childProcess;
  systemdService = launch.systemdScope; 
  port = selectedPort;
  apiKey = key;
  modelPath = model;
  childProcess.once('exit', (code, signal) => {
    if ((code !== null && code !== 0) || (signal && !['SIGTERM', 'SIGINT'].includes(signal))) {
      recordDiagnostic({
        scope: 'local-ai',
        level: 'error',
        event: 'local-ai.embedding_runtime.process_exit',
        message: 'The local semantic embedding runtime exited unexpectedly.',
        details: { modelId: MODEL_ID, exitCode: code, signal: signal ?? 'none' }
      });
    }
    if (child === childProcess) { child = null; port = null; apiKey = null; modelPath = null; systemdService = null; }
  });
  childProcess.once('error', (error) => {
    recordException(error, {
      scope: 'local-ai',
      event: 'local-ai.embedding_runtime.process_error',
      details: { modelId: MODEL_ID }
    });
    if (child === childProcess) stopRecommendationEmbeddingServer();
  });
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (childProcess.exitCode !== null || childProcess.signalCode !== null) {
      throw new Error('The semantic embedding runtime exited during startup.');
    }
    try {
      const response = await fetch('http://127.0.0.1:' + selectedPort + '/health', { signal: AbortSignal.timeout(1500) });
      if (response.ok) return 'http://127.0.0.1:' + selectedPort + '/v1';
    } catch { /* Wait for the dedicated model to load. */ }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  stopRecommendationEmbeddingServer();
  throw new Error('The semantic embedding model did not load within 90 seconds.');
}

async function ensureServer(): Promise<string> {
  const model = getRecommendationEmbeddingModelPath();
  if (child && child.exitCode === null && port && modelPath === model) return 'http://127.0.0.1:' + port + '/v1';
  if (startPromise) return startPromise;
  startPromise = startServer().finally(() => { startPromise = null; });
  return startPromise;
}

async function embedTexts(texts: string[], task: 'search_document' | 'search_query'): Promise<Float32Array[]> {
  if (!texts.length) return [];
  if (texts.length > 32 || texts.some((value) => !value.trim() || value.length > MAX_TEXT_LENGTH)) {
    throw new Error('Semantic embedding batches must contain 1–32 bounded text entries.');
  }
  const base = await ensureServer(), key = apiKey;
  if (!key) throw new Error('The local embedding session is no longer active.');
  activeRequests += 1;
  if (idleTimer) clearTimeout(idleTimer);
  idleTimer = null;
  try {
    const response = await fetch(base + '/embeddings', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ model: MODEL_ID, input: texts.map((value) => prefixNomicEmbeddingText(task,value)) })
    });
    if (!response.ok) throw new Error('Local semantic model returned HTTP ' + response.status + '.');
    const payload = await response.json() as { data?: Array<{ index?: number; embedding?: unknown }> };
    if (!Array.isArray(payload.data) || payload.data.length !== texts.length) throw new Error('Local semantic model returned an incomplete embedding batch.');
    const ordered = payload.data.toSorted((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return ordered.map((item) => {
      if (!Array.isArray(item.embedding) || item.embedding.length !== DIMENSIONS) throw new Error('The local embedding model returned an unexpected vector size.');
      const vector = Float32Array.from(item.embedding.map((value) => Number(value)));
      if ([...vector].some((value) => !Number.isFinite(value))) throw new Error('The local embedding model returned invalid vector values.');
      let norm = 0;
      for (const value of vector) norm += value * value;
      norm = Math.sqrt(norm);
      if (!norm) throw new Error('The local embedding model returned an empty vector.');
      for (let index = 0; index < vector.length; index += 1) {
        const value = vector[index];
        if (value !== undefined) vector[index] = value / norm;
      }
      return vector;
    });
  } finally {
    activeRequests = Math.max(0, activeRequests - 1);
    if (activeRequests === 0) scheduleStop();
  }
}

function vectorBuffer(vector: Float32Array): Buffer {
  return Buffer.from(new Uint8Array(vector.buffer, vector.byteOffset, vector.byteLength));
}

function fromBuffer(buffer: Buffer, dimensions: number): Float32Array {
  if (buffer.length !== dimensions * 4) return new Float32Array(0);
  const values = new Float32Array(dimensions);
  for (let index = 0; index < dimensions; index += 1) values[index] = buffer.readFloatLE(index * 4);
  return values;
}

function cosine(left: Float32Array, right: Float32Array): number {
  if (left.length !== right.length || !left.length) return 0;
  let dot = 0, a = 0, b = 0;
  for (let index = 0; index < left.length; index += 1) {
    const leftValue = left[index];
    const rightValue = right[index];
    if (leftValue === undefined || rightValue === undefined) return 0;
    dot += leftValue * rightValue;
    a += leftValue ** 2;
    b += rightValue ** 2;
  }
  return a && b ? dot / Math.sqrt(a * b) : 0;
}

export async function installRecommendationSemanticAssets(): Promise<{ modelPath: string; modelId: string }> {
  if (!getLocalAiRuntimePath()) throw new Error('Install the llama.cpp runtime from Local AI Settings first.');
  await assertLocalAiSandboxAvailable();
  const path = await installRecommendationEmbeddingModel();
  return { modelPath: path, modelId: MODEL_ID };
}

export async function testRecommendationEmbedding(): Promise<{ ok: true; dimensions: number; elapsedMs: number }> {
  const started = performance.now();
  const vectors = await embedTexts(['Maxer semantic job matching setup verification.'], 'search_query');
  const vector = vectors[0];
  if (!vector || vector.length !== DIMENSIONS) throw new Error('The local embedding model did not return a valid 768-dimensional test vector.');
  return { ok: true, dimensions: vector.length, elapsedMs: Number(Math.max(0, performance.now() - started).toFixed(2)) };
}

export function getRecommendationEmbeddingStatus() {
  const client = getDatabase().sqlite;
  const counts = client.prepare('SELECT COUNT(*) AS total,(SELECT COUNT(*) FROM recommendation_job_embeddings WHERE model_id=? AND dimensions=?) AS indexed FROM job_postings').get(INDEX_MODEL_ID,selectedDimensions()) as { total: number; indexed: number };
  const preference = client.prepare('SELECT recommendation_semantic_enabled AS enabled FROM preferences WHERE id=1').get() as { enabled: number } | undefined;
  const queue = client.prepare("SELECT COUNT(*) AS pending FROM recommendation_tasks WHERE task_type IN ('job_embedding_batch','profile_embedding') AND completed_at IS NULL").get() as { pending: number };
  return {
    enabled: Boolean(preference?.enabled),
    runtimeInstalled: Boolean(getLocalAiRuntimePath()),
    modelInstalled: Boolean(getRecommendationEmbeddingModelPath()),
    running: Boolean(child && child.exitCode === null),
    indexedJobs: Number(counts.indexed),
    totalJobs: Number(counts.total),
    pendingTasks: Number(queue.pending),
    modelId: MODEL_ID,
    dimensions: selectedDimensions(),
    indexVersion: INDEX_MODEL_ID
  };
}

export async function embedRecommendationJobsBatch(limit = 12): Promise<{ embedded: number; remaining: number }> {
  const client = getDatabase().sqlite;
  const dimensions = selectedDimensions();
  const candidates = client.prepare("SELECT j.id,j.title,j.employer_name AS employerName,j.description_text AS descriptionText,j.location_text AS locationText,e.content_hash AS contentHash,e.dimensions,d.state AS disposition FROM job_postings j LEFT JOIN recommendation_job_embeddings e ON e.job_posting_id=j.id AND e.model_id=? LEFT JOIN job_dispositions d ON d.job_posting_id=j.id WHERE e.job_posting_id IS NULL OR e.embedded_at<j.last_seen_at OR e.dimensions<>? ORDER BY CASE WHEN d.state='saved' THEN 0 WHEN d.state='seen' THEN 1 ELSE 2 END,CASE WHEN e.job_posting_id IS NULL THEN 0 ELSE 1 END,CASE WHEN j.posted_at IS NULL THEN 1 ELSE 0 END,j.posted_at DESC,j.last_seen_at DESC LIMIT 1200")
    .all(INDEX_MODEL_ID,dimensions) as Array<{ id: string; title: string; employerName: string; descriptionText: string | null; locationText: string | null; contentHash: string | null; dimensions: number | null; disposition: string | null }>;
  if (!candidates.length) return { embedded: 0, remaining: 0 };
  const rows = candidates.map((job) => ({ ...job, text: [job.title,job.employerName,job.locationText ?? '',(job.descriptionText ?? '').slice(0,4200)].filter(Boolean).join('\n') }));
  const timestamp = new Date().toISOString();
  const touch = client.prepare('UPDATE recommendation_job_embeddings SET embedded_at=? WHERE job_posting_id=? AND model_id=?');
  const changed = rows.filter((job) => hash(EMBEDDING_PIPELINE_VERSION + '\n' + job.text) !== job.contentHash || job.dimensions !== dimensions);
  const unchanged = rows.filter((job) => hash(EMBEDDING_PIPELINE_VERSION + '\n' + job.text) === job.contentHash && job.dimensions === dimensions);
  client.transaction(() => unchanged.forEach((job) => touch.run(timestamp,job.id,INDEX_MODEL_ID)))();
  const selected = changed.slice(0,Math.max(1,Math.min(24,Math.floor(limit))));
  if (selected.length) {
    const embeddedVectors = await embedTexts(selected.map((job)=>job.text),'search_document');
    const vectors = selected.map((job, index) => {
      const vector = embeddedVectors[index];
      if (!vector) throw new Error('The local embedding model returned an incomplete job batch.');
      return truncateMatryoshkaEmbedding(vector, dimensions);
    });
    const save = client.prepare('INSERT INTO recommendation_job_embeddings(job_posting_id,model_id,dimensions,embedding,content_hash,embedded_at) VALUES(?,?,?,?,?,?) ON CONFLICT(job_posting_id) DO UPDATE SET model_id=excluded.model_id,dimensions=excluded.dimensions,embedding=excluded.embedding,content_hash=excluded.content_hash,embedded_at=excluded.embedded_at');
    client.transaction(() => selected.forEach((job,index) => {
      const vector = vectors[index];
      if (!vector) throw new Error('A job embedding was missing before persistence.');
      save.run(job.id,INDEX_MODEL_ID,dimensions,vectorBuffer(vector),hash(EMBEDDING_PIPELINE_VERSION + '\n' + job.text),timestamp);
    }))();
  }
  const remainingInBatch = changed.length - selected.length;
  const remaining = remainingInBatch + (candidates.length === 1200 ? 1 : 0);
  if (selected.length) {
    client.prepare('DELETE FROM recommendation_cache').run();
    enqueueRecommendationTask('recommendation_precompute','recommendation-precompute:semantic:' + randomUUID(),{},5);
  }
  return { embedded: selected.length, remaining };
}

function parseRecommendationProfileList(value: string | null | undefined): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 60) : [];
  } catch {
    return [];
  }
}

export async function embedRecommendationProfile(): Promise<{ embedded: boolean; profileHash: string }> {
  const client = getDatabase().sqlite;
  const preference = client.prepare('SELECT target_titles_json,search_query,required_keywords_json,preferred_keywords_json,preferred_companies_json,recommendation_embedding_dimensions AS dimensions FROM preferences WHERE id=1').get() as {
    target_titles_json: string; search_query: string; required_keywords_json: string; preferred_keywords_json: string; preferred_companies_json: string; dimensions: number;
  } | undefined;
  const resume = client.prepare('SELECT profile_json FROM resume_profiles WHERE id=1 AND confirmed_at IS NOT NULL').get() as { profile_json: string } | undefined;
  let profile: Record<string, unknown> = {};
  try { const parsed: unknown = JSON.parse(resume?.profile_json ?? '{}'); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) profile = parsed as Record<string, unknown>; } catch { /* Use settings as the only available profile evidence. */ }
  const skills = parseRecommendationProfileList(Array.isArray(profile.skills) ? JSON.stringify(profile.skills) : typeof profile.skills === 'string' ? JSON.stringify(profile.skills.split(/[,;\n]+/)) : '[]');
  const experience = Array.isArray(profile.experience) ? profile.experience.map((item) => {
    if (!item || typeof item !== 'object') return '';
    const entry = item as Record<string, unknown>;
    return [entry.title, entry.role, entry.description, entry.employer].filter((part) => typeof part === 'string').join(' ');
  }).filter(Boolean).slice(0, 12) : [];
  const education = Array.isArray(profile.education) ? profile.education.map((item) => {
    if (!item || typeof item !== 'object') return '';
    const entry = item as Record<string, unknown>;
    return [entry.degree, entry.field, entry.name].filter((part) => typeof part === 'string').join(' ');
  }).filter(Boolean).slice(0, 8) : [];
  const resumeText = [
    profile.summary, profile.experience, profile.education, profile.certifications,
    profile.projects, profile.volunteerExperience, profile.awards, profile.languages
  ].filter((value): value is string => typeof value === 'string' && Boolean(value.trim()));
  const text = [
    ...parseRecommendationProfileList(preference?.target_titles_json), preference?.search_query ?? '',
    ...parseRecommendationProfileList(preference?.required_keywords_json), ...parseRecommendationProfileList(preference?.preferred_keywords_json),
    ...parseRecommendationProfileList(preference?.preferred_companies_json), ...skills, ...experience, ...education, ...resumeText
  ].join('\n').slice(0, MAX_TEXT_LENGTH);
  if (text.trim().length < 8) return { embedded: false, profileHash: '' };
  const profileHash = hash(EMBEDDING_PIPELINE_VERSION + '\n' + text);
  const dimensions = preference?.dimensions === 256 ? 256 : 768;
  const current = client.prepare('SELECT profile_hash,dimensions FROM recommendation_profile_embeddings WHERE id=1 AND model_id=?').get(INDEX_MODEL_ID) as { profile_hash: string; dimensions: number } | undefined;
  if (current?.profile_hash === profileHash && current.dimensions === dimensions) return { embedded: false, profileHash };
  const [fullVector] = await embedTexts([text], 'search_query');
  if (!fullVector) throw new Error('The local embedding model returned no profile vector.');
  const vector = truncateMatryoshkaEmbedding(fullVector, dimensions);
  client.prepare('INSERT INTO recommendation_profile_embeddings(id,model_id,dimensions,embedding,profile_hash,embedded_at) VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET model_id=excluded.model_id,dimensions=excluded.dimensions,embedding=excluded.embedding,profile_hash=excluded.profile_hash,embedded_at=excluded.embedded_at')
    .run(INDEX_MODEL_ID, dimensions, vectorBuffer(vector), profileHash, new Date().toISOString());
  client.prepare('DELETE FROM recommendation_cache').run();
  enqueueRecommendationTask('recommendation_precompute','recommendation-precompute:profile:' + randomUUID(),{},5);
  return { embedded: true, profileHash };
}

export function getSemanticRecommendationCandidates(limit = 160): Array<{ id: string; similarity: number }> {
  const client = getDatabase().sqlite;
  const profile = client.prepare('SELECT dimensions,embedding FROM recommendation_profile_embeddings WHERE id=1 AND model_id=?').get(INDEX_MODEL_ID) as { dimensions: number; embedding: Buffer } | undefined;
  if (!profile || profile.dimensions !== selectedDimensions()) return [];
  const preference = client.prepare('SELECT recommendation_semantic_enabled AS enabled FROM preferences WHERE id=1').get() as { enabled: number } | undefined;
  if (!preference?.enabled) return [];
  const queryVector = fromBuffer(profile.embedding, profile.dimensions);
  const rows = client.prepare('SELECT e.job_posting_id AS id,e.dimensions,e.embedding FROM recommendation_job_embeddings e JOIN job_postings j ON j.id=e.job_posting_id WHERE e.model_id=? AND e.dimensions=? AND j.status IN (\'active\',\'unknown\',\'stale\') ORDER BY e.embedded_at DESC LIMIT 12000')
    .all(INDEX_MODEL_ID,selectedDimensions()) as Array<{ id: string; dimensions: number; embedding: Buffer }>;
  return rows.map((row) => ({ id: row.id, similarity: cosine(queryVector, fromBuffer(row.embedding, row.dimensions)) }))
    .filter((row) => row.similarity >= 0.35)
    .toSorted((a,b) => b.similarity-a.similarity)
    .slice(0, Math.max(1, Math.min(400, Math.floor(limit))));
}

export function getRecommendationVectorBenchmark() {
  const row = getDatabase().sqlite.prepare('SELECT model_id AS modelId,sample_size AS sampleSize,float32_elapsed_ms AS float32ElapsedMs,int8_elapsed_ms AS int8ElapsedMs,int8_top50_overlap AS int8Top50Overlap,dimensions_768_elapsed_ms AS dimensions768ElapsedMs,dimensions_256_elapsed_ms AS dimensions256ElapsedMs,matryoshka_top50_overlap AS matryoshkaTop50Overlap,measured_at AS measuredAt FROM recommendation_vector_benchmarks WHERE id=1').get() as {
    modelId: string; sampleSize: number; float32ElapsedMs: number; int8ElapsedMs: number; int8Top50Overlap: number;
    dimensions768ElapsedMs: number; dimensions256ElapsedMs: number; matryoshkaTop50Overlap: number; measuredAt: string;
  } | undefined;
  return row ?? null;
}

function measureBenchmarkWork<T>(work: () => T): { result: T; elapsedMs: number } {
  const started = performance.now();
  const result = work();
  return { result, elapsedMs: Math.max(0, performance.now() - started) };
}

function topResultOverlap(left: readonly { id: string }[], right: readonly { id: string }[]): number {
  const ids = new Set(right.map((item) => item.id));
  return left.length ? left.filter((item) => ids.has(item.id)).length / left.length : 0;
}

export async function benchmarkRecommendationVectorStrategies(sampleLimit = 1200) {
  const client = getDatabase().sqlite;
  const profile = client.prepare('SELECT dimensions,embedding FROM recommendation_profile_embeddings WHERE id=1 AND model_id=?').get(INDEX_MODEL_ID) as { dimensions: number; embedding: Buffer } | undefined;
  if (!profile || profile.dimensions !== 768) {
    return { ready: false as const, reason: 'Build the standard 768-dimensional semantic index before running this comparison.', sampleSize: 0 };
  }
  const rows = client.prepare('SELECT e.job_posting_id AS id,e.embedding FROM recommendation_job_embeddings e JOIN job_postings j ON j.id=e.job_posting_id WHERE e.model_id=? AND e.dimensions=768 AND j.status IN (\'active\',\'unknown\',\'stale\') ORDER BY CASE WHEN EXISTS (SELECT 1 FROM job_dispositions d WHERE d.job_posting_id=j.id AND d.state IN (\'saved\',\'seen\')) THEN 0 ELSE 1 END,j.last_seen_at DESC LIMIT ?')
    .all(INDEX_MODEL_ID, Math.max(100,Math.min(5000,Math.floor(sampleLimit)))) as Array<{ id: string; embedding: Buffer }>;
  if (rows.length < 100) {
    return { ready: false as const, reason: 'At least 100 indexed jobs are required for a meaningful top-50 overlap benchmark.', sampleSize: rows.length };
  }
  const query = fromBuffer(profile.embedding,768);
  const int8Query = quantizeEmbeddingInt8(query);
  const indexed = rows.map((row) => ({ id: row.id, vector: fromBuffer(row.embedding,768) }))
    .filter((row) => row.vector.length === 768);
  if (indexed.length < 100) {
    return { ready: false as const, reason: 'At least 100 valid 768-dimensional job vectors are required for a meaningful top-50 overlap benchmark.', sampleSize: indexed.length };
  }
  const float = measureBenchmarkWork(() => indexed.map((row) => ({ id: row.id, score: cosine(query,row.vector) })).toSorted((a,b)=>b.score-a.score).slice(0,50));
  const quantizedRows = indexed.map((row) => ({ id: row.id, vector: quantizeEmbeddingInt8(row.vector) }));
  const quantized = measureBenchmarkWork(() => quantizedRows.map((row) => ({ id: row.id, score: cosineSimilarityInt8(int8Query,row.vector) })).toSorted((a,b)=>b.score-a.score).slice(0,50));
  const truncatedQuery = truncateMatryoshkaEmbedding(query,256);
  const truncatedRows = indexed.map((row) => ({ id: row.id, vector: truncateMatryoshkaEmbedding(row.vector,256) }));
  const truncated = measureBenchmarkWork(() => truncatedRows.map((row) => ({ id: row.id, score: cosine(truncatedQuery,row.vector) })).toSorted((a,b)=>b.score-a.score).slice(0,50));
  const result = {
    ready: true as const,
    modelId: INDEX_MODEL_ID,
    sampleSize: indexed.length,
    float32ElapsedMs: Number(float.elapsedMs.toFixed(3)),
    int8ElapsedMs: Number(quantized.elapsedMs.toFixed(3)),
    int8Top50Overlap: Number(topResultOverlap(float.result,quantized.result).toFixed(4)),
    dimensions768ElapsedMs: Number(float.elapsedMs.toFixed(3)),
    dimensions256ElapsedMs: Number(truncated.elapsedMs.toFixed(3)),
    matryoshkaTop50Overlap: Number(topResultOverlap(float.result,truncated.result).toFixed(4)),
    measuredAt: new Date().toISOString()
  };
  client.prepare('INSERT INTO recommendation_vector_benchmarks(id,model_id,sample_size,float32_elapsed_ms,int8_elapsed_ms,int8_top50_overlap,dimensions_768_elapsed_ms,dimensions_256_elapsed_ms,matryoshka_top50_overlap,measured_at) VALUES(1,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET model_id=excluded.model_id,sample_size=excluded.sample_size,float32_elapsed_ms=excluded.float32_elapsed_ms,int8_elapsed_ms=excluded.int8_elapsed_ms,int8_top50_overlap=excluded.int8_top50_overlap,dimensions_768_elapsed_ms=excluded.dimensions_768_elapsed_ms,dimensions_256_elapsed_ms=excluded.dimensions_256_elapsed_ms,matryoshka_top50_overlap=excluded.matryoshka_top50_overlap,measured_at=excluded.measured_at')
    .run(INDEX_MODEL_ID,result.sampleSize,result.float32ElapsedMs,result.int8ElapsedMs,result.int8Top50Overlap,result.dimensions768ElapsedMs,result.dimensions256ElapsedMs,result.matryoshkaTop50Overlap,result.measuredAt);
  return result;
}

export async function getPossibleRequirementEvidence(jobId: string, unknownRequirements: readonly string[]) {
  const client = getDatabase().sqlite;
  const job = client.prepare('SELECT title,description_text AS descriptionText FROM job_postings WHERE id=?').get(jobId) as { title: string; descriptionText: string | null } | undefined;
  if (!job || !job.descriptionText?.trim()) return { jobId, parserVersion: JOB_CONTENT_PARSER_VERSION, suggestions: [] };
  const requested = new Set(unknownRequirements.slice(0,40).filter((value): value is string => typeof value === 'string').map((value)=>value.normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('en-US')).filter(Boolean));
  const latestTailoring = listResumeTailorings(jobId)[0];
  if (!latestTailoring || latestTailoring.stale.isStale) {
    return { jobId, parserVersion: JOB_CONTENT_PARSER_VERSION, suggestions: [], reason: 'Refresh resume tailoring analysis against the current job and confirmed profile before retrieving possible evidence.' };
  }
  const allowedUnknown = new Set((latestTailoring.analysis.requirementCoverage ?? [])
    .filter((item)=>item.status==='unknown' && !isEligibilityOrScreeningRequirement(item.requirement,item.category))
    .map((item)=>item.requirement.normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('en-US')));
  for (const requirement of requested) if (!allowedUnknown.has(requirement)) requested.delete(requirement);
  if (!requested.size) {
    return { jobId, parserVersion: JOB_CONTENT_PARSER_VERSION, suggestions: [], reason: 'No current requirements are classified as unknown in the saved tailoring analysis.' };
  }
  if (!getRecommendationEmbeddingModelPath() || !getLocalAiRuntimePath()) {
    throw new Error('Install the local embedding model and runtime to retrieve possible resume evidence.');
  }
  const dimensions = selectedDimensions();
  const parsed = parseJobContent(job.descriptionText,{title:job.title});
  const requirements = parsed.items
    .filter((item) => item.category !== 'general' && !isEligibilityOrScreeningRequirement(item.text,item.category))
    .filter((item) => item.confidence >= 0.35 && item.text.trim().length >= 4 && item.sourceText.trim().length >= 4 && requested.has(item.text.normalize('NFKC').replace(/\s+/g,' ').trim().toLocaleLowerCase('en-US')))
    .slice(0,40)
    .map((item) => ({
      key: hash([jobId,JOB_CONTENT_PARSER_VERSION,item.canonicalKey,String(item.startOffset),item.text].join('\u0000')),
      canonicalKey: item.canonicalKey,
      category: item.category,
      requirement: item.text,
      sourceText: item.sourceText,
      startOffset: item.startOffset,
      endOffset: item.endOffset
    }));
  if (!requirements.length) return { jobId, parserVersion: JOB_CONTENT_PARSER_VERSION, suggestions: [] };

  const entries = client.prepare('SELECT e.id,e.section,e.entry_type AS entryType,e.title,e.organization,e.value,e.source_text AS sourceText,e.evidence_hash AS evidenceHash FROM resume_profile_entries e JOIN resume_profiles p ON p.id=e.profile_id WHERE p.id=1 AND p.confirmed_at IS NOT NULL ORDER BY e.section,e.sort_order LIMIT 160')
    .all() as Array<{ id: string; section: string; entryType: string; title: string | null; organization: string | null; value: string; sourceText: string; evidenceHash: string }>;
  if (!entries.length) return { jobId, parserVersion: JOB_CONTENT_PARSER_VERSION, suggestions: [] };

  const requirementHashes = requirements.map((item) => item.key);
  const requirementRows = client.prepare('SELECT requirement_key AS requirementKey,content_hash AS contentHash,dimensions,embedding FROM recommendation_requirement_embeddings WHERE model_id=? AND requirement_key IN ('+requirementHashes.map(()=>'?').join(',')+')')
    .all(INDEX_MODEL_ID,...requirementHashes) as Array<{ requirementKey: string; contentHash: string; dimensions: number; embedding: Buffer }>;
  const requirementCache = new Map(requirementRows.map((row)=>[row.requirementKey,row]));
   const changedRequirements = requirements.filter((item)=>{
    const cached=requirementCache.get(item.key);
    return !cached || cached.dimensions!==dimensions || cached.contentHash!==hash(EMBEDDING_PIPELINE_VERSION + '\n' + item.sourceText);
  });
  const timestamp = new Date().toISOString();
  const saveRequirement=client.prepare('INSERT INTO recommendation_requirement_embeddings(requirement_key,job_posting_id,parser_version,canonical_key,category,requirement_text,source_text,start_offset,end_offset,model_id,dimensions,embedding,content_hash,embedded_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(requirement_key) DO UPDATE SET parser_version=excluded.parser_version,canonical_key=excluded.canonical_key,category=excluded.category,requirement_text=excluded.requirement_text,source_text=excluded.source_text,start_offset=excluded.start_offset,end_offset=excluded.end_offset,model_id=excluded.model_id,dimensions=excluded.dimensions,embedding=excluded.embedding,content_hash=excluded.content_hash,embedded_at=excluded.embedded_at');
  for(let offset=0;offset<changedRequirements.length;offset+=32){
    const batch=changedRequirements.slice(offset,offset+32);
    const vectors=await embedTexts(batch.map((item)=>item.sourceText),'search_query');
    client.transaction(()=>batch.forEach((item,index)=>{
      const embeddedVector = vectors[index];
      if (!embeddedVector) throw new Error('The local embedding model returned an incomplete requirement batch.');
      const vector=truncateMatryoshkaEmbedding(embeddedVector,dimensions);
      saveRequirement.run(item.key,jobId,JOB_CONTENT_PARSER_VERSION,item.canonicalKey,item.category,item.requirement,item.sourceText,item.startOffset,item.endOffset,INDEX_MODEL_ID,dimensions,vectorBuffer(vector),hash(EMBEDDING_PIPELINE_VERSION + '\n' + item.sourceText),timestamp);
    }))();
  }
  const entryRows=client.prepare('SELECT entry_id AS id,content_hash AS contentHash,dimensions,embedding FROM recommendation_profile_entry_embeddings WHERE model_id=? AND entry_id IN ('+entries.map(()=>'?').join(',')+')')
    .all(INDEX_MODEL_ID,...entries.map((entry)=>entry.id)) as Array<{ id:string; contentHash:string; dimensions:number; embedding:Buffer }>;
  const entryCache=new Map(entryRows.map((row)=>[row.id,row]));
  const entryTexts=entries.map((entry)=>[entry.title,entry.organization,entry.value,entry.sourceText].filter(Boolean).join('\n').slice(0,MAX_TEXT_LENGTH));
  const changedEntries=entries.filter((entry,index)=>{
    const cached=entryCache.get(entry.id);
    const contentHash=hash(EMBEDDING_PIPELINE_VERSION+'\n'+entry.evidenceHash+'\n'+entryTexts[index]);
    return !cached || cached.dimensions!==dimensions || cached.contentHash!==contentHash;
  });
  const saveEntry=client.prepare('INSERT INTO recommendation_profile_entry_embeddings(entry_id,model_id,dimensions,embedding,content_hash,embedded_at) VALUES(?,?,?,?,?,?) ON CONFLICT(entry_id) DO UPDATE SET model_id=excluded.model_id,dimensions=excluded.dimensions,embedding=excluded.embedding,content_hash=excluded.content_hash,embedded_at=excluded.embedded_at');
  const entryIndexes=new Map(entries.map((entry,index)=>[entry.id,index]));
  for(let offset=0;offset<changedEntries.length;offset+=32){
    const batch=changedEntries.slice(offset,offset+32);
    const selectedTexts=batch.map((entry)=>{
      const entryIndex=entryIndexes.get(entry.id);
      const entryText=entryIndex === undefined ? undefined : entryTexts[entryIndex];
      if (entryText === undefined) throw new Error('A confirmed resume entry was missing from its embedding batch.');
      return entryText;
    });
    const vectors=await embedTexts(selectedTexts,'search_document');
    client.transaction(()=>batch.forEach((entry,index)=>{
      const entryIndex=entryIndexes.get(entry.id);
      const entryText=entryIndex === undefined ? undefined : entryTexts[entryIndex];
      const embeddedVector=vectors[index];
      if (entryText === undefined || !embeddedVector) throw new Error('A resume entry embedding was incomplete before persistence.');
      const contentHash=hash(EMBEDDING_PIPELINE_VERSION+'\n'+entry.evidenceHash+'\n'+entryText);
      const vector=truncateMatryoshkaEmbedding(embeddedVector,dimensions);
      saveEntry.run(entry.id,INDEX_MODEL_ID,dimensions,vectorBuffer(vector),contentHash,timestamp);
    }))();
  }
  const finalRequirementRows=client.prepare('SELECT requirement_key AS requirementKey,embedding,dimensions FROM recommendation_requirement_embeddings WHERE model_id=? AND requirement_key IN ('+requirementHashes.map(()=>'?').join(',')+')')
    .all(INDEX_MODEL_ID,...requirementHashes) as Array<{ requirementKey:string; embedding:Buffer; dimensions:number }>;
  const finalEntryRows=client.prepare('SELECT entry_id AS id,embedding,dimensions FROM recommendation_profile_entry_embeddings WHERE model_id=? AND entry_id IN ('+entries.map(()=>'?').join(',')+')')
    .all(INDEX_MODEL_ID,...entries.map((entry)=>entry.id)) as Array<{ id:string; embedding:Buffer; dimensions:number }>;
  const reqVectors=new Map(finalRequirementRows.filter((row)=>row.dimensions===dimensions).map((row)=>[row.requirementKey,fromBuffer(row.embedding,row.dimensions)]));
  const profileVectors=new Map(finalEntryRows.filter((row)=>row.dimensions===dimensions).map((row)=>[row.id,fromBuffer(row.embedding,row.dimensions)]));
  const suggestions=buildPossibleEvidenceSuggestions(
    requirements.flatMap((item)=>{const embedding=reqVectors.get(item.key);return embedding?[{requirement:item.requirement,category:item.category,sourceQuote:item.sourceText,embedding}]:[];}),
    entries.flatMap((entry)=>{const embedding=profileVectors.get(entry.id);return embedding?[{id:entry.id,label:[entry.section,entry.title,entry.organization].filter(Boolean).join(' · ')||entry.entryType,embedding}]:[];})
  );
  return { jobId, parserVersion: JOB_CONTENT_PARSER_VERSION, suggestions };
}
