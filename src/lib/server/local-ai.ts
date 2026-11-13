import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { cpus, freemem, platform, totalmem, arch } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { getDataDirectory, getDatabase } from './db/index.js';

const execFileAsync = promisify(execFile);
const GIB = 1024 ** 3;
const MAX_RUNTIME_BYTES = 650 * 1024 * 1024;
const MAX_MODEL_BYTES = 12 * 1024 * 1024 * 1024;

export type LocalAiProvider = 'local' | 'openai';
export type LocalAiPerformanceMode = 'low-memory' | 'balanced' | 'full-power';

export interface LocalAiSettings {
  provider: LocalAiProvider;
  enabled: boolean;
  modelId: string;
  customModelPath: string;
  customModelName: string;
  runtimePath: string;
  performanceMode: LocalAiPerformanceMode;
  contextTokens: number;
  threads: number | null;
  gpuLayers: number;
  maxMemoryPercent: number;
  searchEnabled: boolean;
  searchEndpoint: string;
  setupCompletedAt: string | null;
}

export interface LocalAiHardware {
  platform: string;
  architecture: string;
  cpuModel: string;
  cpuThreads: number;
  totalMemoryBytes: number;
  availableMemoryBytes: number;
  gpu: { name: string; vendor: 'nvidia' | 'amd' | 'intel' | 'apple' | 'unknown'; memoryBytes: number | null; backend: 'cuda' | 'rocm' | 'vulkan' | 'metal' | 'cpu' }[];
}

export interface LocalAiModel {
  id: string;
  name: string;
  description: string;
  repository: string;
  filename: string;
  sizeBytes: number;
  estimatedRuntimeMemoryBytes: number;
  minimumMemoryBytes: number;
  license: string;
  tasks: string[];
  specialist: boolean;
  filePattern?: string;
}

interface LocalAiSettingsRow {
  provider: string;
  enabled: number;
  model_id: string;
  custom_model_path: string | null;
  custom_model_name: string | null;
  runtime_path: string | null;
  performance_mode: string;
  context_tokens: number;
  threads: number | null;
  gpu_layers: number;
  max_memory_percent: number;
  search_enabled: number;
  search_endpoint: string;
  setup_completed_at: string | null;
}

export interface InstallState {
  id: string;
  kind: 'recommended' | 'runtime' | 'model';
  status: 'running' | 'completed' | 'failed';
  phase: string;
  message: string;
  modelId: string | null;
  downloadedBytes: number;
  totalBytes: number | null;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
}

const MODELS: LocalAiModel[] = [
  {
    id: 'qwen35-writing-4b',
    name: 'Qwen3.5 4B · Writing specialist',
    description: 'Writing-tuned Qwen3.5 model for resume tailoring, achievement rewriting, and cover letters. Not trained specifically on Maxer or your personal data.',
    repository: 'Boollm/Qwen3.5-4B-GGUF',
    filename: 'Qwen3.5-4B-Boollm-v2.gguf',
    sizeBytes: 2783446752,
    estimatedRuntimeMemoryBytes: 4800 * 1024 * 1024,
    minimumMemoryBytes: 10 * GIB,
    license: 'Apache-2.0',
    tasks: ['Resume tailoring', 'Cover letters', 'Writing and editing'],
    specialist: true
  },
  {
    id: 'qwen35-general-2b',
    name: 'Qwen3.5 2B · Low-memory general',
    description: 'Smaller general-purpose instruction model for machines with limited memory.',
    repository: 'bartowski/Qwen_Qwen3.5-2B-GGUF',
    filename: 'Qwen3.5-2B-Q4_K_M.gguf',
    sizeBytes: 1400000000,
    estimatedRuntimeMemoryBytes: 3000 * 1024 * 1024,
    minimumMemoryBytes: 6 * GIB,
    license: 'Apache-2.0',
    tasks: ['Resume tailoring', 'Cover letters', 'General assistance'],
    specialist: false
  },
  {
    id: 'qwen35-general-0.8b',
    name: 'Qwen3.5 0.8B · Smallest',
    description: 'Smallest recommended model for low-memory systems. Expect less nuanced rewrites.',
    repository: 'ggml-org/Qwen3.5-0.8B-GGUF',
    filename: 'Qwen3.5-0.8B-Q4_0.gguf',
    sizeBytes: 563000000,
    estimatedRuntimeMemoryBytes: 1500 * 1024 * 1024,
    minimumMemoryBytes: 4 * GIB,
    license: 'Apache-2.0',
    tasks: ['Basic rewriting', 'Short summaries'],
    specialist: false,
    filePattern: '^Qwen3\\.5-0\\.8B-Q4_(?:K_M|0)\\.gguf$'
  },
  {
    id: 'qwen35-general-9b',
    name: 'Qwen3.5 9B · High capability',
    description: 'Larger general-purpose model for systems with substantial memory and a capable GPU.',
    repository: 'openresearchtools/Qwen3.5-9B-GGUF',
    filename: 'Qwen3.5-9B-Q4_K_M.gguf',
    sizeBytes: 5630000000,
    estimatedRuntimeMemoryBytes: 8500 * 1024 * 1024,
    minimumMemoryBytes: 20 * GIB,
    license: 'Apache-2.0',
    tasks: ['Advanced writing', 'General reasoning'],
    specialist: false
  }
];

let hardwareCache: { value: LocalAiHardware; expiresAt: number } | null = null;
let installState: InstallState | null = null;
let localChild: ChildProcess | null = null;
let localPort: number | null = null;
let localApiKey: string | null = null;
let localModelPath: string | null = null;
let localStartPromise: Promise<string> | null = null;
let localIdleTimer: ReturnType<typeof setTimeout> | null = null;
let activeLocalAiRequests = 0;

const LOCAL_AI_IDLE_TIMEOUT_MS = 120_000;

function refreshLocalAiIdleTimer(): void {
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = setTimeout(() => stopLocalAiServer(), LOCAL_AI_IDLE_TIMEOUT_MS);
  localIdleTimer.unref?.();
}

function ensureSettingsRow(): LocalAiSettingsRow {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  client.prepare(
    'INSERT OR IGNORE INTO local_ai_settings (id, provider, enabled, model_id, performance_mode, context_tokens, gpu_layers, max_memory_percent, search_enabled, search_endpoint, created_at, updated_at) VALUES (1, ?, 0, ?, ?, 8192, -1, 65, 0, ?, ?, ?)'
  ).run('local', 'qwen35-writing-4b', 'balanced', 'http://127.0.0.1:8080', timestamp, timestamp);
  return client.prepare('SELECT * FROM local_ai_settings WHERE id = 1').get() as LocalAiSettingsRow;
}

export function getLocalAiSettings(): LocalAiSettings {
  const row = ensureSettingsRow();
  return {
    provider: row.provider === 'openai' ? 'openai' : 'local',
    enabled: Boolean(row.enabled),
    modelId: row.model_id,
    customModelPath: row.custom_model_path ?? '',
    customModelName: row.custom_model_name ?? '',
    runtimePath: row.runtime_path ?? '',
    performanceMode: row.performance_mode as LocalAiPerformanceMode,
    contextTokens: row.context_tokens,
    threads: row.threads,
    gpuLayers: row.gpu_layers,
    maxMemoryPercent: row.max_memory_percent,
    searchEnabled: Boolean(row.search_enabled),
    searchEndpoint: row.search_endpoint,
    setupCompletedAt: row.setup_completed_at
  };
}

function privateDirectory(...parts: string[]): string {
  const directory = join(getDataDirectory(), 'local-ai', ...parts);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch { /* Windows ACLs are managed by the user account. */ }
  return directory;
}

export function getLocalAiModels(): LocalAiModel[] {
  return MODELS.map((model) => ({ ...model }));
}

export function recommendLocalAiModel(hardware: LocalAiHardware): LocalAiModel {
  const availableRam = hardware.availableMemoryBytes || hardware.totalMemoryBytes;
  const bestGpuMemory = Math.max(0, ...hardware.gpu.map((gpu) => gpu.memoryBytes ?? 0));
  if ((hardware.totalMemoryBytes >= 12 * GIB && availableRam >= 6 * GIB) || bestGpuMemory >= 6 * GIB) {
    return MODELS.find((model) => model.id === 'qwen35-writing-4b')!;
  }
  if ((hardware.totalMemoryBytes >= 8 * GIB && availableRam >= 3 * GIB) || bestGpuMemory >= 3 * GIB) {
    return MODELS.find((model) => model.id === 'qwen35-general-2b')!;
  }
  return MODELS.find((model) => model.id === 'qwen35-general-0.8b')!;
}

async function commandOutput(command: string, args: string[], timeout = 1800): Promise<string> {
  try {
    const result = await execFileAsync(command, args, { timeout, windowsHide: true, maxBuffer: 1024 * 1024 });
    return String(result.stdout ?? '').trim();
  } catch {
    return '';
  }
}

function parseGpuVendor(value: string): LocalAiHardware['gpu'][number]['vendor'] {
  const text = value.toLowerCase();
  if (/nvidia|geforce|quadro|tesla/.test(text)) return 'nvidia';
  if (/amd|radeon|advanced micro devices/.test(text)) return 'amd';
  if (/intel|iris|uhd graphics|arc graphics/.test(text)) return 'intel';
  if (/apple|m[1-9] pro|m[1-9] max|m[1-9] ultra/.test(text)) return 'apple';
  return 'unknown';
}

export async function detectLocalAiHardware(force = false): Promise<LocalAiHardware> {
  if (!force && hardwareCache && hardwareCache.expiresAt > Date.now()) return hardwareCache.value;
  const cpuList = cpus();
  const cpuModel = cpuList[0]?.model?.trim() || 'Unknown CPU';
  const totalMemoryBytes = totalmem();
  let availableMemoryBytes = freemem();
  let detectedTotalMemory = totalMemoryBytes;
  let detectedCpuThreads = cpuList.length;
  if (platform() === 'linux') {
    try {
      const fs = await import('node:fs/promises');
      const [memory, memoryLimit, memoryCurrent, cpuQuota] = await Promise.all([
        fs.readFile('/proc/meminfo', 'utf8'),
        fs.readFile('/sys/fs/cgroup/memory.max', 'utf8').catch(() => ''),
        fs.readFile('/sys/fs/cgroup/memory.current', 'utf8').catch(() => ''),
        fs.readFile('/sys/fs/cgroup/cpu.max', 'utf8').catch(() => '')
      ]);
      const available = /^MemAvailable:\s+(\d+)\s+kB/m.exec(memory);
      if (available) availableMemoryBytes = Number(available[1]) * 1024;
      const limit = Number(memoryLimit.trim());
      const current = Number(memoryCurrent.trim());
      if (Number.isSafeInteger(limit) && limit > 0 && limit < detectedTotalMemory && Number.isSafeInteger(current) && current >= 0) {
        detectedTotalMemory = limit;
        availableMemoryBytes = Math.min(availableMemoryBytes, Math.max(0, limit - current));
      }
      const [quota, period] = cpuQuota.trim().split(/\s+/).map(Number);
      if (Number.isFinite(quota) && quota > 0 && Number.isFinite(period) && period > 0) {
        detectedCpuThreads = Math.max(1, Math.min(detectedCpuThreads, Math.ceil(quota / period)));
      }
    } catch { /* Fall back to the host operating-system estimates. */ }
  }

  const gpu: LocalAiHardware['gpu'] = [];
  if (platform() === 'darwin') {
    const output = await commandOutput('system_profiler', ['SPDisplaysDataType', '-json'], 4000);
    try {
      const parsed = JSON.parse(output) as { SPDisplaysDataType?: Array<Record<string, unknown>> };
      for (const item of parsed.SPDisplaysDataType ?? []) {
        const name = String(item.sppci_model ?? item._name ?? 'Apple GPU');
        const memoryText = String(item.spdisplays_vram ?? '');
        const memoryMatch = /(\d+)\s*(GB|MB)/i.exec(memoryText);
        const memoryBytes = memoryMatch
          ? Number(memoryMatch[1]) * (memoryMatch[2]!.toUpperCase() === 'GB' ? GIB : 1024 * 1024)
          : null;
        gpu.push({ name, vendor: parseGpuVendor(name) === 'unknown' ? 'apple' : parseGpuVendor(name), memoryBytes, backend: 'metal' });
      }
    } catch { gpu.push({ name: 'Apple GPU', vendor: 'apple', memoryBytes: null, backend: 'metal' }); }
  } else {
    const nvidia = await commandOutput('nvidia-smi', ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits']);
    if (nvidia) {
      for (const line of nvidia.split(/\r?\n/)) {
        const [name, memory] = line.split(',').map((part) => part.trim());
        const mib = Number(memory);
        gpu.push({ name: name || 'NVIDIA GPU', vendor: 'nvidia', memoryBytes: Number.isFinite(mib) && mib > 0 ? mib * 1024 * 1024 : null, backend: 'cuda' });
      }
    }
    if (gpu.length === 0 && platform() === 'linux') {
      const pci = await commandOutput('lspci', ['-nn'], 1800);
      const displayLines = pci.split(/\r?\n/).filter((line) => /vga compatible controller|3d controller|display controller/i.test(line));
      for (const line of displayLines) {
        const name = line.split(': ').slice(1).join(': ').replace(/\s*\[[0-9a-f]{4}:[0-9a-f]{4}\].*$/i, '').trim() || line;
        const vendor = parseGpuVendor(name);
        gpu.push({ name, vendor, memoryBytes: null, backend: 'cpu' });
      }
    }
    if (gpu.length === 0 && platform() === 'win32') {
      const output = await commandOutput('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress)'], 2500);
      try {
        const parsed = JSON.parse(output) as Array<{ Name?: string; AdapterRAM?: number }> | { Name?: string; AdapterRAM?: number };
        for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
          const name = item.Name ?? 'Unknown GPU';
          gpu.push({ name, vendor: parseGpuVendor(name), memoryBytes: Number(item.AdapterRAM) || null, backend: 'cpu' });
        }
      } catch { /* GPU detection is optional. */ }
    }
    if (gpu.some((device) => device.vendor === 'amd')) {
      const rocm = await commandOutput('rocm-smi', ['--showproductname', '--showmeminfo', 'vram'], 2200);
      if (rocm) {
        const memoryMatch = /(?:Total Memory|VRAM Total)\s*[:=]\s*(\d+)/i.exec(rocm);
        for (const device of gpu.filter((item) => item.vendor === 'amd')) {
          device.backend = 'rocm';
          device.memoryBytes = memoryMatch ? Number(memoryMatch[1]) : null;
        }
      }
    }
    if (gpu.length && gpu.every((device) => device.backend === 'cpu')) {
      const vulkan = await commandOutput(platform() === 'win32' ? 'vulkaninfo.exe' : 'vulkaninfo', ['--summary'], 2200);
      if (vulkan) {
        for (const device of gpu) device.backend = 'vulkan';
      }
    }
  }

  const value: LocalAiHardware = {
    platform: platform(),
    architecture: arch(),
    cpuModel,
    cpuThreads: Math.max(1, detectedCpuThreads),
    totalMemoryBytes: detectedTotalMemory,
    availableMemoryBytes,
    gpu
  };
  hardwareCache = { value, expiresAt: Date.now() + 60_000 };
  return value;
}

