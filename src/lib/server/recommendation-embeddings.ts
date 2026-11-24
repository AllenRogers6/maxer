import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { getDatabase } from './db/index.js';
import { JOB_CONTENT_PARSER_VERSION, parseJobContent } from '#lib/job-content.js';
import { buildPossibleEvidenceSuggestions, cosineSimilarityInt8, quantizeEmbeddingInt8, truncateMatryoshkaEmbedding } from './local-ai-intelligence.js';
import { getLocalAiRuntimePath, getRecommendationEmbeddingModelPath, installRecommendationEmbeddingModel } from './local-ai.js';
import { enqueueRecommendationTask } from './recommendation-platform.js';
import { recordDiagnostic, recordException } from './diagnostics.js';

const MODEL_ID = 'nomic-embed-text-v1.5';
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
  const selectedPort = await getFreePort(), key = randomUUID().replaceAll('-', '');
  const process = spawn(runtime, [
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
  ], { cwd: dirname(runtime), stdio: 'ignore', windowsHide: true, env: { ...globalThis.process.env, GGML_LOG_LEVEL: 'error' } });
  child = process;
  port = selectedPort;
  apiKey = key;
  modelPath = model;
  process.once('exit', (code, signal) => {
    if ((code !== null && code !== 0) || (signal && !['SIGTERM', 'SIGINT'].includes(signal))) {
      recordDiagnostic({
        scope: 'local-ai',
        level: 'error',
        event: 'local-ai.embedding_runtime.process_exit',
        message: 'The local semantic embedding runtime exited unexpectedly.',
        details: { modelId: MODEL_ID, exitCode: code, signal: signal ?? 'none' }
      });
    }
    if (child === process) { child = null; port = null; apiKey = null; modelPath = null; }
  });
  process.once('error', (error) => {
    recordException(error, {
      scope: 'local-ai',
      event: 'local-ai.embedding_runtime.process_error',
      details: { modelId: MODEL_ID }
    });
    if (child === process) stopRecommendationEmbeddingServer();
  });
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (process.exitCode !== null) throw new Error('The semantic embedding runtime exited during startup.');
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
      body: JSON.stringify({ model: MODEL_ID, input: texts.map((value) => task + ': ' + value) })
    });
    if (!response.ok) throw new Error('Local semantic model returned HTTP ' + response.status + '.');
    const payload = await response.json() as { data?: Array<{ index?: number; embedding?: unknown }> };
    if (!Array.isArray(payload.data) || payload.data.length !== texts.length) throw new Error('Local semantic model returned an incomplete embedding batch.');
    const ordered = [...payload.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    return ordered.map((item) => {
      if (!Array.isArray(item.embedding) || item.embedding.length !== DIMENSIONS) throw new Error('The local embedding model returned an unexpected vector size.');
      const vector = Float32Array.from(item.embedding.map((value) => Number(value)));
      if ([...vector].some((value) => !Number.isFinite(value))) throw new Error('The local embedding model returned invalid vector values.');
      let norm = 0;
      for (const value of vector) norm += value * value;
      norm = Math.sqrt(norm);
      if (!norm) throw new Error('The local embedding model returned an empty vector.');
      for (let index = 0; index < vector.length; index += 1) vector[index] = vector[index]! / norm;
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
  for (let index = 0; index < left.length; index += 1) { dot += left[index]! * right[index]!; a += left[index]! ** 2; b += right[index]! ** 2; }
  return a && b ? dot / Math.sqrt(a * b) : 0;
}

export async function installRecommendationSemanticAssets(): Promise<{ modelPath: string; modelId: string }> {
  if (!getLocalAiRuntimePath()) throw new Error('Install the llama.cpp runtime from Local AI Settings first.');
  const path = await installRecommendationEmbeddingModel();
  return { modelPath: path, modelId: MODEL_ID };
}

export function getRecommendationEmbeddingStatus() {
  const client = getDatabase().sqlite;
  const counts = client.prepare('SELECT COUNT(*) AS total,(SELECT COUNT(*) FROM recommendation_job_embeddings WHERE model_id=?) AS indexed FROM job_postings').get(MODEL_ID) as { total: number; indexed: number };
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
    dimensions: selectedDimensions()
  };
}

export async function embedRecommendationJobsBatch(limit = 12): Promise<{ embedded: number; remaining: number }> {
  const client = getDatabase().sqlite;
  const dimensions = selectedDimensions();
  const candidates = client.prepare("SELECT j.id,j.title,j.employer_name AS employerName,j.description_text AS descriptionText,j.location_text AS locationText,e.content_hash AS contentHash,e.dimensions,d.state AS disposition FROM job_postings j LEFT JOIN recommendation_job_embeddings e ON e.job_posting_id=j.id AND e.model_id=? LEFT JOIN job_dispositions d ON d.job_posting_id=j.id WHERE e.job_posting_id IS NULL OR e.embedded_at<j.last_seen_at OR e.dimensions<>? ORDER BY CASE WHEN d.state='saved' THEN 0 WHEN d.state='seen' THEN 1 ELSE 2 END,CASE WHEN e.job_posting_id IS NULL THEN 0 ELSE 1 END,CASE WHEN j.posted_at IS NULL THEN 1 ELSE 0 END,j.posted_at DESC,j.last_seen_at DESC LIMIT 1200")
    .all(MODEL_ID,dimensions) as Array<{ id: string; title: string; employerName: string; descriptionText: string | null; locationText: string | null; contentHash: string | null; dimensions: number | null; disposition: string | null }>;
  if (!candidates.length) return { embedded: 0, remaining: 0 };
  const rows = candidates.map((job) => ({ ...job, text: [job.title,job.employerName,job.locationText ?? '',(job.descriptionText ?? '').slice(0,4200)].filter(Boolean).join('\n') }));
  const timestamp = new Date().toISOString();
  const touch = client.prepare('UPDATE recommendation_job_embeddings SET embedded_at=? WHERE job_posting_id=? AND model_id=?');
  const changed = rows.filter((job) => hash(job.text) !== job.contentHash || job.dimensions !== dimensions);
  const unchanged = rows.filter((job) => hash(job.text) === job.contentHash && job.dimensions === dimensions);
  client.transaction(() => unchanged.forEach((job) => touch.run(timestamp,job.id,MODEL_ID)))();
  const selected = changed.slice(0,Math.max(1,Math.min(24,Math.floor(limit))));
  if (selected.length) {
    const vectors = (await embedTexts(selected.map((job)=>job.text),'search_document')).map((vector) => truncateMatryoshkaEmbedding(vector, dimensions));
    const save = client.prepare('INSERT INTO recommendation_job_embeddings(job_posting_id,model_id,dimensions,embedding,content_hash,embedded_at) VALUES(?,?,?,?,?,?) ON CONFLICT(job_posting_id) DO UPDATE SET model_id=excluded.model_id,dimensions=excluded.dimensions,embedding=excluded.embedding,content_hash=excluded.content_hash,embedded_at=excluded.embedded_at');
    client.transaction(() => selected.forEach((job,index) => save.run(job.id,MODEL_ID,dimensions,vectorBuffer(vectors[index]!),hash(job.text),timestamp)))();
  }
  const remainingInBatch = changed.length - selected.length;
  const remaining = remainingInBatch + (candidates.length === 1200 ? 1 : 0);
  if (selected.length) {
    client.prepare('DELETE FROM recommendation_cache').run();
    enqueueRecommendationTask('recommendation_precompute','recommendation-precompute:semantic:' + randomUUID(),{},5);
  }
  return { embedded: selected.length, remaining };
}

export async function embedRecommendationProfile(): Promise<{ embedded: boolean; profileHash: string }> {
  const client = getDatabase().sqlite;
  const preference = client.prepare('SELECT target_titles_json,search_query,required_keywords_json,preferred_keywords_json,preferred_companies_json,recommendation_embedding_dimensions AS dimensions FROM preferences WHERE id=1').get() as {
    target_titles_json: string; search_query: string; required_keywords_json: string; preferred_keywords_json: string; preferred_companies_json: string; dimensions: number;
  } | undefined;
  const resume = client.prepare('SELECT profile_json FROM resume_profiles WHERE id=1 AND confirmed_at IS NOT NULL').get() as { profile_json: string } | undefined;
  const extract = (value: string | null | undefined): string[] => { try { const parsed: unknown = JSON.parse(value ?? '[]'); return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string').slice(0, 60) : []; } catch { return []; } };
  let profile: Record<string, unknown> = {};
  try { const parsed: unknown = JSON.parse(resume?.profile_json ?? '{}'); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) profile = parsed as Record<string, unknown>; } catch { /* Use settings as the only available profile evidence. */ }
  const skills = extract(Array.isArray(profile.skills) ? JSON.stringify(profile.skills) : typeof profile.skills === 'string' ? JSON.stringify(profile.skills.split(/[,;\n]+/)) : '[]');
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
    ...extract(preference?.target_titles_json), preference?.search_query ?? '',
    ...extract(preference?.required_keywords_json), ...extract(preference?.preferred_keywords_json),
    ...extract(preference?.preferred_companies_json), ...skills, ...experience, ...education, ...resumeText
  ].join('\n').slice(0, MAX_TEXT_LENGTH);
  if (text.trim().length < 8) return { embedded: false, profileHash: '' };
  const profileHash = hash(text);
  const dimensions = preference?.dimensions === 256 ? 256 : 768;
  const current = client.prepare('SELECT profile_hash,dimensions FROM recommendation_profile_embeddings WHERE id=1 AND model_id=?').get(MODEL_ID) as { profile_hash: string; dimensions: number } | undefined;
  if (current?.profile_hash === profileHash && current.dimensions === dimensions) return { embedded: false, profileHash };
  const [fullVector] = await embedTexts([text], 'search_query');
  const vector = truncateMatryoshkaEmbedding(fullVector!, dimensions);
  client.prepare('INSERT INTO recommendation_profile_embeddings(id,model_id,dimensions,embedding,profile_hash,embedded_at) VALUES(1,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET model_id=excluded.model_id,dimensions=excluded.dimensions,embedding=excluded.embedding,profile_hash=excluded.profile_hash,embedded_at=excluded.embedded_at')
    .run(MODEL_ID, dimensions, vectorBuffer(vector), profileHash, new Date().toISOString());
  client.prepare('DELETE FROM recommendation_cache').run();
  enqueueRecommendationTask('recommendation_precompute','recommendation-precompute:profile:' + randomUUID(),{},5);
  return { embedded: true, profileHash };
}

export function getSemanticRecommendationCandidates(limit = 160): Array<{ id: string; similarity: number }> {
  const client = getDatabase().sqlite;
  const profile = client.prepare('SELECT dimensions,embedding FROM recommendation_profile_embeddings WHERE id=1 AND model_id=?').get(MODEL_ID) as { dimensions: number; embedding: Buffer } | undefined;
  if (!profile || profile.dimensions !== selectedDimensions()) return [];
  const preference = client.prepare('SELECT recommendation_semantic_enabled AS enabled FROM preferences WHERE id=1').get() as { enabled: number } | undefined;
  if (!preference?.enabled) return [];
  const queryVector = fromBuffer(profile.embedding, profile.dimensions);
  const rows = client.prepare('SELECT e.job_posting_id AS id,e.dimensions,e.embedding FROM recommendation_job_embeddings e JOIN job_postings j ON j.id=e.job_posting_id WHERE e.model_id=? AND j.status IN (\'active\',\'unknown\',\'stale\') ORDER BY e.embedded_at DESC LIMIT 12000')
    .all(MODEL_ID) as Array<{ id: string; dimensions: number; embedding: Buffer }>;
  return rows.map((row) => ({ id: row.id, similarity: cosine(queryVector, fromBuffer(row.embedding, row.dimensions)) }))
    .filter((row) => row.similarity >= 0.35)
    .sort((a,b) => b.similarity-a.similarity)
    .slice(0, Math.max(1, Math.min(400, Math.floor(limit))));
}

export function getSemanticSimilarityMap(): Map<string, number> {
  return new Map(getSemanticRecommendationCandidates(240).map((item) => [item.id, item.similarity]));
}