function modelFilePath(modelId: string, customPath = getLocalAiSettings().customModelPath): string | null {
  if (modelId === 'custom') {
    if (!customPath) return null;
    const file = resolve(customPath);
    try {
      const info = lstatSync(file);
      return info.isFile() && !info.isSymbolicLink() && file.toLowerCase().endsWith('.gguf') ? file : null;
    } catch { return null; }
  }
  const model = MODELS.find((item) => item.id === modelId);
  if (!model) return null;
  const directory = join(getDataDirectory(), 'local-ai', 'models', model.id);
  try {
    const file = join(directory, model.filename);
    const info = lstatSync(file);
    return info.isFile() && !info.isSymbolicLink() ? file : null;
  } catch { return null; }
}

function runtimeFilePath(settings = getLocalAiSettings()): string | null {
  const configured = settings.runtimePath.trim();
  if (configured) {
    const file = resolve(configured);
    try {
      const info = lstatSync(file);
      if (info.isFile() && !info.isSymbolicLink()) return file;
    } catch { /* Use the managed runtime when a configured path is stale. */ }
  }
  const candidate = join(getDataDirectory(), 'local-ai', 'runtime', process.platform, process.arch, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server');
  try {
    const info = lstatSync(candidate);
    return info.isFile() && !info.isSymbolicLink() ? candidate : null;
  } catch { return null; }
}

export function isLocalAiReady(): boolean {
  const settings = getLocalAiSettings();
  return settings.enabled && Boolean(modelFilePath(settings.modelId, settings.customModelPath)) && Boolean(runtimeFilePath(settings));
}

export function isLocalAiSetupPending(): boolean {
  return getLocalAiSettings().setupCompletedAt === null;
}

function saveSettings(patch: Partial<LocalAiSettings>): LocalAiSettings {
  const current = getLocalAiSettings();
  const next = { ...current, ...patch };
  if (!['local', 'openai'].includes(next.provider)) throw new Error('Choose a supported AI provider.');
  if (!MODELS.some((model) => model.id === next.modelId) && next.modelId !== 'custom') throw new Error('Choose a recommended model or a custom model.');
  if (next.modelId === 'custom' && !next.customModelPath.trim()) throw new Error('Enter the path to a local GGUF model file.');
  if (next.customModelPath.trim()) {
    const file = resolve(next.customModelPath);
    let info;
    try { info = lstatSync(file); } catch { throw new Error('The custom model file could not be found.'); }
    if (!info.isFile() || info.isSymbolicLink() || !file.toLowerCase().endsWith('.gguf')) throw new Error('Custom models must be regular GGUF files, not symlinks or folders.');
    if (info.size < 1024 * 1024 || info.size > MAX_MODEL_BYTES) throw new Error('The custom GGUF must be between 1 MB and 12 GB.');
  }
  if (next.runtimePath.trim()) {
    const file = resolve(next.runtimePath);
    let info;
    try { info = lstatSync(file); } catch { throw new Error('The llama-server executable could not be found.'); }
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('The runtime path must point to a regular executable file.');
  }
  if (!['low-memory', 'balanced', 'full-power'].includes(next.performanceMode)) throw new Error('Choose a supported performance mode.');
  if (![2048, 4096, 8192, 16384, 32768].includes(next.contextTokens)) throw new Error('Choose a supported context length.');
  if (next.threads !== null && (!Number.isInteger(next.threads) || next.threads < 1 || next.threads > 64)) throw new Error('CPU threads must be between 1 and 64, or automatic.');
  if (!Number.isInteger(next.gpuLayers) || next.gpuLayers < -1 || next.gpuLayers > 999) throw new Error('GPU layers must be automatic or between 0 and 999.');
  if (!Number.isInteger(next.maxMemoryPercent) || next.maxMemoryPercent < 25 || next.maxMemoryPercent > 90) throw new Error('Memory usage must be between 25% and 90%.');
  const endpoint = validateLocalSearchEndpoint(next.searchEndpoint);
  if (next.searchEnabled && !endpoint) throw new Error('Local search must use a loopback SearXNG URL such as http://127.0.0.1:8080.');
  if (!endpoint) next.searchEndpoint = 'http://127.0.0.1:8080';

  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE local_ai_settings SET provider = ?, enabled = ?, model_id = ?, custom_model_path = ?, custom_model_name = ?, runtime_path = ?, performance_mode = ?, context_tokens = ?, threads = ?, gpu_layers = ?, max_memory_percent = ?, search_enabled = ?, search_endpoint = ?, setup_completed_at = ?, updated_at = ? WHERE id = 1'
  ).run(next.provider, Number(next.enabled), next.modelId, next.customModelPath || null, next.customModelName.trim().slice(0, 80) || null,
    next.runtimePath || null, next.performanceMode, next.contextTokens, next.threads, next.gpuLayers, next.maxMemoryPercent,
    Number(next.searchEnabled), next.searchEndpoint, next.setupCompletedAt, timestamp);
  if (!next.enabled || next.provider !== 'local' || next.modelId !== current.modelId || next.customModelPath !== current.customModelPath ||
      next.runtimePath !== current.runtimePath || next.contextTokens !== current.contextTokens || next.performanceMode !== current.performanceMode ||
      next.threads !== current.threads || next.gpuLayers !== current.gpuLayers) stopLocalAiServer();
  return getLocalAiSettings();
}

export function updateLocalAiSettings(patch: Partial<LocalAiSettings>): LocalAiSettings {
  return saveSettings(patch);
}

function validateLocalSearchEndpoint(value: string): URL | null {
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const loopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (!loopback || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    return url;
  } catch { return null; }
}

export async function searchLocalSearxng(query: string): Promise<Array<{ title: string; url: string; content: string }>> {
  const settings = getLocalAiSettings();
  if (!settings.searchEnabled) throw new Error('Local search is disabled in Settings.');
  if (query.trim().length < 2 || query.length > 240) throw new Error('Enter a search query between 2 and 240 characters.');
  const base = validateLocalSearchEndpoint(settings.searchEndpoint);
  if (!base) throw new Error('The configured local search endpoint is invalid.');
  const url = new URL('/search', base);
  url.searchParams.set('format', 'json');
  url.searchParams.set('q', query.trim());
  let response: Response;
  try { response = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000), redirect: 'error' }); }
  catch { throw new Error('The local SearXNG service could not be reached.'); }
  if (!response.ok) throw new Error('The local search service returned HTTP ' + response.status + '.');
  const payload = await response.json() as { results?: Array<{ title?: unknown; url?: unknown; content?: unknown; content_type?: unknown }> };
  return (payload.results ?? []).slice(0, 6).flatMap((item) => {
    if (typeof item.title !== 'string' || typeof item.url !== 'string') return [];
    let target: URL;
    try { target = new URL(item.url); } catch { return []; }
    if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) return [];
    return [{
      title: item.title.slice(0, 240),
      url: target.toString().slice(0, 2048),
      content: (typeof item.content === 'string' ? item.content : '').replace(/\s+/g, ' ').slice(0, 1200)
    }];
  });
}

export async function getLocalAiOverview() {
  const settings = getLocalAiSettings();
  const hardware = await detectLocalAiHardware();
  const recommendation = recommendLocalAiModel(hardware);
  const runtime = runtimeFilePath(settings);
  const selectedModelPath = modelFilePath(settings.modelId, settings.customModelPath);
  return {
    settings,
    hardware,
    models: getLocalAiModels(),
    recommendation,
    runtimeInstalled: Boolean(runtime),
    runtimePath: runtime,
    modelInstalled: Boolean(selectedModelPath),
    modelPath: selectedModelPath,
    ready: isLocalAiReady(),
    providerInfo: localAiProviderInfo(),
    running: Boolean(localChild && localChild.exitCode === null),
    install: installState
  };
}

export function getLocalAiInstallState(): InstallState | null {
  return installState;
}

function setInstallState(patch: Partial<InstallState>): void {
  if (installState) installState = { ...installState, ...patch };
}

function safeArchivePath(value: string): boolean {
  const normalized = value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (!normalized || normalized.startsWith('/') || /^[a-zA-Z]:/.test(normalized)) return false;
  return normalized.split('/').every((part) => part !== '..' && part !== '.' && part !== '');
}

async function runTar(args: string[], archive: string, output?: string): Promise<string> {
  const result = await execFileAsync('tar', [...args, archive, ...(output ? ['-C', output] : [])], {
    timeout: 90_000,
    windowsHide: true,
    maxBuffer: 12 * 1024 * 1024
  });
  return String(result.stdout ?? '');
}

function findRuntimeExecutable(directory: string): string | null {
  const wanted = process.platform === 'win32' ? 'llama-server.exe' : 'llama-server';
  const stack = [directory];
  let visited = 0;
  while (stack.length && visited < 4000) {
    const current = stack.pop()!;
    let entries;
    try { entries = readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      visited++;
      if (entry.isSymbolicLink()) continue;
      const full = join(current, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && entry.name === wanted) return full;
      if (visited >= 4000) break;
    }
  }
  return null;
}

function runtimeAssetPattern(hardware: LocalAiHardware): RegExp {
  if (hardware.architecture !== 'arm64' && hardware.architecture !== 'x64') throw new Error('Local AI requires a supported 64-bit CPU architecture.');
  const suffix = hardware.architecture === 'arm64' ? 'arm64' : 'x64';
  if (hardware.platform === 'darwin') return new RegExp('^llama-.*-bin-macos-' + suffix + '\\.tar\\.gz$');
  if (hardware.platform === 'win32') {
    const vendor = hardware.gpu.find((device) => device.vendor !== 'unknown')?.vendor;
    if (vendor === 'nvidia') return new RegExp('^(?:cudart-)?llama-.*-bin-win-cuda-(?:13\\.5|12\\.4)-' + suffix + '\\.zip
    if (vendor === 'amd') return new RegExp('^llama-.*-bin-win-rocm-10\\.0-' + suffix + '\\.zip$');
    if (vendor === 'intel' && hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-win-vulkan-' + suffix + '\\.zip$');
    return new RegExp('^llama-.*-bin-win-cpu-' + suffix + '\\.zip$');
  }
  if (hardware.platform === 'linux') {
    const vendor = hardware.gpu.find((device) => device.vendor !== 'unknown')?.vendor;
    if (vendor === 'nvidia') return new RegExp('^(?:cudart-)?llama-.*-bin-ubuntu-cuda-(?:13\\.5|12\\.8)-' + suffix + '\\.tar\\.gz
    if (vendor === 'amd' && hardware.gpu.some((device) => device.backend === 'rocm')) return new RegExp('^llama-.*-bin-ubuntu-rocm-10\\.0-' + suffix + '\\.tar\\.gz$');
    if (hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-ubuntu-vulkan-' + suffix + '\\.tar\\.gz$');
    return new RegExp('^llama-.*-bin-ubuntu-' + suffix + '\\.tar\\.gz$');
  }
  throw new Error('No recommended local AI runtime is available for this operating system and CPU architecture.');
}

async function downloadVerified(
  url: string,
  destination: string,
  expectedSha256: string,
  maximumBytes: number,
  onProgress: (downloaded: number, total: number | null) => void
): Promise<void> {
  const response = await fetch(url, { headers: { 'user-agent': 'Maxer-local-ai-installer' }, signal: AbortSignal.timeout(30 * 60 * 1000), redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error('The download server returned HTTP ' + response.status + '.');
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'huggingface.co', 'cdn-lfs.huggingface.co', 'cas-bridge.xethub.hf.co', 'hf.co'].some((host) => finalUrl.hostname === host || finalUrl.hostname.endsWith('.' + host))) {
    throw new Error('The download redirected to an untrusted host.');
  }
  const totalHeader = Number(response.headers.get('content-length'));
  const total = Number.isSafeInteger(totalHeader) && totalHeader > 0 ? totalHeader : null;
  if (total !== null && total > maximumBytes) throw new Error('The download exceeds Maxer’s configured size limit.');
  const hash = createHash('sha256');
  let downloaded = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > maximumBytes) return callback(new Error('The download exceeded Maxer’s configured size limit.'));
      hash.update(chunk);
      onProgress(downloaded, total);
      callback(null, chunk);
    }
  });
  try {
    await pipeline(Readable.fromWeb(response.body as never), meter, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  } catch (error) {
    rmSync(destination, { force: true });
    throw error;
  }
  if (hash.digest('hex') !== expectedSha256.toLowerCase()) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file failed its SHA-256 integrity check.');
  }
  if (total !== null && downloaded !== total) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file was incomplete.');
  }
}

async function installRuntime(): Promise<void> {
  const hardware = await detectLocalAiHardware(true);
  setInstallState({ phase: 'runtime', message: 'Finding the matching official llama.cpp runtime…', downloadedBytes: 0, totalBytes: null });
  const releaseResponse = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Maxer-local-ai-installer' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!releaseResponse.ok) throw new Error('The official llama.cpp release list could not be reached.');
  const releases = await releaseResponse.json() as Array<{ tag_name: string; draft: boolean; assets: Array<{ name: string; browser_download_url: string; size: number; digest?: string | null }> }>;
  const release = releases.find((item) => !item.draft && item.assets?.length);
  if (!release) throw new Error('No official llama.cpp release is currently available.');
  const pattern = runtimeAssetPattern(hardware);
  const asset = release.assets.find((item) => pattern.test(item.name) && item.digest?.startsWith('sha256:'));
  if (!asset) throw new Error('A verified llama.cpp runtime is not published for the detected hardware. Choose a custom llama-server executable in Settings.');
  if (asset.size > MAX_RUNTIME_BYTES) throw new Error('The selected runtime archive is larger than Maxer allows.');
  const tempRoot = privateDirectory('tmp');
  const archive = join(tempRoot, randomUUID() + (asset.name.endsWith('.zip') ? '.zip' : '.tar.gz'));
  const extraction = join(tempRoot, randomUUID());
  mkdirSync(extraction, { recursive: true, mode: 0o700 });
  try {
    setInstallState({ message: 'Downloading the official runtime (' + release.tag_name + ')…', totalBytes: asset.size });
    await downloadVerified(asset.browser_download_url, archive, asset.digest!.slice('sha256:'.length), MAX_RUNTIME_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    setInstallState({ message: 'Checking archive contents and extracting the runtime…', downloadedBytes: asset.size, totalBytes: asset.size });
    const listing = (await runTar(['-tf'], archive)).split(/\r?\n/).filter(Boolean);
    if (!listing.length || listing.length > 10000 || listing.some((name) => !safeArchivePath(name))) throw new Error('The runtime archive contains unsafe or unexpected paths.');
    const verbose = (await runTar(['-tvf'], archive)).split(/\r?\n/).filter(Boolean);
    if (verbose.some((line) => !['-', 'd'].includes(line[0] ?? ''))) throw new Error('The runtime archive contains links or special files; extraction was stopped.');
    await execFileAsync('tar', ['-xf', archive, '-C', extraction, '--no-same-owner', '--no-same-permissions'], {
      timeout: 120_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024
    });
    const executable = findRuntimeExecutable(extraction);
    if (!executable) throw new Error('The verified archive did not contain llama-server.');
    const runtimeDirectory = privateDirectory('runtime', hardware.platform, hardware.architecture);
    const finalDirectory = join(runtimeDirectory, release.tag_name);
    const staging = join(runtimeDirectory, release.tag_name + '.installing');
    rmSync(staging, { recursive: true, force: true });
    renameSync(extraction, staging);
    rmSync(finalDirectory, { recursive: true, force: true });
    renameSync(staging, finalDirectory);
    const installedExecutable = findRuntimeExecutable(finalDirectory);
    if (!installedExecutable) throw new Error('The installed runtime executable could not be located.');
    if (process.platform !== 'win32') chmodSync(installedExecutable, 0o700);
    saveSettings({ runtimePath: installedExecutable });
    setInstallState({ message: 'Runtime installed and verified (' + release.tag_name + ').' });
  } finally {
    rmSync(archive, { force: true });
    rmSync(extraction, { recursive: true, force: true });
  }
}

async function resolveModelFile(model: LocalAiModel): Promise<{ revision: string; filename: string; url: string; sha256: string; size: number }> {
  const metadataResponse = await fetch('https://huggingface.co/api/models/' + model.repository, {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!metadataResponse.ok) throw new Error('The model repository could not be verified on Hugging Face.');
  const metadata = await metadataResponse.json() as { sha?: string; cardData?: { license?: string }; tags?: string[]; gated?: boolean };
  if (!metadata.sha || metadata.gated) throw new Error('The selected model is gated or has no immutable revision.');
  const declaredLicense = (metadata.cardData?.license ?? metadata.tags?.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '').toLowerCase();
  if (declaredLicense !== 'apache-2.0' || model.license.toLowerCase() !== 'apache-2.0') throw new Error('The model license could not be verified as Apache 2.0.');
  const treeResponse = await fetch('https://huggingface.co/api/models/' + model.repository + '/tree/' + metadata.sha + '?recursive=false&expand=true', {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!treeResponse.ok) throw new Error('The model file metadata could not be verified.');
  const files = await treeResponse.json() as Array<{ type?: string; path?: string; size?: number; lfs?: { oid?: string; size?: number } }>;
  const file = files.find((item) => item.type === 'file' && (item.path === model.filename || (model.filePattern && new RegExp(model.filePattern).test(item.path ?? ''))));
  if (!file?.path || !file.lfs?.oid?.startsWith('sha256:')) throw new Error('The selected GGUF file has no verifiable SHA-256 metadata.');
  const size = file.lfs.size ?? file.size ?? 0;
  if (!Number.isSafeInteger(size) || size < 1024 * 1024 || size > MAX_MODEL_BYTES) throw new Error('The selected GGUF file is outside Maxer’s size limits.');
  return {
    revision: metadata.sha,
    filename: basename(file.path),
    url: 'https://huggingface.co/' + model.repository + '/resolve/' + metadata.sha + '/' + encodeURIComponent(basename(file.path)),
    sha256: file.lfs.oid.slice('sha256:'.length),
    size
  };
}

async function installModel(modelId: string): Promise<void> {
  const model = MODELS.find((item) => item.id === modelId);
  if (!model) throw new Error('Choose one of Maxer’s recommended models.');
  const resolved = await resolveModelFile(model);
  const directory = privateDirectory('models', model.id);
  const destination = join(directory, resolved.filename);
  const temporary = join(directory, randomUUID() + '.download');
  setInstallState({
    phase: 'model',
    message: 'Downloading ' + model.name + ' (' + (resolved.size / GIB).toFixed(2) + ' GiB)…',
    modelId,
    downloadedBytes: 0,
    totalBytes: resolved.size
  });
  try {
    await downloadVerified(resolved.url, temporary, resolved.sha256, MAX_MODEL_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    const header = await import('node:fs/promises').then((fs) => fs.open(temporary, 'r'));
    try {
      const magic = Buffer.alloc(4);
      await header.read(magic, 0, 4, 0);
      if (magic.toString('ascii') !== 'GGUF') throw new Error('The downloaded model is not a valid GGUF file.');
    } finally { await header.close(); }
    if (existsSync(destination)) rmSync(destination, { force: true });
    renameSync(temporary, destination);
    setInstallState({ message: model.name + ' installed and checksum-verified.' });
  } finally { rmSync(temporary, { force: true }); }
}

export async function startLocalAiInstall(kind: 'recommended' | 'runtime' | 'model', modelId?: string): Promise<InstallState> {
  if (installState?.status === 'running') throw new Error('A local AI installation is already running.');
  const chosen = modelId ?? (await recommendLocalAiModelForCurrentHardware()).id;
  if (kind !== 'runtime' && !MODELS.some((model) => model.id === chosen)) throw new Error('Choose a supported recommended model.');
  installState = {
    id: randomUUID(), kind, status: 'running', phase: 'starting', message: 'Preparing local AI installation…',
    modelId: kind === 'runtime' ? null : chosen, downloadedBytes: 0, totalBytes: null, error: null,
    startedAt: new Date().toISOString(), completedAt: null
  };
  void (async () => {
    try {
      if (kind === 'recommended' || kind === 'runtime') await installRuntime();
      if (kind === 'recommended' || kind === 'model') await installModel(chosen);
      if (kind === 'recommended') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: new Date().toISOString() });
      } else if (kind === 'model') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? new Date().toISOString() });
      }
      setInstallState({ status: 'completed', phase: 'complete', message: 'Local AI is installed and ready.', completedAt: new Date().toISOString() });
    } catch (error) {
      setInstallState({
        status: 'failed', phase: 'failed',
        message: error instanceof Error ? error.message : 'Local AI installation failed.',
        error: error instanceof Error ? error.message : 'Local AI installation failed.',
        completedAt: new Date().toISOString()
      });
    }
  })();
  return installState;
}

async function recommendLocalAiModelForCurrentHardware(): Promise<LocalAiModel> {
  return recommendLocalAiModel(await detectLocalAiHardware());
}

function getRuntimeArguments(modelPath: string, port: number, apiKey: string, settings: LocalAiSettings, hardware: LocalAiHardware): string[] {
  const cpuThreads = hardware.cpuThreads;
  const threads = settings.threads ?? (settings.performanceMode === 'low-memory' ? Math.max(1, Math.floor(cpuThreads / 2)) : settings.performanceMode === 'balanced' ? Math.max(1, cpuThreads - 1) : cpuThreads);
  const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096) :
    settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
  const batch = settings.performanceMode === 'low-memory' ? 32 : settings.performanceMode === 'balanced' ? 128 : 512;
  const hasAccelerator = hardware.gpu.some((device) => device.backend !== 'cpu');
  const gpuLayers = settings.gpuLayers === -1 ? (hasAccelerator ? 99 : 0) : settings.gpuLayers;
  const gpuMemoryBytes = Math.max(0, ...hardware.gpu.map((device) => device.memoryBytes ?? 0));
  const reserveMiB = gpuMemoryBytes > 0
    ? Math.max(1024, Math.floor(gpuMemoryBytes * (100 - settings.maxMemoryPercent) / 100 / (1024 * 1024)))
    : 1024;
  const cacheType = settings.performanceMode === 'low-memory' ? 'q4_0' : settings.performanceMode === 'balanced' ? 'q8_0' : 'f16';
  return [
    '--model', modelPath,
    '--host', '127.0.0.1',
    '--port', String(port),
    '--api-key', apiKey,
    '--ctx-size', String(context),
    '--threads', String(threads),
    '--threads-batch', String(threads),
    '--batch-size', String(batch),
    '--ubatch-size', String(Math.min(128, batch)),
    '--parallel', '1',
    '--no-webui',
    '--n-gpu-layers', String(gpuLayers),
    '--cache-type-k', cacheType,
    '--cache-type-v', cacheType,
    '--flash-attn', 'on',
    '--jinja',
    '--fit', 'on',
    '--fit-target', String(reserveMiB)
  ];
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolvePromise());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
  if (!port) throw new Error('A local inference port could not be allocated.');
  return port;
}

export function stopLocalAiServer(): void {
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  const child = localChild;
  localChild = null;
  localPort = null;
  localApiKey = null;
  localModelPath = null;
  localStartPromise = null;
  if (child && child.exitCode === null) child.kill('SIGTERM');
}

async function startLocalAiServer(): Promise<string> {
  const settings = getLocalAiSettings();
  if (!settings.enabled || settings.provider !== 'local') throw new Error('Enable the local AI provider in Settings first.');
  const modelPath = modelFilePath(settings.modelId, settings.customModelPath);
  if (!modelPath) throw new Error('The selected model is not installed. Install it or choose a valid custom GGUF file in Settings.');
  const executable = runtimeFilePath(settings);
  if (!executable) throw new Error('llama.cpp is not installed. Install the recommended runtime in Settings.');
  const hardware = await detectLocalAiHardware();
  const port = await freePort();
  const key = randomUUID().replace(/-/g, '');
  const args = getRuntimeArguments(modelPath, port, key, settings, hardware);
  const child = spawn(executable, args, {
    cwd: dirname(executable),
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, GGML_LOG_LEVEL: 'error' }
  });
  localChild = child;
  localPort = port;
  localApiKey = key;
  localModelPath = modelPath;
  child.once('exit', () => {
    if (localChild === child) {
      localChild = null;
      localPort = null;
      localApiKey = null;
      localModelPath = null;
    }
  });
  child.once('error', () => {
    if (localChild === child) stopLocalAiServer();
  });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The local model process stopped during startup. Check the selected runtime and model compatibility.');
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(2500) });
      if (response.ok) return 'http://127.0.0.1:' + port + '/v1';
    } catch { /* Wait for the model to finish loading. */ }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  stopLocalAiServer();
  throw new Error('The local model did not finish loading within three minutes. Try a smaller model or a lower-memory setting.');
}

async function ensureLocalAiServer(): Promise<string> {
  const modelPath = modelFilePath(getLocalAiSettings().modelId, getLocalAiSettings().customModelPath);
  if (localChild && localChild.exitCode === null && localPort && localModelPath === modelPath) return 'http://127.0.0.1:' + localPort + '/v1';
  if (localStartPromise) return localStartPromise;
  localStartPromise = startLocalAiServer().finally(() => { localStartPromise = null; });
  return localStartPromise;
}

export async function completeLocalAi(messages: Array<{ role: 'system' | 'user'; content: string }>, jsonSchema: Record<string, unknown>): Promise<string> {
  const baseUrl = await ensureLocalAiServer();
  const key = localApiKey;
  if (!key) throw new Error('The local inference session is no longer available.');
  activeLocalAiRequests += 1;
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  try {
    const settings = getLocalAiSettings();
    const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096)
      : settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
    const maxTokens = Math.min(
      settings.performanceMode === 'low-memory' ? 1800 : settings.performanceMode === 'balanced' ? 3500 : 6500,
      Math.max(512, context - 2048)
    );
    const response = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: 'local-model',
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'maxer_document', strict: true, schema: jsonSchema } }
      })
    });
    if (!response.ok) throw new Error('The local model returned HTTP ' + response.status + '. Your draft has not been changed.');
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('The local model returned no document. Your draft has not been changed.');
    return content;
  } catch (error) {
    if (error instanceof Error && /local model returned HTTP|returned no document/.test(error.message)) throw error;
    throw new Error('The local model could not be reached. Your draft has not been changed.');
  } finally {
    activeLocalAiRequests = Math.max(0, activeLocalAiRequests - 1);
    if (activeLocalAiRequests === 0) refreshLocalAiIdleTimer();
  }
}
export async function testLocalAi(): Promise<{ ok: true; model: string; response: string }> {
  const content = await completeLocalAi([
    { role: 'system', content: 'Reply with one short sentence.' },
    { role: 'user', content: 'Say that Maxer local AI is ready.' }
  ], { type: 'object', properties: { response: { type: 'string' } }, required: ['response'], additionalProperties: false });
  return { ok: true, model: getLocalAiSettings().modelId, response: content.slice(0, 300) };
}

export function localAiProviderInfo(): { provider: LocalAiProvider; label: string; available: boolean; searchEnabled: boolean } {
  const settings = getLocalAiSettings();
  const localAvailable = isLocalAiReady();
  const openAiAvailable = Boolean(process.env.MAXER_OPENAI_API_KEY?.trim());
  const provider = settings.provider;
  return {
    provider,
    label: provider === 'local' ? 'Local AI' : 'OpenAI',
    available: settings.enabled && (provider === 'local' ? localAvailable : openAiAvailable),
    searchEnabled: settings.searchEnabled
  };
}

export function removeManagedLocalAiFiles(): void {
  if (installState?.status === 'running') throw new Error('Wait for the current installation to finish before removing local AI files.');
  stopLocalAiServer();
  const settings = getLocalAiSettings();
  const root = resolve(getDataDirectory(), 'local-ai');
  for (const directoryName of ['models', 'runtime']) {
    const target = join(root, directoryName);
    try {
      const info = lstatSync(target);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Refusing to remove an unexpected local AI storage path.');
      rmSync(target, { recursive: true, force: true });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
  const managedRuntime = join(root, 'runtime');
  const runtimePath = settings.runtimePath ? resolve(settings.runtimePath) : '';
  const runtimeRelative = runtimePath ? relative(managedRuntime, runtimePath) : '';
  const runtimeIsManaged = Boolean(runtimePath) && Boolean(runtimeRelative) && runtimeRelative !== '..' &&
    !runtimeRelative.startsWith('../') && !runtimeRelative.startsWith('..\\') && !isAbsolute(runtimeRelative);
  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE local_ai_settings SET enabled = ?, runtime_path = ?, updated_at = ? WHERE id = 1'
  ).run(Number(settings.provider === 'openai' && settings.enabled), runtimeIsManaged ? null : (settings.runtimePath || null), timestamp);
  installState = null;
}

export function acknowledgeLocalAiSetup(): LocalAiSettings {
  return saveSettings({ setupCompletedAt: new Date().toISOString() });
}

process.once('exit', stopLocalAiServer);
);
    if (vendor === 'amd') return new RegExp('^llama-.*-bin-win-rocm-10\\.0-' + suffix + '\\.zip$');
    if (vendor === 'intel' && hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-win-vulkan-' + suffix + '\\.zip$');
    return new RegExp('^llama-.*-bin-win-cpu-' + suffix + '\\.zip$');
  }
  if (hardware.platform === 'linux') {
    const vendor = hardware.gpu.find((device) => device.vendor !== 'unknown')?.vendor;
    if (vendor === 'nvidia') return new RegExp('^llama-.*-bin-ubuntu-cuda-(?:13\\.5|12\\.8)-' + suffix + '\\.tar\\.gz$');
    if (vendor === 'amd' && hardware.gpu.some((device) => device.backend === 'rocm')) return new RegExp('^llama-.*-bin-ubuntu-rocm-10\\.0-' + suffix + '\\.tar\\.gz$');
    if (hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-ubuntu-vulkan-' + suffix + '\\.tar\\.gz$');
    return new RegExp('^llama-.*-bin-ubuntu-' + suffix + '\\.tar\\.gz$');
  }
  throw new Error('No recommended local AI runtime is available for this operating system and CPU architecture.');
}

async function downloadVerified(
  url: string,
  destination: string,
  expectedSha256: string,
  maximumBytes: number,
  onProgress: (downloaded: number, total: number | null) => void
): Promise<void> {
  const response = await fetch(url, { headers: { 'user-agent': 'Maxer-local-ai-installer' }, signal: AbortSignal.timeout(30 * 60 * 1000), redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error('The download server returned HTTP ' + response.status + '.');
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'huggingface.co', 'cdn-lfs.huggingface.co', 'cas-bridge.xethub.hf.co', 'hf.co'].some((host) => finalUrl.hostname === host || finalUrl.hostname.endsWith('.' + host))) {
    throw new Error('The download redirected to an untrusted host.');
  }
  const totalHeader = Number(response.headers.get('content-length'));
  const total = Number.isSafeInteger(totalHeader) && totalHeader > 0 ? totalHeader : null;
  if (total !== null && total > maximumBytes) throw new Error('The download exceeds Maxer’s configured size limit.');
  const hash = createHash('sha256');
  let downloaded = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > maximumBytes) return callback(new Error('The download exceeded Maxer’s configured size limit.'));
      hash.update(chunk);
      onProgress(downloaded, total);
      callback(null, chunk);
    }
  });
  try {
    await pipeline(Readable.fromWeb(response.body as never), meter, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  } catch (error) {
    rmSync(destination, { force: true });
    throw error;
  }
  if (hash.digest('hex') !== expectedSha256.toLowerCase()) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file failed its SHA-256 integrity check.');
  }
  if (total !== null && downloaded !== total) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file was incomplete.');
  }
}

async function installRuntime(): Promise<void> {
  const hardware = await detectLocalAiHardware(true);
  setInstallState({ phase: 'runtime', message: 'Finding the matching official llama.cpp runtime…', downloadedBytes: 0, totalBytes: null });
  const releaseResponse = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Maxer-local-ai-installer' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!releaseResponse.ok) throw new Error('The official llama.cpp release list could not be reached.');
  const releases = await releaseResponse.json() as Array<{ tag_name: string; draft: boolean; assets: Array<{ name: string; browser_download_url: string; size: number; digest?: string | null }> }>;
  const release = releases.find((item) => !item.draft && item.assets?.length);
  if (!release) throw new Error('No official llama.cpp release is currently available.');
  const pattern = runtimeAssetPattern(hardware);
  const asset = release.assets.find((item) => pattern.test(item.name) && item.digest?.startsWith('sha256:'));
  if (!asset) throw new Error('A verified llama.cpp runtime is not published for the detected hardware. Choose a custom llama-server executable in Settings.');
  if (asset.size > MAX_RUNTIME_BYTES) throw new Error('The selected runtime archive is larger than Maxer allows.');
  const tempRoot = privateDirectory('tmp');
  const archive = join(tempRoot, randomUUID() + (asset.name.endsWith('.zip') ? '.zip' : '.tar.gz'));
  const extraction = join(tempRoot, randomUUID());
  mkdirSync(extraction, { recursive: true, mode: 0o700 });
  try {
    setInstallState({ message: 'Downloading the official runtime (' + release.tag_name + ')…', totalBytes: asset.size });
    await downloadVerified(asset.browser_download_url, archive, asset.digest!.slice('sha256:'.length), MAX_RUNTIME_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    setInstallState({ message: 'Checking archive contents and extracting the runtime…', downloadedBytes: asset.size, totalBytes: asset.size });
    const listing = (await runTar(['-tf'], archive)).split(/\r?\n/).filter(Boolean);
    if (!listing.length || listing.length > 10000 || listing.some((name) => !safeArchivePath(name))) throw new Error('The runtime archive contains unsafe or unexpected paths.');
    const verbose = (await runTar(['-tvf'], archive)).split(/\r?\n/).filter(Boolean);
    if (verbose.some((line) => !['-', 'd'].includes(line[0] ?? ''))) throw new Error('The runtime archive contains links or special files; extraction was stopped.');
    await execFileAsync('tar', ['-xf', archive, '-C', extraction, '--no-same-owner', '--no-same-permissions'], {
      timeout: 120_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024
    });
    const executable = findRuntimeExecutable(extraction);
    if (!executable) throw new Error('The verified archive did not contain llama-server.');
    const runtimeDirectory = privateDirectory('runtime', hardware.platform, hardware.architecture);
    const finalDirectory = join(runtimeDirectory, release.tag_name);
    const staging = join(runtimeDirectory, release.tag_name + '.installing');
    rmSync(staging, { recursive: true, force: true });
    renameSync(extraction, staging);
    rmSync(finalDirectory, { recursive: true, force: true });
    renameSync(staging, finalDirectory);
    const installedExecutable = findRuntimeExecutable(finalDirectory);
    if (!installedExecutable) throw new Error('The installed runtime executable could not be located.');
    if (process.platform !== 'win32') chmodSync(installedExecutable, 0o700);
    saveSettings({ runtimePath: installedExecutable });
    setInstallState({ message: 'Runtime installed and verified (' + release.tag_name + ').' });
  } finally {
    rmSync(archive, { force: true });
    rmSync(extraction, { recursive: true, force: true });
  }
}

async function resolveModelFile(model: LocalAiModel): Promise<{ revision: string; filename: string; url: string; sha256: string; size: number }> {
  const metadataResponse = await fetch('https://huggingface.co/api/models/' + model.repository, {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!metadataResponse.ok) throw new Error('The model repository could not be verified on Hugging Face.');
  const metadata = await metadataResponse.json() as { sha?: string; cardData?: { license?: string }; tags?: string[]; gated?: boolean };
  if (!metadata.sha || metadata.gated) throw new Error('The selected model is gated or has no immutable revision.');
  const declaredLicense = (metadata.cardData?.license ?? metadata.tags?.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '').toLowerCase();
  if (declaredLicense !== 'apache-2.0' || model.license.toLowerCase() !== 'apache-2.0') throw new Error('The model license could not be verified as Apache 2.0.');
  const treeResponse = await fetch('https://huggingface.co/api/models/' + model.repository + '/tree/' + metadata.sha + '?recursive=false&expand=true', {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!treeResponse.ok) throw new Error('The model file metadata could not be verified.');
  const files = await treeResponse.json() as Array<{ type?: string; path?: string; size?: number; lfs?: { oid?: string; size?: number } }>;
  const file = files.find((item) => item.type === 'file' && (item.path === model.filename || (model.filePattern && new RegExp(model.filePattern).test(item.path ?? ''))));
  if (!file?.path || !file.lfs?.oid?.startsWith('sha256:')) throw new Error('The selected GGUF file has no verifiable SHA-256 metadata.');
  const size = file.lfs.size ?? file.size ?? 0;
  if (!Number.isSafeInteger(size) || size < 1024 * 1024 || size > MAX_MODEL_BYTES) throw new Error('The selected GGUF file is outside Maxer’s size limits.');
  return {
    revision: metadata.sha,
    filename: basename(file.path),
    url: 'https://huggingface.co/' + model.repository + '/resolve/' + metadata.sha + '/' + encodeURIComponent(basename(file.path)),
    sha256: file.lfs.oid.slice('sha256:'.length),
    size
  };
}

async function installModel(modelId: string): Promise<void> {
  const model = MODELS.find((item) => item.id === modelId);
  if (!model) throw new Error('Choose one of Maxer’s recommended models.');
  const resolved = await resolveModelFile(model);
  const directory = privateDirectory('models', model.id);
  const destination = join(directory, resolved.filename);
  const temporary = join(directory, randomUUID() + '.download');
  setInstallState({
    phase: 'model',
    message: 'Downloading ' + model.name + ' (' + (resolved.size / GIB).toFixed(2) + ' GiB)…',
    modelId,
    downloadedBytes: 0,
    totalBytes: resolved.size
  });
  try {
    await downloadVerified(resolved.url, temporary, resolved.sha256, MAX_MODEL_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    const header = await import('node:fs/promises').then((fs) => fs.open(temporary, 'r'));
    try {
      const magic = Buffer.alloc(4);
      await header.read(magic, 0, 4, 0);
      if (magic.toString('ascii') !== 'GGUF') throw new Error('The downloaded model is not a valid GGUF file.');
    } finally { await header.close(); }
    if (existsSync(destination)) rmSync(destination, { force: true });
    renameSync(temporary, destination);
    setInstallState({ message: model.name + ' installed and checksum-verified.' });
  } finally { rmSync(temporary, { force: true }); }
}

export async function startLocalAiInstall(kind: 'recommended' | 'runtime' | 'model', modelId?: string): Promise<InstallState> {
  if (installState?.status === 'running') throw new Error('A local AI installation is already running.');
  const chosen = modelId ?? (await recommendLocalAiModelForCurrentHardware()).id;
  if (kind !== 'runtime' && !MODELS.some((model) => model.id === chosen)) throw new Error('Choose a supported recommended model.');
  installState = {
    id: randomUUID(), kind, status: 'running', phase: 'starting', message: 'Preparing local AI installation…',
    modelId: kind === 'runtime' ? null : chosen, downloadedBytes: 0, totalBytes: null, error: null,
    startedAt: new Date().toISOString(), completedAt: null
  };
  void (async () => {
    try {
      if (kind === 'recommended' || kind === 'runtime') await installRuntime();
      if (kind === 'recommended' || kind === 'model') await installModel(chosen);
      if (kind === 'recommended') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: new Date().toISOString() });
      } else if (kind === 'model') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? new Date().toISOString() });
      }
      setInstallState({ status: 'completed', phase: 'complete', message: 'Local AI is installed and ready.', completedAt: new Date().toISOString() });
    } catch (error) {
      setInstallState({
        status: 'failed', phase: 'failed',
        message: error instanceof Error ? error.message : 'Local AI installation failed.',
        error: error instanceof Error ? error.message : 'Local AI installation failed.',
        completedAt: new Date().toISOString()
      });
    }
  })();
  return installState;
}

async function recommendLocalAiModelForCurrentHardware(): Promise<LocalAiModel> {
  return recommendLocalAiModel(await detectLocalAiHardware());
}

function getRuntimeArguments(modelPath: string, port: number, apiKey: string, settings: LocalAiSettings, hardware: LocalAiHardware): string[] {
  const cpuThreads = hardware.cpuThreads;
  const threads = settings.threads ?? (settings.performanceMode === 'low-memory' ? Math.max(1, Math.floor(cpuThreads / 2)) : settings.performanceMode === 'balanced' ? Math.max(1, cpuThreads - 1) : cpuThreads);
  const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096) :
    settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
  const batch = settings.performanceMode === 'low-memory' ? 32 : settings.performanceMode === 'balanced' ? 128 : 512;
  const hasAccelerator = hardware.gpu.some((device) => device.backend !== 'cpu');
  const gpuLayers = settings.gpuLayers === -1 ? (hasAccelerator ? 99 : 0) : settings.gpuLayers;
  const gpuMemoryBytes = Math.max(0, ...hardware.gpu.map((device) => device.memoryBytes ?? 0));
  const reserveMiB = gpuMemoryBytes > 0
    ? Math.max(1024, Math.floor(gpuMemoryBytes * (100 - settings.maxMemoryPercent) / 100 / (1024 * 1024)))
    : 1024;
  const cacheType = settings.performanceMode === 'low-memory' ? 'q4_0' : settings.performanceMode === 'balanced' ? 'q8_0' : 'f16';
  return [
    '--model', modelPath,
    '--host', '127.0.0.1',
    '--port', String(port),
    '--api-key', apiKey,
    '--ctx-size', String(context),
    '--threads', String(threads),
    '--threads-batch', String(threads),
    '--batch-size', String(batch),
    '--ubatch-size', String(Math.min(128, batch)),
    '--parallel', '1',
    '--no-webui',
    '--n-gpu-layers', String(gpuLayers),
    '--cache-type-k', cacheType,
    '--cache-type-v', cacheType,
    '--flash-attn', 'on',
    '--jinja',
    '--fit', 'on',
    '--fit-target', String(reserveMiB)
  ];
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolvePromise());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
  if (!port) throw new Error('A local inference port could not be allocated.');
  return port;
}

export function stopLocalAiServer(): void {
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  const child = localChild;
  localChild = null;
  localPort = null;
  localApiKey = null;
  localModelPath = null;
  localStartPromise = null;
  if (child && child.exitCode === null) child.kill('SIGTERM');
}

async function startLocalAiServer(): Promise<string> {
  const settings = getLocalAiSettings();
  if (!settings.enabled || settings.provider !== 'local') throw new Error('Enable the local AI provider in Settings first.');
  const modelPath = modelFilePath(settings.modelId, settings.customModelPath);
  if (!modelPath) throw new Error('The selected model is not installed. Install it or choose a valid custom GGUF file in Settings.');
  const executable = runtimeFilePath(settings);
  if (!executable) throw new Error('llama.cpp is not installed. Install the recommended runtime in Settings.');
  const hardware = await detectLocalAiHardware();
  const port = await freePort();
  const key = randomUUID().replace(/-/g, '');
  const args = getRuntimeArguments(modelPath, port, key, settings, hardware);
  const child = spawn(executable, args, {
    cwd: dirname(executable),
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, GGML_LOG_LEVEL: 'error' }
  });
  localChild = child;
  localPort = port;
  localApiKey = key;
  localModelPath = modelPath;
  child.once('exit', () => {
    if (localChild === child) {
      localChild = null;
      localPort = null;
      localApiKey = null;
      localModelPath = null;
    }
  });
  child.once('error', () => {
    if (localChild === child) stopLocalAiServer();
  });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The local model process stopped during startup. Check the selected runtime and model compatibility.');
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(2500) });
      if (response.ok) return 'http://127.0.0.1:' + port + '/v1';
    } catch { /* Wait for the model to finish loading. */ }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  stopLocalAiServer();
  throw new Error('The local model did not finish loading within three minutes. Try a smaller model or a lower-memory setting.');
}

async function ensureLocalAiServer(): Promise<string> {
  const modelPath = modelFilePath(getLocalAiSettings().modelId, getLocalAiSettings().customModelPath);
  if (localChild && localChild.exitCode === null && localPort && localModelPath === modelPath) return 'http://127.0.0.1:' + localPort + '/v1';
  if (localStartPromise) return localStartPromise;
  localStartPromise = startLocalAiServer().finally(() => { localStartPromise = null; });
  return localStartPromise;
}

export async function completeLocalAi(messages: Array<{ role: 'system' | 'user'; content: string }>, jsonSchema: Record<string, unknown>): Promise<string> {
  const baseUrl = await ensureLocalAiServer();
  const key = localApiKey;
  if (!key) throw new Error('The local inference session is no longer available.');
  activeLocalAiRequests += 1;
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  try {
    const settings = getLocalAiSettings();
    const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096)
      : settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
    const maxTokens = Math.min(
      settings.performanceMode === 'low-memory' ? 1800 : settings.performanceMode === 'balanced' ? 3500 : 6500,
      Math.max(512, context - 2048)
    );
    const response = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: 'local-model',
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'maxer_document', strict: true, schema: jsonSchema } }
      })
    });
    if (!response.ok) throw new Error('The local model returned HTTP ' + response.status + '. Your draft has not been changed.');
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('The local model returned no document. Your draft has not been changed.');
    return content;
  } catch (error) {
    if (error instanceof Error && /local model returned HTTP|returned no document/.test(error.message)) throw error;
    throw new Error('The local model could not be reached. Your draft has not been changed.');
  } finally {
    activeLocalAiRequests = Math.max(0, activeLocalAiRequests - 1);
    if (activeLocalAiRequests === 0) refreshLocalAiIdleTimer();
  }
}
export async function testLocalAi(): Promise<{ ok: true; model: string; response: string }> {
  const content = await completeLocalAi([
    { role: 'system', content: 'Reply with one short sentence.' },
    { role: 'user', content: 'Say that Maxer local AI is ready.' }
  ], { type: 'object', properties: { response: { type: 'string' } }, required: ['response'], additionalProperties: false });
  return { ok: true, model: getLocalAiSettings().modelId, response: content.slice(0, 300) };
}

export function localAiProviderInfo(): { provider: LocalAiProvider; label: string; available: boolean; searchEnabled: boolean } {
  const settings = getLocalAiSettings();
  const localAvailable = isLocalAiReady();
  const openAiAvailable = Boolean(process.env.MAXER_OPENAI_API_KEY?.trim());
  const provider = settings.provider;
  return {
    provider,
    label: provider === 'local' ? 'Local AI' : 'OpenAI',
    available: settings.enabled && (provider === 'local' ? localAvailable : openAiAvailable),
    searchEnabled: settings.searchEnabled
  };
}

export function removeManagedLocalAiFiles(): void {
  if (installState?.status === 'running') throw new Error('Wait for the current installation to finish before removing local AI files.');
  stopLocalAiServer();
  const settings = getLocalAiSettings();
  const root = resolve(getDataDirectory(), 'local-ai');
  for (const directoryName of ['models', 'runtime']) {
    const target = join(root, directoryName);
    try {
      const info = lstatSync(target);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Refusing to remove an unexpected local AI storage path.');
      rmSync(target, { recursive: true, force: true });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
  const managedRuntime = join(root, 'runtime');
  const runtimePath = settings.runtimePath ? resolve(settings.runtimePath) : '';
  const runtimeRelative = runtimePath ? relative(managedRuntime, runtimePath) : '';
  const runtimeIsManaged = Boolean(runtimePath) && Boolean(runtimeRelative) && runtimeRelative !== '..' &&
    !runtimeRelative.startsWith('../') && !runtimeRelative.startsWith('..\\') && !isAbsolute(runtimeRelative);
  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE local_ai_settings SET enabled = ?, runtime_path = ?, updated_at = ? WHERE id = 1'
  ).run(Number(settings.provider === 'openai' && settings.enabled), runtimeIsManaged ? null : (settings.runtimePath || null), timestamp);
  installState = null;
}

export function acknowledgeLocalAiSetup(): LocalAiSettings {
  return saveSettings({ setupCompletedAt: new Date().toISOString() });
}

process.once('exit', stopLocalAiServer);
);
    if (vendor === 'amd' && hardware.gpu.some((device) => device.backend === 'rocm')) return new RegExp('^llama-.*-bin-ubuntu-rocm-10\\.0-' + suffix + '\\.tar\\.gz$');
    if (hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-ubuntu-vulkan-' + suffix + '\\.tar\\.gz$');
    return new RegExp('^llama-.*-bin-ubuntu-' + suffix + '\\.tar\\.gz$');
  }
  throw new Error('No recommended local AI runtime is available for this operating system and CPU architecture.');
}

async function downloadVerified(
  url: string,
  destination: string,
  expectedSha256: string,
  maximumBytes: number,
  onProgress: (downloaded: number, total: number | null) => void
): Promise<void> {
  const response = await fetch(url, { headers: { 'user-agent': 'Maxer-local-ai-installer' }, signal: AbortSignal.timeout(30 * 60 * 1000), redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error('The download server returned HTTP ' + response.status + '.');
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'huggingface.co', 'cdn-lfs.huggingface.co', 'cas-bridge.xethub.hf.co', 'hf.co'].some((host) => finalUrl.hostname === host || finalUrl.hostname.endsWith('.' + host))) {
    throw new Error('The download redirected to an untrusted host.');
  }
  const totalHeader = Number(response.headers.get('content-length'));
  const total = Number.isSafeInteger(totalHeader) && totalHeader > 0 ? totalHeader : null;
  if (total !== null && total > maximumBytes) throw new Error('The download exceeds Maxer’s configured size limit.');
  const hash = createHash('sha256');
  let downloaded = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > maximumBytes) return callback(new Error('The download exceeded Maxer’s configured size limit.'));
      hash.update(chunk);
      onProgress(downloaded, total);
      callback(null, chunk);
    }
  });
  try {
    await pipeline(Readable.fromWeb(response.body as never), meter, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  } catch (error) {
    rmSync(destination, { force: true });
    throw error;
  }
  if (hash.digest('hex') !== expectedSha256.toLowerCase()) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file failed its SHA-256 integrity check.');
  }
  if (total !== null && downloaded !== total) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file was incomplete.');
  }
}

async function installRuntime(): Promise<void> {
  const hardware = await detectLocalAiHardware(true);
  setInstallState({ phase: 'runtime', message: 'Finding the matching official llama.cpp runtime…', downloadedBytes: 0, totalBytes: null });
  const releaseResponse = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Maxer-local-ai-installer' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!releaseResponse.ok) throw new Error('The official llama.cpp release list could not be reached.');
  const releases = await releaseResponse.json() as Array<{ tag_name: string; draft: boolean; assets: Array<{ name: string; browser_download_url: string; size: number; digest?: string | null }> }>;
  const release = releases.find((item) => !item.draft && item.assets?.length);
  if (!release) throw new Error('No official llama.cpp release is currently available.');
  const pattern = runtimeAssetPattern(hardware);
  const asset = release.assets.find((item) => pattern.test(item.name) && item.digest?.startsWith('sha256:'));
  if (!asset) throw new Error('A verified llama.cpp runtime is not published for the detected hardware. Choose a custom llama-server executable in Settings.');
  if (asset.size > MAX_RUNTIME_BYTES) throw new Error('The selected runtime archive is larger than Maxer allows.');
  const tempRoot = privateDirectory('tmp');
  const archive = join(tempRoot, randomUUID() + (asset.name.endsWith('.zip') ? '.zip' : '.tar.gz'));
  const extraction = join(tempRoot, randomUUID());
  mkdirSync(extraction, { recursive: true, mode: 0o700 });
  try {
    setInstallState({ message: 'Downloading the official runtime (' + release.tag_name + ')…', totalBytes: asset.size });
    await downloadVerified(asset.browser_download_url, archive, asset.digest!.slice('sha256:'.length), MAX_RUNTIME_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    setInstallState({ message: 'Checking archive contents and extracting the runtime…', downloadedBytes: asset.size, totalBytes: asset.size });
    const listing = (await runTar(['-tf'], archive)).split(/\r?\n/).filter(Boolean);
    if (!listing.length || listing.length > 10000 || listing.some((name) => !safeArchivePath(name))) throw new Error('The runtime archive contains unsafe or unexpected paths.');
    const verbose = (await runTar(['-tvf'], archive)).split(/\r?\n/).filter(Boolean);
    if (verbose.some((line) => !['-', 'd'].includes(line[0] ?? ''))) throw new Error('The runtime archive contains links or special files; extraction was stopped.');
    await execFileAsync('tar', ['-xf', archive, '-C', extraction, '--no-same-owner', '--no-same-permissions'], {
      timeout: 120_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024
    });
    const executable = findRuntimeExecutable(extraction);
    if (!executable) throw new Error('The verified archive did not contain llama-server.');
    const runtimeDirectory = privateDirectory('runtime', hardware.platform, hardware.architecture);
    const finalDirectory = join(runtimeDirectory, release.tag_name);
    const staging = join(runtimeDirectory, release.tag_name + '.installing');
    rmSync(staging, { recursive: true, force: true });
    renameSync(extraction, staging);
    rmSync(finalDirectory, { recursive: true, force: true });
    renameSync(staging, finalDirectory);
    const installedExecutable = findRuntimeExecutable(finalDirectory);
    if (!installedExecutable) throw new Error('The installed runtime executable could not be located.');
    if (process.platform !== 'win32') chmodSync(installedExecutable, 0o700);
    saveSettings({ runtimePath: installedExecutable });
    setInstallState({ message: 'Runtime installed and verified (' + release.tag_name + ').' });
  } finally {
    rmSync(archive, { force: true });
    rmSync(extraction, { recursive: true, force: true });
  }
}

async function resolveModelFile(model: LocalAiModel): Promise<{ revision: string; filename: string; url: string; sha256: string; size: number }> {
  const metadataResponse = await fetch('https://huggingface.co/api/models/' + model.repository, {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!metadataResponse.ok) throw new Error('The model repository could not be verified on Hugging Face.');
  const metadata = await metadataResponse.json() as { sha?: string; cardData?: { license?: string }; tags?: string[]; gated?: boolean };
  if (!metadata.sha || metadata.gated) throw new Error('The selected model is gated or has no immutable revision.');
  const declaredLicense = (metadata.cardData?.license ?? metadata.tags?.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '').toLowerCase();
  if (declaredLicense !== 'apache-2.0' || model.license.toLowerCase() !== 'apache-2.0') throw new Error('The model license could not be verified as Apache 2.0.');
  const treeResponse = await fetch('https://huggingface.co/api/models/' + model.repository + '/tree/' + metadata.sha + '?recursive=false&expand=true', {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!treeResponse.ok) throw new Error('The model file metadata could not be verified.');
  const files = await treeResponse.json() as Array<{ type?: string; path?: string; size?: number; lfs?: { oid?: string; size?: number } }>;
  const file = files.find((item) => item.type === 'file' && (item.path === model.filename || (model.filePattern && new RegExp(model.filePattern).test(item.path ?? ''))));
  if (!file?.path || !file.lfs?.oid?.startsWith('sha256:')) throw new Error('The selected GGUF file has no verifiable SHA-256 metadata.');
  const size = file.lfs.size ?? file.size ?? 0;
  if (!Number.isSafeInteger(size) || size < 1024 * 1024 || size > MAX_MODEL_BYTES) throw new Error('The selected GGUF file is outside Maxer’s size limits.');
  return {
    revision: metadata.sha,
    filename: basename(file.path),
    url: 'https://huggingface.co/' + model.repository + '/resolve/' + metadata.sha + '/' + encodeURIComponent(basename(file.path)),
    sha256: file.lfs.oid.slice('sha256:'.length),
    size
  };
}

async function installModel(modelId: string): Promise<void> {
  const model = MODELS.find((item) => item.id === modelId);
  if (!model) throw new Error('Choose one of Maxer’s recommended models.');
  const resolved = await resolveModelFile(model);
  const directory = privateDirectory('models', model.id);
  const destination = join(directory, resolved.filename);
  const temporary = join(directory, randomUUID() + '.download');
  setInstallState({
    phase: 'model',
    message: 'Downloading ' + model.name + ' (' + (resolved.size / GIB).toFixed(2) + ' GiB)…',
    modelId,
    downloadedBytes: 0,
    totalBytes: resolved.size
  });
  try {
    await downloadVerified(resolved.url, temporary, resolved.sha256, MAX_MODEL_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    const header = await import('node:fs/promises').then((fs) => fs.open(temporary, 'r'));
    try {
      const magic = Buffer.alloc(4);
      await header.read(magic, 0, 4, 0);
      if (magic.toString('ascii') !== 'GGUF') throw new Error('The downloaded model is not a valid GGUF file.');
    } finally { await header.close(); }
    if (existsSync(destination)) rmSync(destination, { force: true });
    renameSync(temporary, destination);
    setInstallState({ message: model.name + ' installed and checksum-verified.' });
  } finally { rmSync(temporary, { force: true }); }
}

export async function startLocalAiInstall(kind: 'recommended' | 'runtime' | 'model', modelId?: string): Promise<InstallState> {
  if (installState?.status === 'running') throw new Error('A local AI installation is already running.');
  const chosen = modelId ?? (await recommendLocalAiModelForCurrentHardware()).id;
  if (kind !== 'runtime' && !MODELS.some((model) => model.id === chosen)) throw new Error('Choose a supported recommended model.');
  installState = {
    id: randomUUID(), kind, status: 'running', phase: 'starting', message: 'Preparing local AI installation…',
    modelId: kind === 'runtime' ? null : chosen, downloadedBytes: 0, totalBytes: null, error: null,
    startedAt: new Date().toISOString(), completedAt: null
  };
  void (async () => {
    try {
      if (kind === 'recommended' || kind === 'runtime') await installRuntime();
      if (kind === 'recommended' || kind === 'model') await installModel(chosen);
      if (kind === 'recommended') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: new Date().toISOString() });
      } else if (kind === 'model') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? new Date().toISOString() });
      }
      setInstallState({ status: 'completed', phase: 'complete', message: 'Local AI is installed and ready.', completedAt: new Date().toISOString() });
    } catch (error) {
      setInstallState({
        status: 'failed', phase: 'failed',
        message: error instanceof Error ? error.message : 'Local AI installation failed.',
        error: error instanceof Error ? error.message : 'Local AI installation failed.',
        completedAt: new Date().toISOString()
      });
    }
  })();
  return installState;
}

async function recommendLocalAiModelForCurrentHardware(): Promise<LocalAiModel> {
  return recommendLocalAiModel(await detectLocalAiHardware());
}

function getRuntimeArguments(modelPath: string, port: number, apiKey: string, settings: LocalAiSettings, hardware: LocalAiHardware): string[] {
  const cpuThreads = hardware.cpuThreads;
  const threads = settings.threads ?? (settings.performanceMode === 'low-memory' ? Math.max(1, Math.floor(cpuThreads / 2)) : settings.performanceMode === 'balanced' ? Math.max(1, cpuThreads - 1) : cpuThreads);
  const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096) :
    settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
  const batch = settings.performanceMode === 'low-memory' ? 32 : settings.performanceMode === 'balanced' ? 128 : 512;
  const hasAccelerator = hardware.gpu.some((device) => device.backend !== 'cpu');
  const gpuLayers = settings.gpuLayers === -1 ? (hasAccelerator ? 99 : 0) : settings.gpuLayers;
  const gpuMemoryBytes = Math.max(0, ...hardware.gpu.map((device) => device.memoryBytes ?? 0));
  const reserveMiB = gpuMemoryBytes > 0
    ? Math.max(1024, Math.floor(gpuMemoryBytes * (100 - settings.maxMemoryPercent) / 100 / (1024 * 1024)))
    : 1024;
  const cacheType = settings.performanceMode === 'low-memory' ? 'q4_0' : settings.performanceMode === 'balanced' ? 'q8_0' : 'f16';
  return [
    '--model', modelPath,
    '--host', '127.0.0.1',
    '--port', String(port),
    '--api-key', apiKey,
    '--ctx-size', String(context),
    '--threads', String(threads),
    '--threads-batch', String(threads),
    '--batch-size', String(batch),
    '--ubatch-size', String(Math.min(128, batch)),
    '--parallel', '1',
    '--no-webui',
    '--n-gpu-layers', String(gpuLayers),
    '--cache-type-k', cacheType,
    '--cache-type-v', cacheType,
    '--flash-attn', 'on',
    '--jinja',
    '--fit', 'on',
    '--fit-target', String(reserveMiB)
  ];
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolvePromise());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
  if (!port) throw new Error('A local inference port could not be allocated.');
  return port;
}

export function stopLocalAiServer(): void {
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  const child = localChild;
  localChild = null;
  localPort = null;
  localApiKey = null;
  localModelPath = null;
  localStartPromise = null;
  if (child && child.exitCode === null) child.kill('SIGTERM');
}

async function startLocalAiServer(): Promise<string> {
  const settings = getLocalAiSettings();
  if (!settings.enabled || settings.provider !== 'local') throw new Error('Enable the local AI provider in Settings first.');
  const modelPath = modelFilePath(settings.modelId, settings.customModelPath);
  if (!modelPath) throw new Error('The selected model is not installed. Install it or choose a valid custom GGUF file in Settings.');
  const executable = runtimeFilePath(settings);
  if (!executable) throw new Error('llama.cpp is not installed. Install the recommended runtime in Settings.');
  const hardware = await detectLocalAiHardware();
  const port = await freePort();
  const key = randomUUID().replace(/-/g, '');
  const args = getRuntimeArguments(modelPath, port, key, settings, hardware);
  const child = spawn(executable, args, {
    cwd: dirname(executable),
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, GGML_LOG_LEVEL: 'error' }
  });
  localChild = child;
  localPort = port;
  localApiKey = key;
  localModelPath = modelPath;
  child.once('exit', () => {
    if (localChild === child) {
      localChild = null;
      localPort = null;
      localApiKey = null;
      localModelPath = null;
    }
  });
  child.once('error', () => {
    if (localChild === child) stopLocalAiServer();
  });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The local model process stopped during startup. Check the selected runtime and model compatibility.');
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(2500) });
      if (response.ok) return 'http://127.0.0.1:' + port + '/v1';
    } catch { /* Wait for the model to finish loading. */ }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  stopLocalAiServer();
  throw new Error('The local model did not finish loading within three minutes. Try a smaller model or a lower-memory setting.');
}

async function ensureLocalAiServer(): Promise<string> {
  const modelPath = modelFilePath(getLocalAiSettings().modelId, getLocalAiSettings().customModelPath);
  if (localChild && localChild.exitCode === null && localPort && localModelPath === modelPath) return 'http://127.0.0.1:' + localPort + '/v1';
  if (localStartPromise) return localStartPromise;
  localStartPromise = startLocalAiServer().finally(() => { localStartPromise = null; });
  return localStartPromise;
}

export async function completeLocalAi(messages: Array<{ role: 'system' | 'user'; content: string }>, jsonSchema: Record<string, unknown>): Promise<string> {
  const baseUrl = await ensureLocalAiServer();
  const key = localApiKey;
  if (!key) throw new Error('The local inference session is no longer available.');
  activeLocalAiRequests += 1;
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  try {
    const settings = getLocalAiSettings();
    const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096)
      : settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
    const maxTokens = Math.min(
      settings.performanceMode === 'low-memory' ? 1800 : settings.performanceMode === 'balanced' ? 3500 : 6500,
      Math.max(512, context - 2048)
    );
    const response = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: 'local-model',
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'maxer_document', strict: true, schema: jsonSchema } }
      })
    });
    if (!response.ok) throw new Error('The local model returned HTTP ' + response.status + '. Your draft has not been changed.');
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('The local model returned no document. Your draft has not been changed.');
    return content;
  } catch (error) {
    if (error instanceof Error && /local model returned HTTP|returned no document/.test(error.message)) throw error;
    throw new Error('The local model could not be reached. Your draft has not been changed.');
  } finally {
    activeLocalAiRequests = Math.max(0, activeLocalAiRequests - 1);
    if (activeLocalAiRequests === 0) refreshLocalAiIdleTimer();
  }
}
export async function testLocalAi(): Promise<{ ok: true; model: string; response: string }> {
  const content = await completeLocalAi([
    { role: 'system', content: 'Reply with one short sentence.' },
    { role: 'user', content: 'Say that Maxer local AI is ready.' }
  ], { type: 'object', properties: { response: { type: 'string' } }, required: ['response'], additionalProperties: false });
  return { ok: true, model: getLocalAiSettings().modelId, response: content.slice(0, 300) };
}

export function localAiProviderInfo(): { provider: LocalAiProvider; label: string; available: boolean; searchEnabled: boolean } {
  const settings = getLocalAiSettings();
  const localAvailable = isLocalAiReady();
  const openAiAvailable = Boolean(process.env.MAXER_OPENAI_API_KEY?.trim());
  const provider = settings.provider;
  return {
    provider,
    label: provider === 'local' ? 'Local AI' : 'OpenAI',
    available: settings.enabled && (provider === 'local' ? localAvailable : openAiAvailable),
    searchEnabled: settings.searchEnabled
  };
}

export function removeManagedLocalAiFiles(): void {
  if (installState?.status === 'running') throw new Error('Wait for the current installation to finish before removing local AI files.');
  stopLocalAiServer();
  const settings = getLocalAiSettings();
  const root = resolve(getDataDirectory(), 'local-ai');
  for (const directoryName of ['models', 'runtime']) {
    const target = join(root, directoryName);
    try {
      const info = lstatSync(target);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Refusing to remove an unexpected local AI storage path.');
      rmSync(target, { recursive: true, force: true });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
  const managedRuntime = join(root, 'runtime');
  const runtimePath = settings.runtimePath ? resolve(settings.runtimePath) : '';
  const runtimeRelative = runtimePath ? relative(managedRuntime, runtimePath) : '';
  const runtimeIsManaged = Boolean(runtimePath) && Boolean(runtimeRelative) && runtimeRelative !== '..' &&
    !runtimeRelative.startsWith('../') && !runtimeRelative.startsWith('..\\') && !isAbsolute(runtimeRelative);
  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE local_ai_settings SET enabled = ?, runtime_path = ?, updated_at = ? WHERE id = 1'
  ).run(Number(settings.provider === 'openai' && settings.enabled), runtimeIsManaged ? null : (settings.runtimePath || null), timestamp);
  installState = null;
}

export function acknowledgeLocalAiSetup(): LocalAiSettings {
  return saveSettings({ setupCompletedAt: new Date().toISOString() });
}

process.once('exit', stopLocalAiServer);
);
    if (vendor === 'amd') return new RegExp('^llama-.*-bin-win-rocm-10\\.0-' + suffix + '\\.zip$');
    if (vendor === 'intel' && hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-win-vulkan-' + suffix + '\\.zip$');
    return new RegExp('^llama-.*-bin-win-cpu-' + suffix + '\\.zip$');
  }
  if (hardware.platform === 'linux') {
    const vendor = hardware.gpu.find((device) => device.vendor !== 'unknown')?.vendor;
    if (vendor === 'nvidia') return new RegExp('^llama-.*-bin-ubuntu-cuda-(?:13\\.5|12\\.8)-' + suffix + '\\.tar\\.gz$');
    if (vendor === 'amd' && hardware.gpu.some((device) => device.backend === 'rocm')) return new RegExp('^llama-.*-bin-ubuntu-rocm-10\\.0-' + suffix + '\\.tar\\.gz$');
    if (hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-ubuntu-vulkan-' + suffix + '\\.tar\\.gz$');
    return new RegExp('^llama-.*-bin-ubuntu-' + suffix + '\\.tar\\.gz$');
  }
  throw new Error('No recommended local AI runtime is available for this operating system and CPU architecture.');
}

async function downloadVerified(
  url: string,
  destination: string,
  expectedSha256: string,
  maximumBytes: number,
  onProgress: (downloaded: number, total: number | null) => void
): Promise<void> {
  const response = await fetch(url, { headers: { 'user-agent': 'Maxer-local-ai-installer' }, signal: AbortSignal.timeout(30 * 60 * 1000), redirect: 'follow' });
  if (!response.ok || !response.body) throw new Error('The download server returned HTTP ' + response.status + '.');
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== 'https:' || !['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'huggingface.co', 'cdn-lfs.huggingface.co', 'cas-bridge.xethub.hf.co', 'hf.co'].some((host) => finalUrl.hostname === host || finalUrl.hostname.endsWith('.' + host))) {
    throw new Error('The download redirected to an untrusted host.');
  }
  const totalHeader = Number(response.headers.get('content-length'));
  const total = Number.isSafeInteger(totalHeader) && totalHeader > 0 ? totalHeader : null;
  if (total !== null && total > maximumBytes) throw new Error('The download exceeds Maxer’s configured size limit.');
  const hash = createHash('sha256');
  let downloaded = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      downloaded += chunk.length;
      if (downloaded > maximumBytes) return callback(new Error('The download exceeded Maxer’s configured size limit.'));
      hash.update(chunk);
      onProgress(downloaded, total);
      callback(null, chunk);
    }
  });
  try {
    await pipeline(Readable.fromWeb(response.body as never), meter, createWriteStream(destination, { flags: 'wx', mode: 0o600 }));
  } catch (error) {
    rmSync(destination, { force: true });
    throw error;
  }
  if (hash.digest('hex') !== expectedSha256.toLowerCase()) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file failed its SHA-256 integrity check.');
  }
  if (total !== null && downloaded !== total) {
    rmSync(destination, { force: true });
    throw new Error('The downloaded file was incomplete.');
  }
}

async function installRuntime(): Promise<void> {
  const hardware = await detectLocalAiHardware(true);
  setInstallState({ phase: 'runtime', message: 'Finding the matching official llama.cpp runtime…', downloadedBytes: 0, totalBytes: null });
  const releaseResponse = await fetch('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Maxer-local-ai-installer' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!releaseResponse.ok) throw new Error('The official llama.cpp release list could not be reached.');
  const releases = await releaseResponse.json() as Array<{ tag_name: string; draft: boolean; assets: Array<{ name: string; browser_download_url: string; size: number; digest?: string | null }> }>;
  const release = releases.find((item) => !item.draft && item.assets?.length);
  if (!release) throw new Error('No official llama.cpp release is currently available.');
  const pattern = runtimeAssetPattern(hardware);
  const asset = release.assets.find((item) => pattern.test(item.name) && item.digest?.startsWith('sha256:'));
  if (!asset) throw new Error('A verified llama.cpp runtime is not published for the detected hardware. Choose a custom llama-server executable in Settings.');
  if (asset.size > MAX_RUNTIME_BYTES) throw new Error('The selected runtime archive is larger than Maxer allows.');
  const tempRoot = privateDirectory('tmp');
  const archive = join(tempRoot, randomUUID() + (asset.name.endsWith('.zip') ? '.zip' : '.tar.gz'));
  const extraction = join(tempRoot, randomUUID());
  mkdirSync(extraction, { recursive: true, mode: 0o700 });
  try {
    setInstallState({ message: 'Downloading the official runtime (' + release.tag_name + ')…', totalBytes: asset.size });
    await downloadVerified(asset.browser_download_url, archive, asset.digest!.slice('sha256:'.length), MAX_RUNTIME_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    setInstallState({ message: 'Checking archive contents and extracting the runtime…', downloadedBytes: asset.size, totalBytes: asset.size });
    const listing = (await runTar(['-tf'], archive)).split(/\r?\n/).filter(Boolean);
    if (!listing.length || listing.length > 10000 || listing.some((name) => !safeArchivePath(name))) throw new Error('The runtime archive contains unsafe or unexpected paths.');
    const verbose = (await runTar(['-tvf'], archive)).split(/\r?\n/).filter(Boolean);
    if (verbose.some((line) => !['-', 'd'].includes(line[0] ?? ''))) throw new Error('The runtime archive contains links or special files; extraction was stopped.');
    await execFileAsync('tar', ['-xf', archive, '-C', extraction, '--no-same-owner', '--no-same-permissions'], {
      timeout: 120_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024
    });
    const executable = findRuntimeExecutable(extraction);
    if (!executable) throw new Error('The verified archive did not contain llama-server.');
    const runtimeDirectory = privateDirectory('runtime', hardware.platform, hardware.architecture);
    const finalDirectory = join(runtimeDirectory, release.tag_name);
    const staging = join(runtimeDirectory, release.tag_name + '.installing');
    rmSync(staging, { recursive: true, force: true });
    renameSync(extraction, staging);
    rmSync(finalDirectory, { recursive: true, force: true });
    renameSync(staging, finalDirectory);
    const installedExecutable = findRuntimeExecutable(finalDirectory);
    if (!installedExecutable) throw new Error('The installed runtime executable could not be located.');
    if (process.platform !== 'win32') chmodSync(installedExecutable, 0o700);
    saveSettings({ runtimePath: installedExecutable });
    setInstallState({ message: 'Runtime installed and verified (' + release.tag_name + ').' });
  } finally {
    rmSync(archive, { force: true });
    rmSync(extraction, { recursive: true, force: true });
  }
}

async function resolveModelFile(model: LocalAiModel): Promise<{ revision: string; filename: string; url: string; sha256: string; size: number }> {
  const metadataResponse = await fetch('https://huggingface.co/api/models/' + model.repository, {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!metadataResponse.ok) throw new Error('The model repository could not be verified on Hugging Face.');
  const metadata = await metadataResponse.json() as { sha?: string; cardData?: { license?: string }; tags?: string[]; gated?: boolean };
  if (!metadata.sha || metadata.gated) throw new Error('The selected model is gated or has no immutable revision.');
  const declaredLicense = (metadata.cardData?.license ?? metadata.tags?.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '').toLowerCase();
  if (declaredLicense !== 'apache-2.0' || model.license.toLowerCase() !== 'apache-2.0') throw new Error('The model license could not be verified as Apache 2.0.');
  const treeResponse = await fetch('https://huggingface.co/api/models/' + model.repository + '/tree/' + metadata.sha + '?recursive=false&expand=true', {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!treeResponse.ok) throw new Error('The model file metadata could not be verified.');
  const files = await treeResponse.json() as Array<{ type?: string; path?: string; size?: number; lfs?: { oid?: string; size?: number } }>;
  const file = files.find((item) => item.type === 'file' && (item.path === model.filename || (model.filePattern && new RegExp(model.filePattern).test(item.path ?? ''))));
  if (!file?.path || !file.lfs?.oid?.startsWith('sha256:')) throw new Error('The selected GGUF file has no verifiable SHA-256 metadata.');
  const size = file.lfs.size ?? file.size ?? 0;
  if (!Number.isSafeInteger(size) || size < 1024 * 1024 || size > MAX_MODEL_BYTES) throw new Error('The selected GGUF file is outside Maxer’s size limits.');
  return {
    revision: metadata.sha,
    filename: basename(file.path),
    url: 'https://huggingface.co/' + model.repository + '/resolve/' + metadata.sha + '/' + encodeURIComponent(basename(file.path)),
    sha256: file.lfs.oid.slice('sha256:'.length),
    size
  };
}

async function installModel(modelId: string): Promise<void> {
  const model = MODELS.find((item) => item.id === modelId);
  if (!model) throw new Error('Choose one of Maxer’s recommended models.');
  const resolved = await resolveModelFile(model);
  const directory = privateDirectory('models', model.id);
  const destination = join(directory, resolved.filename);
  const temporary = join(directory, randomUUID() + '.download');
  setInstallState({
    phase: 'model',
    message: 'Downloading ' + model.name + ' (' + (resolved.size / GIB).toFixed(2) + ' GiB)…',
    modelId,
    downloadedBytes: 0,
    totalBytes: resolved.size
  });
  try {
    await downloadVerified(resolved.url, temporary, resolved.sha256, MAX_MODEL_BYTES,
      (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes }));
    const header = await import('node:fs/promises').then((fs) => fs.open(temporary, 'r'));
    try {
      const magic = Buffer.alloc(4);
      await header.read(magic, 0, 4, 0);
      if (magic.toString('ascii') !== 'GGUF') throw new Error('The downloaded model is not a valid GGUF file.');
    } finally { await header.close(); }
    if (existsSync(destination)) rmSync(destination, { force: true });
    renameSync(temporary, destination);
    setInstallState({ message: model.name + ' installed and checksum-verified.' });
  } finally { rmSync(temporary, { force: true }); }
}

export async function startLocalAiInstall(kind: 'recommended' | 'runtime' | 'model', modelId?: string): Promise<InstallState> {
  if (installState?.status === 'running') throw new Error('A local AI installation is already running.');
  const chosen = modelId ?? (await recommendLocalAiModelForCurrentHardware()).id;
  if (kind !== 'runtime' && !MODELS.some((model) => model.id === chosen)) throw new Error('Choose a supported recommended model.');
  installState = {
    id: randomUUID(), kind, status: 'running', phase: 'starting', message: 'Preparing local AI installation…',
    modelId: kind === 'runtime' ? null : chosen, downloadedBytes: 0, totalBytes: null, error: null,
    startedAt: new Date().toISOString(), completedAt: null
  };
  void (async () => {
    try {
      if (kind === 'recommended' || kind === 'runtime') await installRuntime();
      if (kind === 'recommended' || kind === 'model') await installModel(chosen);
      if (kind === 'recommended') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: new Date().toISOString() });
      } else if (kind === 'model') {
        saveSettings({ provider: 'local', enabled: true, modelId: chosen, setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? new Date().toISOString() });
      }
      setInstallState({ status: 'completed', phase: 'complete', message: 'Local AI is installed and ready.', completedAt: new Date().toISOString() });
    } catch (error) {
      setInstallState({
        status: 'failed', phase: 'failed',
        message: error instanceof Error ? error.message : 'Local AI installation failed.',
        error: error instanceof Error ? error.message : 'Local AI installation failed.',
        completedAt: new Date().toISOString()
      });
    }
  })();
  return installState;
}

async function recommendLocalAiModelForCurrentHardware(): Promise<LocalAiModel> {
  return recommendLocalAiModel(await detectLocalAiHardware());
}

function getRuntimeArguments(modelPath: string, port: number, apiKey: string, settings: LocalAiSettings, hardware: LocalAiHardware): string[] {
  const cpuThreads = hardware.cpuThreads;
  const threads = settings.threads ?? (settings.performanceMode === 'low-memory' ? Math.max(1, Math.floor(cpuThreads / 2)) : settings.performanceMode === 'balanced' ? Math.max(1, cpuThreads - 1) : cpuThreads);
  const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096) :
    settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
  const batch = settings.performanceMode === 'low-memory' ? 32 : settings.performanceMode === 'balanced' ? 128 : 512;
  const hasAccelerator = hardware.gpu.some((device) => device.backend !== 'cpu');
  const gpuLayers = settings.gpuLayers === -1 ? (hasAccelerator ? 99 : 0) : settings.gpuLayers;
  const gpuMemoryBytes = Math.max(0, ...hardware.gpu.map((device) => device.memoryBytes ?? 0));
  const reserveMiB = gpuMemoryBytes > 0
    ? Math.max(1024, Math.floor(gpuMemoryBytes * (100 - settings.maxMemoryPercent) / 100 / (1024 * 1024)))
    : 1024;
  const cacheType = settings.performanceMode === 'low-memory' ? 'q4_0' : settings.performanceMode === 'balanced' ? 'q8_0' : 'f16';
  return [
    '--model', modelPath,
    '--host', '127.0.0.1',
    '--port', String(port),
    '--api-key', apiKey,
    '--ctx-size', String(context),
    '--threads', String(threads),
    '--threads-batch', String(threads),
    '--batch-size', String(batch),
    '--ubatch-size', String(Math.min(128, batch)),
    '--parallel', '1',
    '--no-webui',
    '--n-gpu-layers', String(gpuLayers),
    '--cache-type-k', cacheType,
    '--cache-type-v', cacheType,
    '--flash-attn', 'on',
    '--jinja',
    '--fit', 'on',
    '--fit-target', String(reserveMiB)
  ];
}

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolvePromise());
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise<void>((resolvePromise) => server.close(() => resolvePromise()));
  if (!port) throw new Error('A local inference port could not be allocated.');
  return port;
}

export function stopLocalAiServer(): void {
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  const child = localChild;
  localChild = null;
  localPort = null;
  localApiKey = null;
  localModelPath = null;
  localStartPromise = null;
  if (child && child.exitCode === null) child.kill('SIGTERM');
}

async function startLocalAiServer(): Promise<string> {
  const settings = getLocalAiSettings();
  if (!settings.enabled || settings.provider !== 'local') throw new Error('Enable the local AI provider in Settings first.');
  const modelPath = modelFilePath(settings.modelId, settings.customModelPath);
  if (!modelPath) throw new Error('The selected model is not installed. Install it or choose a valid custom GGUF file in Settings.');
  const executable = runtimeFilePath(settings);
  if (!executable) throw new Error('llama.cpp is not installed. Install the recommended runtime in Settings.');
  const hardware = await detectLocalAiHardware();
  const port = await freePort();
  const key = randomUUID().replace(/-/g, '');
  const args = getRuntimeArguments(modelPath, port, key, settings, hardware);
  const child = spawn(executable, args, {
    cwd: dirname(executable),
    stdio: 'ignore',
    windowsHide: true,
    env: { ...process.env, GGML_LOG_LEVEL: 'error' }
  });
  localChild = child;
  localPort = port;
  localApiKey = key;
  localModelPath = modelPath;
  child.once('exit', () => {
    if (localChild === child) {
      localChild = null;
      localPort = null;
      localApiKey = null;
      localModelPath = null;
    }
  });
  child.once('error', () => {
    if (localChild === child) stopLocalAiServer();
  });
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error('The local model process stopped during startup. Check the selected runtime and model compatibility.');
    try {
      const response = await fetch('http://127.0.0.1:' + port + '/health', { signal: AbortSignal.timeout(2500) });
      if (response.ok) return 'http://127.0.0.1:' + port + '/v1';
    } catch { /* Wait for the model to finish loading. */ }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  stopLocalAiServer();
  throw new Error('The local model did not finish loading within three minutes. Try a smaller model or a lower-memory setting.');
}

async function ensureLocalAiServer(): Promise<string> {
  const modelPath = modelFilePath(getLocalAiSettings().modelId, getLocalAiSettings().customModelPath);
  if (localChild && localChild.exitCode === null && localPort && localModelPath === modelPath) return 'http://127.0.0.1:' + localPort + '/v1';
  if (localStartPromise) return localStartPromise;
  localStartPromise = startLocalAiServer().finally(() => { localStartPromise = null; });
  return localStartPromise;
}

export async function completeLocalAi(messages: Array<{ role: 'system' | 'user'; content: string }>, jsonSchema: Record<string, unknown>): Promise<string> {
  const baseUrl = await ensureLocalAiServer();
  const key = localApiKey;
  if (!key) throw new Error('The local inference session is no longer available.');
  activeLocalAiRequests += 1;
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  try {
    const settings = getLocalAiSettings();
    const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096)
      : settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
    const maxTokens = Math.min(
      settings.performanceMode === 'low-memory' ? 1800 : settings.performanceMode === 'balanced' ? 3500 : 6500,
      Math.max(512, context - 2048)
    );
    const response = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: 'local-model',
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'maxer_document', strict: true, schema: jsonSchema } }
      })
    });
    if (!response.ok) throw new Error('The local model returned HTTP ' + response.status + '. Your draft has not been changed.');
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('The local model returned no document. Your draft has not been changed.');
    return content;
  } catch (error) {
    if (error instanceof Error && /local model returned HTTP|returned no document/.test(error.message)) throw error;
    throw new Error('The local model could not be reached. Your draft has not been changed.');
  } finally {
    activeLocalAiRequests = Math.max(0, activeLocalAiRequests - 1);
    if (activeLocalAiRequests === 0) refreshLocalAiIdleTimer();
  }
}
export async function testLocalAi(): Promise<{ ok: true; model: string; response: string }> {
  const content = await completeLocalAi([
    { role: 'system', content: 'Reply with one short sentence.' },
    { role: 'user', content: 'Say that Maxer local AI is ready.' }
  ], { type: 'object', properties: { response: { type: 'string' } }, required: ['response'], additionalProperties: false });
  return { ok: true, model: getLocalAiSettings().modelId, response: content.slice(0, 300) };
}

export function localAiProviderInfo(): { provider: LocalAiProvider; label: string; available: boolean; searchEnabled: boolean } {
  const settings = getLocalAiSettings();
  const localAvailable = isLocalAiReady();
  const openAiAvailable = Boolean(process.env.MAXER_OPENAI_API_KEY?.trim());
  const provider = settings.provider;
  return {
    provider,
    label: provider === 'local' ? 'Local AI' : 'OpenAI',
    available: settings.enabled && (provider === 'local' ? localAvailable : openAiAvailable),
    searchEnabled: settings.searchEnabled
  };
}

export function removeManagedLocalAiFiles(): void {
  if (installState?.status === 'running') throw new Error('Wait for the current installation to finish before removing local AI files.');
  stopLocalAiServer();
  const settings = getLocalAiSettings();
  const root = resolve(getDataDirectory(), 'local-ai');
  for (const directoryName of ['models', 'runtime']) {
    const target = join(root, directoryName);
    try {
      const info = lstatSync(target);
      if (info.isSymbolicLink() || !info.isDirectory()) throw new Error('Refusing to remove an unexpected local AI storage path.');
      rmSync(target, { recursive: true, force: true });
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') continue;
      throw error;
    }
  }
  const managedRuntime = join(root, 'runtime');
  const runtimePath = settings.runtimePath ? resolve(settings.runtimePath) : '';
  const runtimeRelative = runtimePath ? relative(managedRuntime, runtimePath) : '';
  const runtimeIsManaged = Boolean(runtimePath) && Boolean(runtimeRelative) && runtimeRelative !== '..' &&
    !runtimeRelative.startsWith('../') && !runtimeRelative.startsWith('..\\') && !isAbsolute(runtimeRelative);
  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE local_ai_settings SET enabled = ?, runtime_path = ?, updated_at = ? WHERE id = 1'
  ).run(Number(settings.provider === 'openai' && settings.enabled), runtimeIsManaged ? null : (settings.runtimePath || null), timestamp);
  installState = null;
}

export function acknowledgeLocalAiSetup(): LocalAiSettings {
  return saveSettings({ setupCompletedAt: new Date().toISOString() });
}

process.once('exit', stopLocalAiServer);
