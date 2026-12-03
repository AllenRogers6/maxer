// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { createHash, randomUUID } from 'node:crypto';
import { constants as fsConstants, accessSync, chmodSync, closeSync, createReadStream, createWriteStream, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readSync, readdirSync, renameSync, rmSync, statfsSync, writeFileSync } from 'node:fs';
import { open as openFile, readFile } from 'node:fs/promises';
import { cpus, freemem, platform, totalmem, arch, homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve as resolvePath } from 'node:path';
import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { promisify } from 'node:util';
import { createServer } from 'node:net';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { getDataDirectory, getDatabase } from './db/index.js';
import { decryptDatabaseSecret, encryptDatabaseSecret } from './db/database-crypto.js';
import { recordDiagnostic, recordException } from './diagnostics.js';
import { fetchPinnedPublic, fetchPinnedPublicWithRedirects } from './secure-public-fetch.js';

const execFileAsync = promisify(execFile);
const GIB = 1024 ** 3;
const MAX_RUNTIME_BYTES = 650 * 1024 * 1024;
const MAX_MODEL_BYTES = Number.MAX_SAFE_INTEGER;
const TRUSTED_MODEL_DOWNLOAD_HOSTS = ['github.com', 'release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'huggingface.co', 'cdn-lfs.huggingface.co', 'cas-bridge.xethub.hf.co', 'hf.co'];

export type LocalAiProvider = 'local' | 'openai';
type LocalAiPerformanceMode = 'low-memory' | 'balanced' | 'full-power';
type LocalAiReasoningEffort = 'quick' | 'balanced' | 'deep';

interface LocalAiStorage {
  path: string;
  totalBytes: number | null;
  availableBytes: number | null;
}

export interface LocalAiSettings {
  provider: LocalAiProvider;
  providerApiBaseUrl: string;
  providerModel: string;
  providerApiKeyConfigured: boolean;
  enabled: boolean;
  modelId: string;
  customModelPath: string;
  customModelName: string;
  customModelSha256: string;
  runtimePath: string;
  runtimeSha256: string;
  performanceMode: LocalAiPerformanceMode;
  contextTokens: number;
  threads: number | null;
  gpuLayers: number;
  maxMemoryPercent: number;
  reasoningEffort: LocalAiReasoningEffort;
  maxOutputTokens: number;
  temperature: number;
  topP: number;
  repeatPenalty: number;
  includeJobDescription: boolean;
  includeExperience: boolean;
  includeSkills: boolean;
  includeEducation: boolean;
  includeCertifications: boolean;
  includeProjects: boolean;
  includeVolunteerExperience: boolean;
  includeAwards: boolean;
  includeLanguages: boolean;
  allowResumeSummaryEditing: boolean;
  allowResumeExperienceEditing: boolean;
  allowResumeSkillsEditing: boolean;
  allowCoverLetterEditing: boolean;
  abliteratedSearchEnabled: boolean;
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
  cpuPhysicalCores?: number;
  cpuFeatures?: string[];
  storage: LocalAiStorage;
  gpu: { name: string; vendor: 'nvidia' | 'amd' | 'intel' | 'apple' | 'unknown'; memoryBytes: number | null; memoryFreeBytes?: number | null; memoryUsedBytes?: number | null; memoryKind?: 'dedicated' | 'shared' | 'unified' | 'unknown'; driverVersion?: string | null; backend: 'cuda' | 'rocm' | 'vulkan' | 'metal' | 'cpu' }[];
}

export interface LocalAiModel {
  id: string;
  name: string;
  description: string;
  repository: string;
  filename: string;
  adapterFilename?: string;
  sizeBytes: number;
  estimatedRuntimeMemoryBytes: number;
  minimumMemoryBytes: number;
  license: string;
  tasks: string[];
  specialist: boolean;
  minimumCpuThreads?: number;
  recommendedGpuMemoryBytes?: number;
  quantization?: string;
  installed?: boolean;
  filePattern?: string;
}

export interface LocalAiGgufFileOption {
  filename: string;
  sizeBytes: number;
  sha256: string;
  estimatedRuntimeMemoryBytes?: number;
  minimumMemoryBytes?: number;
  requiredAvailableMemoryBytes?: number;
  compatibility?: 'likely' | 'memory-pressure' | 'unlikely';
  compatibilityReason?: string | null;
  gpuMemoryAvailableBytes?: number;
}

export interface LocalAiGgufRepositoryFiles {
  repository: string;
  revision: string;
  license: string;
  files: LocalAiGgufFileOption[];
}

interface LocalAiModelSearchResult {
  id: string;
  url: string;
  description: string;
  license: string;
  downloads: number;
  likes: number;
  lastModified: string | null;
  tags: string[];
  abliterated: boolean;
}

export interface LocalAiModelSearchPage {
  models: LocalAiModelSearchResult[];
  nextCursor: string | null;
}

interface LocalAiSettingsRow {
  provider: string;
  provider_api_base_url: string;
  provider_model: string | null;
  provider_api_key: string | null;
  enabled: number;
  model_id: string;
  custom_model_path: string | null;
  custom_model_name: string | null;
  custom_model_sha256: string | null;
  runtime_path: string | null;
  runtime_sha256: string | null;
  performance_mode: string;
  context_tokens: number;
  threads: number | null;
  gpu_layers: number;
  max_memory_percent: number;
  reasoning_effort: string;
  max_output_tokens: number;
  temperature: number;
  top_p: number;
  repeat_penalty: number;
  include_job_description: number;
  include_experience: number;
  include_skills: number;
  include_education: number;
  include_certifications: number;
  include_projects: number;
  include_volunteer_experience: number;
  include_awards: number;
  include_languages: number;
  allow_resume_summary_editing: number;
  allow_resume_experience_editing: number;
  allow_resume_skills_editing: number;
  allow_cover_letter_editing: number;
  abliterated_search_enabled: number;
  search_enabled: number;
  search_endpoint: string;
  setup_completed_at: string | null;
}

export interface InstallState {
  id: string;
  kind: 'recommended' | 'runtime' | 'model' | 'embedding' | 'embedding-model' | 'community-model';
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
    description: 'Qwen3.5 4B with a separate Boollm writing adapter. Maxer activates the adapter only for resume and cover-letter editing. It was trained for general writing tasks, not specifically for resumes or Maxer.',
    repository: 'Boollm/Qwen3.5-4B-GGUF',
    filename: 'Qwen3.5-4B-Q4_K_M.gguf',
    quantization: 'Q4_K_M',
    adapterFilename: 'Qwen3.5-4B-Boollm-LoRA-F16.gguf',
    sizeBytes: 2844422880,
    estimatedRuntimeMemoryBytes: 5100 * 1024 * 1024,
    minimumMemoryBytes: 10 * GIB,
    license: 'Apache-2.0',
    tasks: ['Resume tailoring', 'Cover letters', 'Writing and editing'],
    specialist: true
  },
  {
    id: 'apex-resume-qwen25-3b',
    name: 'Apex Resume · Qwen2.5 3B specialist',
    description: 'Community fine-tune specifically for truthful, job-specific resume tailoring and cover letters. Experimental and not independently benchmarked by Maxer; all generated claims still pass Maxer’s evidence checks and require user review.',
    repository: 'ahmadd46/apex-resume-qwen-3b',
    filename: 'apex-resume-qwen-3b.Q4_K_M.gguf',
    quantization: 'Q4_K_M',
    sizeBytes: 1_930_000_000,
    estimatedRuntimeMemoryBytes: 4 * GIB,
    minimumMemoryBytes: 8 * GIB,
    license: 'Apache-2.0',
    tasks: ['Job-specific resume tailoring', 'Cover letters'],
    specialist: true
  },
  {
    id: 'qwen35-general-2b',
    name: 'Qwen3.5 2B · Low-memory general',
    description: 'Smaller general-purpose instruction model for machines with limited memory.',
    repository: 'bartowski/Qwen_Qwen3.5-2B-GGUF',
    filename: 'Qwen_Qwen3.5-2B-Q4_K_M.gguf',
    quantization: 'Q4_K_M',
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
    quantization: 'Q4_0',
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
    repository: 'bartowski/Qwen_Qwen3.5-9B-GGUF',
    filename: 'Qwen3.5-9B-Q4_K_M.gguf',
    sizeBytes: 6170000000,
    estimatedRuntimeMemoryBytes: 8500 * 1024 * 1024,
    minimumMemoryBytes: 12 * GIB,
    license: 'Apache-2.0',
    tasks: ['Advanced writing', 'General reasoning'],
    specialist: false,
    minimumCpuThreads: 8,
    recommendedGpuMemoryBytes: 8 * GIB,
    quantization: 'Q4_K_M'
  },
  {
    id: 'qwen35-general-4b',
    name: 'Qwen3.5 4B · General purpose',
    description: 'General-purpose Q4 model for stronger writing and reasoning than the 2B tier, without the resource requirements of 9B and larger models.',
    repository: 'ggml-org/Qwen3.5-4B-GGUF',
    filename: 'Qwen3.5-4B-Q4_K_M.gguf',
    sizeBytes: 3_030_000_000,
    estimatedRuntimeMemoryBytes: 5_500 * 1024 * 1024,
    minimumMemoryBytes: 8 * GIB,
    license: 'Apache-2.0',
    tasks: ['Resume tailoring', 'Cover letters', 'General assistance'],
    specialist: false,
    minimumCpuThreads: 4,
    quantization: 'Q4_K_M'
  },
  {
    id: 'qwen35-general-27b',
    name: 'Qwen3.5 27B · High-end quality',
    description: 'A much larger Q4 model for high-memory workstations. Requires substantial RAM or high-capacity VRAM and roughly 18 GB of model storage; not recommended for typical laptops.',
    repository: 'bartowski/Qwen_Qwen3.5-27B-GGUF',
    filename: 'Qwen3.5-27B-Q4_K_M.gguf',
    sizeBytes: 17_980_000_000,
    estimatedRuntimeMemoryBytes: 25 * GIB,
    minimumMemoryBytes: 48 * GIB,
    license: 'Apache-2.0',
    tasks: ['Advanced writing', 'Deep reasoning', 'Long-form editing'],
    specialist: false,
    minimumCpuThreads: 12,
    recommendedGpuMemoryBytes: 20 * GIB,
    quantization: 'Q4_K_M'
  }
];

let hardwareCache: { value: LocalAiHardware; expiresAt: number } | null = null;
let installState: InstallState | null = null;
let localChild: ChildProcess | null = null;
let localSystemdScope: string | null = null;
let localPort: number | null = null;
let localApiKey: string | null = null;
let localModelPath: string | null = null;
let localStartPromise: Promise<string> | null = null;
let localIdleTimer: ReturnType<typeof setTimeout> | null = null;
let activeLocalAiRequests = 0;

const LOCAL_AI_IDLE_TIMEOUT_MS = 120_000;

export interface LocalAiLaunchSpec {
  command: string;
  args: string[];
  systemdScope: string | null;
  networkIsolated: boolean;
}

function systemdPropertyPath(path: string): string {
  if (!path.startsWith('/') || path.includes(':') || path.includes('\\') ||
      path.includes('\r') || path.includes('\n')) {
    throw new Error('The local inference sandbox paths are invalid.');
  }
  return path.replace(/ /g, '\\x20');
}

function systemdSandboxArguments(unitName: string, filesystemPaths: string[], executable: string, args: string[]): string[] {
  if (!/^maxer-local-ai-[a-zA-Z0-9-]+\.service$/.test(unitName)) {
    throw new Error('The local AI systemd service unit name is invalid.');
  }
  const uniquePaths = [...new Set(filesystemPaths)];
  const invalidPaths = uniquePaths.filter((path) => !path.startsWith('/') || path.includes(':') ||
    path.includes('\\') || path.includes('\r') || path.includes('\n'));
  if (invalidPaths.length) throw new Error('The local inference sandbox paths are invalid.');
  return [
    '--user', '--quiet', '--collect', '--wait', '--unit=' + unitName,
    '--property=NoNewPrivileges=yes',
    '--property=ProtectSystem=strict',
    '--property=ProtectHome=tmpfs',
    '--property=PrivateTmp=yes',
    '--property=PrivateUsers=yes',
    '--property=ProtectProc=invisible',
    '--property=ProcSubset=pid',
    '--property=ProtectKernelTunables=yes',
    '--property=ProtectKernelModules=yes',
    '--property=ProtectKernelLogs=yes',
    '--property=ProtectControlGroups=yes',
    '--property=RestrictSUIDSGID=yes',
    '--property=LockPersonality=yes',
    '--property=RestrictRealtime=yes',
    '--property=CapabilityBoundingSet=',
    '--property=WorkingDirectory=/',
    ...(uniquePaths.length
      ? ['--property=BindReadOnlyPaths=' + uniquePaths.map(systemdPropertyPath).join(' ')]
      : []),
    '--property=IPAddressDeny=any',
    '--property=IPAddressAllow=127.0.0.0/8',
    '--property=IPAddressAllow=::1/128',
    '--property=RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6',
    '--', '/usr/bin/env', '-i',
    'PATH=/usr/bin:/bin',
    'HOME=/tmp',
    'TMPDIR=/tmp',
    'TMP=/tmp',
    'TEMP=/tmp',
    'LANG=C',
    'LC_ALL=C',
    'GGML_LOG_LEVEL=error',
    executable, ...args
  ];
}

export function createLocalAiLaunchSpec(
  executable: string,
  args: string[],
  options: {
    platform?: NodeJS.Platform;
    allowUnsandboxed?: boolean;
    requireIsolation?: boolean;
    scopeName?: string;
    filesystemPaths?: string[];
  } = {}
): LocalAiLaunchSpec {
  const targetPlatform = options.platform ?? process.platform;
  if (targetPlatform !== 'linux' || options.allowUnsandboxed === true) {
    if (options.requireIsolation) {
      throw new Error('Production local inference requires an operating-system sandbox. This platform or configuration does not provide an approved sandbox.');
    }
    return { command: executable, args: [...args], systemdScope: null, networkIsolated: false };
  }
  const unitName = options.scopeName ?? 'maxer-local-ai-' + process.pid + '-' + randomUUID().slice(0, 8) + '.service';
  const filesystemPaths = options.filesystemPaths ?? [dirname(executable)];
  return {
    command: 'systemd-run',
    args: systemdSandboxArguments(unitName, filesystemPaths, executable, args),
    systemdScope: unitName,
    networkIsolated: true
  };
}

async function verifyLocalAiLinuxSandbox(): Promise<boolean> {
  if (process.platform !== 'linux') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Local inference is disabled in production on this operating system until an approved OS-level sandbox is available.');
    }
    return false;
  }
  if (process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED === '1') {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('MAXER_LOCAL_AI_ALLOW_UNSANDBOXED is not permitted in production.');
    }
    recordDiagnostic({
      scope: 'local-ai',
      level: 'warn',
      event: 'local-ai.runtime.unsandboxed_override',
      message: 'Local inference was explicitly allowed to run without Linux network and filesystem isolation.',
      details: { platform: 'linux' }
    });
    return false;
  }
  try {
    const unitName = 'maxer-local-ai-probe-' + process.pid + '-' + randomUUID().slice(0, 8) + '.service';
    await execFileAsync('systemd-run', systemdSandboxArguments(unitName, ['/usr/bin'], '/usr/bin/true', []), {
      timeout: 10000,
      windowsHide: true,
      maxBuffer: 1024 * 1024
    });
    return true;
  } catch {
    throw new Error('Linux local inference requires a user systemd transient service with network, filesystem, and process isolation. Start a supported systemd user session; production cannot bypass this isolation.');
  }
}

function refreshLocalAiIdleTimer(): void {
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = setTimeout(() => stopLocalAiServer(), LOCAL_AI_IDLE_TIMEOUT_MS);
  localIdleTimer.unref?.();
}

function ensureSettingsRow(): LocalAiSettingsRow {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  client.prepare(
    'INSERT OR IGNORE INTO local_ai_settings (id, provider, enabled, model_id, performance_mode, context_tokens, gpu_layers, max_memory_percent, search_enabled, search_endpoint, created_at, updated_at) VALUES (1, ?, 0, ?, ?, 4096, -1, 65, 0, ?, ?, ?)'
  ).run('local', 'qwen35-writing-4b', 'low-memory', 'http://127.0.0.1:8080', timestamp, timestamp);
  return client.prepare('SELECT * FROM local_ai_settings WHERE id = 1').get() as LocalAiSettingsRow;
}

export function getLocalAiSettings(): LocalAiSettings {
  const row = ensureSettingsRow();
  return {
    provider: row.provider === 'openai' ? 'openai' : 'local',
    providerApiBaseUrl: row.provider_api_base_url || 'https://api.openai.com/v1',
    providerModel: row.provider_model ?? '',
    providerApiKeyConfigured: Boolean(row.provider_api_key),
    enabled: Boolean(row.enabled),
    modelId: row.model_id,
    customModelPath: row.custom_model_path ?? '',
    customModelName: row.custom_model_name ?? '',
    customModelSha256: row.custom_model_sha256 ?? '',
    runtimePath: row.runtime_path ?? '',
    runtimeSha256: row.runtime_sha256 ?? '',
    performanceMode: row.performance_mode as LocalAiPerformanceMode,
    contextTokens: row.context_tokens,
    threads: row.threads,
    gpuLayers: row.gpu_layers,
    maxMemoryPercent: row.max_memory_percent,
    reasoningEffort: row.reasoning_effort as LocalAiReasoningEffort,
    maxOutputTokens: row.max_output_tokens,
    temperature: row.temperature,
    topP: row.top_p,
    repeatPenalty: row.repeat_penalty,
    includeJobDescription: Boolean(row.include_job_description),
    includeExperience: Boolean(row.include_experience),
    includeSkills: Boolean(row.include_skills),
    includeEducation: Boolean(row.include_education),
    includeCertifications: Boolean(row.include_certifications),
    includeProjects: Boolean(row.include_projects),
    includeVolunteerExperience: Boolean(row.include_volunteer_experience),
    includeAwards: Boolean(row.include_awards),
    includeLanguages: Boolean(row.include_languages),
    allowResumeSummaryEditing: Boolean(row.allow_resume_summary_editing),
    allowResumeExperienceEditing: Boolean(row.allow_resume_experience_editing),
    allowResumeSkillsEditing: Boolean(row.allow_resume_skills_editing),
    allowCoverLetterEditing: Boolean(row.allow_cover_letter_editing),
    abliteratedSearchEnabled: Boolean(row.abliterated_search_enabled),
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

function getLocalAiModelDefinition(modelId: string): LocalAiModel {
  const model = MODELS.find((candidate) => candidate.id === modelId);
  if (!model) throw new Error('The requested local AI model is not in the supported catalog.');
  return model;
}

export async function searchHuggingFaceModels(query: string, includeAbliterated = false, cursor?: string): Promise<LocalAiModelSearchPage> {
  const cleanQuery = query.trim().replace(/\s+/g, ' ');
  if (cleanQuery.length > 80 || (cleanQuery.length < 2 && !includeAbliterated)) {
    throw new Error('Enter at least two search characters, or enable abliterated model discovery.');
  }
  const search = [cleanQuery, includeAbliterated ? 'abliterated' : ''].filter(Boolean).join(' ');
  if (cursor !== undefined && (!cursor.trim() || cursor.length > 4096 || /[\r\n\0]/.test(cursor))) {
    throw new Error('The Hugging Face search cursor is invalid. Start a new search.');
  }
  const url = new URL('https://huggingface.co/api/models');
  url.searchParams.set('search', search);
  if (cursor) url.searchParams.set('cursor', cursor);
  url.searchParams.set('filter', 'gguf');
  url.searchParams.set('sort', 'downloads');
  url.searchParams.set('direction', '-1');
  url.searchParams.set('limit', '100');
  url.searchParams.set('full', 'true');
  let response: Response;
  try {
    response = await fetchPinnedPublic(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) });
  } catch {
    throw new Error('Hugging Face model search could not be reached.');
  }
  if (!response.ok) throw new Error('Hugging Face model search returned HTTP ' + response.status + '.');
  const payload = await response.json() as Array<{
    id?: unknown; tags?: unknown; cardData?: { license?: unknown; description?: unknown };
    downloads?: unknown; likes?: unknown; lastModified?: unknown; pipeline_tag?: unknown;
  }>;
  const models = payload.slice(0, 100).flatMap((item) => {
    if (typeof item.id !== 'string' || !/^[A-Za-z0-9._-]{1,96}\/[A-Za-z0-9._-]{1,96}$/.test(item.id)) return [];
    const tags = Array.isArray(item.tags) ? item.tags.filter((tag): tag is string => typeof tag === 'string').slice(0, 40) : [];
    if (!tags.some((tag) => /gguf/i.test(tag)) && !/gguf/i.test(item.id)) return [];
    const description = typeof item.cardData?.description === 'string' ? item.cardData.description : '';
    const abliterated = /abliterat|uncensored|heretic|obliterat|unfiltered/i.test(item.id + ' ' + tags.join(' ') + ' ' + description);
    if (includeAbliterated !== abliterated) return [];
    const licenseTag = tags.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '';
    const license = typeof item.cardData?.license === 'string' ? item.cardData.license : licenseTag || 'Not declared';
    return [{
      id: item.id,
      url: 'https://huggingface.co/' + item.id,
      description: description.slice(0, 500),
      license: license.slice(0, 80),
      downloads: Number.isSafeInteger(item.downloads) ? Number(item.downloads) : 0,
      likes: Number.isSafeInteger(item.likes) ? Number(item.likes) : 0,
      lastModified: typeof item.lastModified === 'string' ? item.lastModified : null,
      tags,
      abliterated
    }];
  });
  let nextCursor: string | null = null;
  const nextLink = response.headers.get('link')?.split(',').find((entry) => /rel\s*=\s*["']?next["']?/i.test(entry));
  const nextUrlMatch = nextLink?.match(/<([^>]+)>/);
  if (nextUrlMatch?.[1]) {
    try {
      const candidate = new URL(nextUrlMatch[1], url);
      if (candidate.origin === url.origin && candidate.pathname === url.pathname &&
          candidate.searchParams.get('search') === search &&
          candidate.searchParams.get('filter') === 'gguf') {
        nextCursor = candidate.searchParams.get('cursor');
      }
    } catch { /* Ignore malformed or untrusted pagination links. */ }
  }
  return { models, nextCursor };
}

export async function listHuggingFaceGgufFiles(repository: string): Promise<LocalAiGgufRepositoryFiles> {
  const cleanRepository = repository.trim();
  if (!/^[A-Za-z0-9._-]{1,96}\/[A-Za-z0-9._-]{1,96}$/.test(cleanRepository)) {
    throw new Error('Choose a valid Hugging Face model repository.');
  }
  const metadataResponse = await fetchPinnedPublic('https://huggingface.co/api/models/' + cleanRepository, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(20_000)
  });
  if (!metadataResponse.ok) throw new Error('The selected model repository could not be verified on Hugging Face.');
  const metadata = await metadataResponse.json() as {
    id?: unknown;
    sha?: unknown;
    gated?: unknown;
    cardData?: { license?: unknown };
    tags?: unknown;
  };
  if (metadata.id !== cleanRepository || typeof metadata.sha !== 'string' || !/^[a-f0-9]{7,64}$/i.test(metadata.sha) || metadata.gated) {
    throw new Error('The selected model repository is gated or has no immutable revision.');
  }
  const tags = Array.isArray(metadata.tags) ? metadata.tags.filter((tag): tag is string => typeof tag === 'string') : [];
  const rawLicense = typeof metadata.cardData?.license === 'string'
    ? metadata.cardData.license
    : tags.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '';
  const license = rawLicense.trim().replace(/[\r\n\0]/g, '').slice(0, 80);
  if (!license || /^(?:unknown|other|not declared)$/i.test(license)) {
    throw new Error('This repository does not declare a usable model license. Maxer will not install files without a declared license.');
  }

  const treeUrl = new URL('https://huggingface.co/api/models/' + cleanRepository + '/tree/' + metadata.sha);
  treeUrl.searchParams.set('recursive', 'true');
  treeUrl.searchParams.set('expand', 'true');
  treeUrl.searchParams.set('limit', '1000');
  const treeResponse = await fetchPinnedPublic(treeUrl, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(30_000)
  });
  if (!treeResponse.ok) throw new Error('The repository file list could not be verified.');
  const treeText = await treeResponse.text();
  if (treeText.length > 12 * 1024 * 1024) throw new Error('The repository contains too much file metadata to inspect safely.');
  let tree: unknown;
  try { tree = JSON.parse(treeText) as unknown; }
  catch { throw new Error('Hugging Face returned invalid repository file metadata.'); }
  if (!Array.isArray(tree)) throw new Error('Hugging Face returned an unexpected repository file list.');

  const files = tree.flatMap((item): LocalAiGgufFileOption[] => {
    if (!item || typeof item !== 'object') return [];
    const entry = item as { type?: unknown; path?: unknown; size?: unknown; lfs?: { oid?: unknown; size?: unknown } };
    if (entry.type !== 'file' || typeof entry.path !== 'string') return [];
    const filename = entry.path;
    if (filename.length > 240 || filename.startsWith('/') || filename.includes('\\') ||
        filename.includes('\0') || filename.split('/').some((part) => !part || part === '.' || part === '..') ||
        !filename.toLowerCase().endsWith('.gguf')) return [];
    const sha256 = parseHubSha256(typeof entry.lfs?.oid === 'string' ? entry.lfs.oid : null);
    const size = Number(entry.lfs?.size ?? entry.size);
    if (!sha256 || !Number.isSafeInteger(size) || size < 1024 * 1024 || size > MAX_MODEL_BYTES) return [];
    return [{ filename, sizeBytes: size, sha256 }];
  }).toSorted((a, b) => a.sizeBytes - b.sizeBytes || a.filename.localeCompare(b.filename)).slice(0, 1000);

  return { repository: cleanRepository, revision: metadata.sha, license, files };
}

export function recommendLocalAiSettings(hardware: LocalAiHardware): Pick<LocalAiSettings, 'performanceMode' | 'contextTokens' | 'threads' | 'gpuLayers' | 'maxMemoryPercent' | 'reasoningEffort' | 'maxOutputTokens' | 'temperature' | 'topP' | 'repeatPenalty'> {
  const totalRam = Math.max(0, hardware.totalMemoryBytes);
  const availableRam = Math.max(0, hardware.availableMemoryBytes);
  const availableDedicatedGpuMemory = Math.max(0, ...hardware.gpu
    .filter((gpu) => (gpu.vendor === 'nvidia' || gpu.vendor === 'amd') && gpu.memoryKind !== 'shared')
    .map((gpu) => gpu.memoryFreeBytes ?? gpu.memoryBytes ?? 0));
  const hasAccelerator = hardware.gpu.some((gpu) => gpu.backend !== 'cpu');
  const lowMemory = totalRam < 12 * GIB || availableRam < 6 * GIB;
  const fullPower = !lowMemory && totalRam >= 32 * GIB && availableRam >= 12 * GIB;
  return {
    performanceMode: lowMemory ? 'low-memory' : fullPower ? 'full-power' : 'balanced',
    contextTokens: totalRam >= 64 * GIB && availableRam >= 28 * GIB ? 32768
      : totalRam >= 32 * GIB && availableRam >= 12 * GIB ? 16384
        : totalRam >= 12 * GIB && availableRam >= 6 * GIB ? 8192 : 4096,
    threads: Math.max(1, Math.min(64, lowMemory ? Math.floor(hardware.cpuThreads / 2) : fullPower ? hardware.cpuThreads : hardware.cpuThreads - 1)),
    gpuLayers: hasAccelerator ? -1 : 0,
    maxMemoryPercent: availableDedicatedGpuMemory >= 12 * GIB ? 75 : 65,
    reasoningEffort: lowMemory ? 'quick' : fullPower ? 'deep' : 'balanced',
    maxOutputTokens: lowMemory ? 2048 : fullPower ? 8192 : 4096,
    temperature: 0.2,
    topP: 0.9,
    repeatPenalty: 1.05
  };
}

export function getLocalAiModelDownloadBytes(model: LocalAiModel): number {
  // Catalog sizeBytes already includes the writing model's base and LoRA adapter.
  return model.sizeBytes;
}

export function getModelDiskRequirement(sizeBytes: number): number {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) return Number.POSITIVE_INFINITY;
  const requiredBytes = Math.ceil(sizeBytes + Math.max(512 * 1024 * 1024, sizeBytes * 0.08));
  return Number.isSafeInteger(requiredBytes) ? requiredBytes : Number.POSITIVE_INFINITY;
}

export function hasSufficientDiskSpace(availableBytes: number | null, requiredBytes: number): boolean | null {
  if (availableBytes === null || !Number.isFinite(availableBytes) || availableBytes < 0) return null;
  return availableBytes >= requiredBytes;
}

export function getLocalAiModelDownloadStatus(
  downloadBytes: number,
  availableStorageBytes: number | null,
  installed = false
): {
  installable: boolean;
  installabilityReason: 'insufficient_storage' | 'storage_unknown' | null;
  diskRequirementBytes: number;
  diskEnough: boolean | null;
} {
  const diskRequirementBytes = installed ? 0 : getModelDiskRequirement(downloadBytes);
  const diskEnough = installed ? true : hasSufficientDiskSpace(availableStorageBytes, diskRequirementBytes);
  return {
    installable: diskEnough === true,
    installabilityReason: diskEnough === false ? 'insufficient_storage' : diskEnough === null ? 'storage_unknown' : null,
    diskRequirementBytes,
    diskEnough
  };
}

function getLocalAiStorage(path = getDataDirectory()): LocalAiStorage {
  try {
    const stats = statfsSync(path);
    const blockSize = Number(stats.bsize);
    return {
      path,
      totalBytes: Math.max(0, Number(stats.blocks) * blockSize),
      availableBytes: Math.max(0, Number(stats.bavail) * blockSize)
    };
  } catch {
    return { path, totalBytes: null, availableBytes: null };
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return 'an unknown amount';
  const gib = bytes / GIB;
  return gib >= 1 ? gib.toFixed(1) + ' GiB' : (bytes / (1024 * 1024)).toFixed(0) + ' MiB';
}

function assertDiskSpace(requiredBytes: number, purpose: string): void {
  const storage = getLocalAiStorage();
  if (storage.availableBytes === null) {
    throw new Error('Maxer could not verify free disk space for ' + purpose + '. Check that the model storage directory is accessible, then refresh hardware status.');
  }
  if (!hasSufficientDiskSpace(storage.availableBytes, requiredBytes)) {
    throw new Error('Not enough disk space for ' + purpose + '. Need at least ' + formatBytes(requiredBytes) + ' free; only ' + formatBytes(storage.availableBytes) + ' is available on ' + storage.path + '. Free disk space or choose another Maxer data directory before installing.');
  }
}

export function recommendLocalAiModel(hardware: LocalAiHardware): LocalAiModel {
  const totalRam = Math.max(0, hardware.totalMemoryBytes);
  const availableRam = hardware.availableMemoryBytes > 0
    ? Math.min(totalRam || hardware.availableMemoryBytes, hardware.availableMemoryBytes)
    : Math.floor(totalRam * 0.5);
  const cpuThreads = Math.max(1, hardware.cpuThreads || 1);
  const availableDedicatedGpuMemory = Math.max(0, ...hardware.gpu
    .filter((gpu) => (gpu.vendor === 'nvidia' || gpu.vendor === 'amd') && gpu.memoryKind !== 'shared')
    .map((gpu) => gpu.memoryFreeBytes ?? gpu.memoryBytes ?? 0));
  const unifiedGpuMemory = Math.max(0, ...hardware.gpu
    .filter((gpu) => gpu.vendor === 'apple' && gpu.memoryKind === 'unified')
    .map((gpu) => gpu.memoryBytes ?? gpu.memoryFreeBytes ?? 0));
  const storageAvailable = hardware.storage?.availableBytes ?? null;
  const canRun = (candidate: LocalAiModel, minimumThreads = candidate.minimumCpuThreads ?? 2): boolean => {
    const memoryFits = totalRam >= candidate.minimumMemoryBytes &&
      availableRam >= candidate.estimatedRuntimeMemoryBytes * 1.15 + 512 * 1024 * 1024;
    const cpuFits = cpuThreads >= minimumThreads;
    const diskFits = storageAvailable === null || storageAvailable >= getModelDiskRequirement(getLocalAiModelDownloadBytes(candidate));
    return memoryFits && cpuFits && diskFits;
  };

  const workstation = getLocalAiModelDefinition('qwen35-general-27b');
  if (canRun(workstation, 12) &&
    ((availableDedicatedGpuMemory >= 20 * GIB && totalRam >= 48 * GIB) ||
      (totalRam >= 64 * GIB && availableRam >= 28 * GIB))) return workstation;

  const highCapability = getLocalAiModelDefinition('qwen35-general-9b');
  if (canRun(highCapability, 8) &&
    ((totalRam >= 32 * GIB && availableRam >= 12 * GIB &&
      (availableDedicatedGpuMemory >= 8 * GIB || unifiedGpuMemory >= 24 * GIB)) ||
      (totalRam >= 64 * GIB && availableRam >= 20 * GIB))) return highCapability;

  const acceleratorWriting = getLocalAiModelDefinition('qwen35-writing-4b');
  if (availableDedicatedGpuMemory >= 6 * GIB && canRun(acceleratorWriting, 4)) return acceleratorWriting;

  const resumeSpecialist = getLocalAiModelDefinition('apex-resume-qwen25-3b');
  if (canRun(resumeSpecialist, 4)) return resumeSpecialist;

  const general4b = getLocalAiModelDefinition('qwen35-general-4b');
  if (canRun(general4b, 4)) return general4b;

  const balanced = getLocalAiModelDefinition('qwen35-general-2b');
  if (canRun(balanced, 2)) return balanced;

  return getLocalAiModelDefinition('qwen35-general-0.8b');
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

function memoryMibToBytes(value: string | undefined): number | null {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed * 1024 * 1024 : null;
}

export async function detectLocalAiHardware(force = false): Promise<LocalAiHardware> {
  if (!force && hardwareCache && hardwareCache.expiresAt > Date.now()) return hardwareCache.value;
  const cpuList = cpus();
  let cpuModel = cpuList[0]?.model?.trim() || 'Unknown CPU';
  const totalMemoryBytes = totalmem();
  let availableMemoryBytes = freemem();
  let detectedTotalMemory = totalMemoryBytes;
  let detectedCpuThreads = cpuList.length;
  let detectedPhysicalCpuCores: number | undefined;
  let cpuFeatures: string[] = [];
  if (platform() === 'linux') {
    try {
      const [memory, memoryLimit, memoryCurrent, cpuQuota, cpuInfo, cpuSet] = await Promise.all([
        readFile('/proc/meminfo', 'utf8'),
        readFile('/sys/fs/cgroup/memory.max', 'utf8').catch(() => ''),
        readFile('/sys/fs/cgroup/memory.current', 'utf8').catch(() => ''),
        readFile('/sys/fs/cgroup/cpu.max', 'utf8').catch(() => ''),
        readFile('/proc/cpuinfo', 'utf8').catch(() => ''),
        readFile('/sys/fs/cgroup/cpuset.cpus.effective', 'utf8').catch(() => '')
      ]);
      const available = /^MemAvailable:\s+(\d+)\s+kB/m.exec(memory);
      if (available) availableMemoryBytes = Number(available[1]) * 1024;
      const processorModel = /^model name\s*:\s*(.+)$/mi.exec(cpuInfo)?.[1]?.trim();
      if (processorModel) cpuModel = processorModel;
      const featureLine = /^(?:flags|Features)\s*:\s*(.+)$/mi.exec(cpuInfo)?.[1] ?? '';
      const featureSet = new Set(featureLine.toLowerCase().split(/\s+/).filter(Boolean));
      cpuFeatures = ['avx', 'avx2', 'avx512f', 'fma', 'bmi2', 'neon', 'asimd', 'sve'].filter((feature) => featureSet.has(feature));
      const cpuBlocks = cpuInfo.split(/\n\s*\n/).filter(Boolean);
      const coreIds = cpuBlocks.flatMap((block) => {
        const socket = /^physical id\s*:\s*(\d+)/mi.exec(block)?.[1] ?? '0';
        const core = /^core id\s*:\s*(\d+)/mi.exec(block)?.[1];
        return core ? [socket + ':' + core] : [];
      });
      if (coreIds.length) detectedPhysicalCpuCores = new Set(coreIds).size;
      else {
        const coresPerSocket = Number(/^cpu cores\s*:\s*(\d+)/mi.exec(cpuInfo)?.[1]);
        const sockets = new Set(cpuBlocks.map((block) => /^physical id\s*:\s*(\d+)/mi.exec(block)?.[1]).filter(Boolean));
        if (Number.isSafeInteger(coresPerSocket) && coresPerSocket > 0) detectedPhysicalCpuCores = coresPerSocket * Math.max(1, sockets.size);
      }
      const limit = Number(memoryLimit.trim());
      const current = Number(memoryCurrent.trim());
      if (Number.isSafeInteger(limit) && limit > 0 && limit < detectedTotalMemory && Number.isSafeInteger(current) && current >= 0) {
        detectedTotalMemory = limit;
        availableMemoryBytes = Math.min(availableMemoryBytes, Math.max(0, limit - current));
      }
      const [quota, period] = cpuQuota.trim().split(/\s+/).map(Number);
      if (typeof quota === 'number' && Number.isFinite(quota) && quota > 0 && typeof period === 'number' && Number.isFinite(period) && period > 0) {
        detectedCpuThreads = Math.max(1, Math.min(detectedCpuThreads, Math.ceil(quota / period)));
      }
      const cpusetCount = cpuSet.trim().split(',').filter(Boolean).reduce((total, range) => {
        const [first = Number.NaN, last = Number.NaN] = range.split('-').map(Number);
        return total + (Number.isFinite(first) ? Math.max(1, Number.isFinite(last) ? last - first + 1 : 1) : 0);
      }, 0);
      if (cpusetCount > 0) detectedCpuThreads = Math.max(1, Math.min(detectedCpuThreads, cpusetCount));
    } catch { /* Fall back to the host operating-system estimates. */ }
  }

  const gpu: LocalAiHardware['gpu'] = [];
  if (platform() === 'darwin') {
    const [output, cpuBrand, cpuFeatureText, physicalCoreText] = await Promise.all([
      commandOutput('system_profiler', ['SPDisplaysDataType', '-json'], 4000),
      commandOutput('sysctl', ['-n', 'machdep.cpu.brand_string']),
      commandOutput('sysctl', ['-n', 'machdep.cpu.features']),
      commandOutput('sysctl', ['-n', 'hw.physicalcpu'])
    ]);
    if (cpuBrand) cpuModel = cpuBrand;
    detectedPhysicalCpuCores = Number(physicalCoreText) || detectedPhysicalCpuCores;
    cpuFeatures = cpuFeatureText.toLowerCase().split(/\s+/).filter((feature) => ['avx1.0', 'avx2.0', 'fma'].includes(feature));
    try {
      const parsed = JSON.parse(output) as { SPDisplaysDataType?: Array<Record<string, unknown>> };
      for (const item of parsed.SPDisplaysDataType ?? []) {
        // oxlint-disable-next-line eslint/no-underscore-dangle -- required external runtime or provider field name.
const name = String(item.sppci_model ?? item._name ?? 'Apple GPU');
        const memoryText = String(item.spdisplays_vram ?? '');
        const memoryMatch = /(\d+)\s*(GB|MB)/i.exec(memoryText);
        const memoryBytes = memoryMatch
          ? Number(memoryMatch[1]) * ((memoryMatch[2] ?? '').toUpperCase() === 'GB' ? GIB : 1024 * 1024)
          : null;
        const vendor = parseGpuVendor(name) === 'unknown' ? 'apple' : parseGpuVendor(name);
        const unified = vendor === 'apple' || /dynamic|shared|unified/i.test(memoryText);
        const detectedMemory = memoryBytes ?? (unified ? detectedTotalMemory : null);
        gpu.push({ name, vendor, memoryBytes: detectedMemory, memoryFreeBytes: unified ? availableMemoryBytes : null, memoryKind: unified ? 'unified' : detectedMemory ? 'dedicated' : 'unknown', backend: 'metal' });
      }
    } catch { gpu.push({ name: 'Apple GPU', vendor: 'apple', memoryBytes: null, backend: 'metal' }); }
  } else {
    if (platform() === 'win32') {
      const cpuOutput = await commandOutput('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_Processor | Select-Object -First 1 Name,NumberOfCores,NumberOfLogicalProcessors | ConvertTo-Json -Compress)'], 2500);
      try {
        const cpu = JSON.parse(cpuOutput) as { Name?: string; NumberOfCores?: number; NumberOfLogicalProcessors?: number };
        if (cpu.Name) cpuModel = cpu.Name;
        if (Number.isSafeInteger(cpu.NumberOfCores) && Number(cpu.NumberOfCores) > 0) detectedPhysicalCpuCores = Number(cpu.NumberOfCores);
        if (Number.isSafeInteger(cpu.NumberOfLogicalProcessors) && Number(cpu.NumberOfLogicalProcessors) > 0) detectedCpuThreads = Math.min(detectedCpuThreads, Number(cpu.NumberOfLogicalProcessors));
      } catch { /* Use the host Node.js CPU details when WMI is unavailable. */ }
    }
    const nvidia = await commandOutput('nvidia-smi', ['--query-gpu=name,memory.total,memory.free,memory.used,driver_version', '--format=csv,noheader,nounits']);
    if (nvidia) {
      for (const line of nvidia.split(/\r?\n/)) {
        const [name, memory, free, used, driver] = line.split(',').map((part) => part.trim());
        gpu.push({ name: name || 'NVIDIA GPU', vendor: 'nvidia', memoryBytes: memoryMibToBytes(memory), memoryFreeBytes: memoryMibToBytes(free), memoryUsedBytes: memoryMibToBytes(used), memoryKind: 'dedicated', driverVersion: driver || null, backend: 'cuda' });
      }
    }
    if (platform() === 'linux') {
      const pci = await commandOutput('lspci', ['-nn'], 1800);
      const displayLines = pci.split(/\r?\n/).filter((line) => /vga compatible controller|3d controller|display controller/i.test(line));
      for (const line of displayLines) {
        const name = line.split(': ').slice(1).join(': ').replace(/\s*\[[0-9a-f]{4}:[0-9a-f]{4}\].*$/i, '').trim() || line;
        const vendor = parseGpuVendor(name);
        if (vendor === 'nvidia' && gpu.some((device) => device.vendor === 'nvidia')) continue;
        if (gpu.some((device) => device.name.toLowerCase() === name.toLowerCase())) continue;
        gpu.push({ name, vendor, memoryBytes: null, memoryKind: vendor === 'intel' ? 'shared' : 'unknown', backend: 'cpu' });
      }
    }
    if (platform() === 'win32') {
      const output = await commandOutput('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', '(Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress)'], 2500);
      try {
        const parsed = JSON.parse(output) as Array<{ Name?: string; AdapterRAM?: number; DriverVersion?: string }> | { Name?: string; AdapterRAM?: number; DriverVersion?: string };
        for (const item of Array.isArray(parsed) ? parsed : [parsed]) {
          const name = item.Name ?? 'Unknown GPU';
          const vendor = parseGpuVendor(name);
          if (vendor === 'nvidia' && gpu.some((device) => device.vendor === 'nvidia')) continue;
          if (gpu.some((device) => device.name.toLowerCase() === name.toLowerCase())) continue;
          const adapterMemory = Number(item.AdapterRAM);
          const memoryIsTruncated = adapterMemory >= 0xffffffff;
          gpu.push({ name, vendor, memoryBytes: adapterMemory > 0 && !memoryIsTruncated ? adapterMemory : null, memoryKind: adapterMemory > 0 && !memoryIsTruncated ? 'dedicated' : 'unknown', driverVersion: item.DriverVersion ?? null, backend: 'cpu' });
        }
      } catch { /* GPU detection is optional. */ }
    }
    if (gpu.some((device) => device.vendor === 'amd')) {
      const rocm = await commandOutput('rocm-smi', ['--showproductname', '--showmeminfo', 'vram'], 2200);
      const parseMemory = (label: string) => {
        const match = new RegExp('(?:' + label + ')(?:\\s*\\(B\\))?\\s*[:=]\\s*([\\d,.]+)\\s*(B|KB|MB|GB)?', 'i').exec(rocm);
        if (!match) return null;
        const amount = Number((match[1] ?? '').replace(/,/g, ''));
        const unit = (match[2] ?? 'B').toUpperCase();
        const multiplier = unit === 'GB' ? GIB : unit === 'MB' ? 1024 * 1024 : unit === 'KB' ? 1024 : 1;
        return Number.isFinite(amount) && amount > 0 ? amount * multiplier : null;
      };
      if (rocm) {
        const totalBytes = parseMemory('VRAM Total Memory|Total Memory|VRAM Total');
        const freeBytes = parseMemory('VRAM Free Memory|Free Memory|VRAM Free');
        const usedBytes = parseMemory('VRAM Total Used Memory|Total Used Memory|Used Memory|VRAM Used');
        const availableBytes = freeBytes ?? (totalBytes !== null && usedBytes !== null ? Math.max(0, totalBytes - usedBytes) : null);
        for (const device of gpu.filter((item) => item.vendor === 'amd')) {
          device.backend = 'rocm';
          device.memoryBytes = totalBytes;
          device.memoryFreeBytes = availableBytes;
          device.memoryUsedBytes = usedBytes ?? (totalBytes !== null && availableBytes !== null ? Math.max(0, totalBytes - availableBytes) : null);
          device.memoryKind = 'dedicated';
        }
      }
    }
    if (gpu.some((device) => device.backend === 'cpu')) {
      const vulkan = await commandOutput(platform() === 'win32' ? 'vulkaninfo.exe' : 'vulkaninfo', ['--summary'], 2200);
      if (vulkan) {
        for (const device of gpu.filter((item) => item.backend === 'cpu' && item.vendor !== 'unknown')) device.backend = 'vulkan';
      }
    }
  }

  const storage = getLocalAiStorage();
  const value: LocalAiHardware = {
    platform: platform(),
    architecture: arch(),
    cpuModel,
    cpuThreads: Math.max(1, detectedCpuThreads),
    ...(detectedPhysicalCpuCores ? { cpuPhysicalCores: Math.max(1, detectedPhysicalCpuCores) } : {}),
    cpuFeatures,
    totalMemoryBytes: detectedTotalMemory,
    availableMemoryBytes,
    storage,
    gpu
  };
  hardwareCache = { value, expiresAt: Date.now() + 60_000 };
  return value;
}

export interface DiscoveredLocalAiFiles {
  models: Array<{ path: string; filename: string; sizeBytes: number }>;
  runtimes: Array<{ path: string; filename: string; sizeBytes: number }>;
}

export function discoverLocalAiFiles(): DiscoveredLocalAiFiles {
  const home = homedir();
  const pathRoots = (process.env.PATH ?? '').split(process.platform === 'win32' ? ';' : ':').filter(Boolean);
  const configuredRoots = process.env.MAXER_LOCAL_MODELS_DIR?.split(process.platform === 'win32' ? ';' : ':').filter(Boolean) ?? [];
  const modelRoots = [
    ...configuredRoots,
    join(home, 'Models'), join(home, 'models'), join(home, 'Downloads'),
    join(home, 'llama.cpp', 'models'), join(home, '.cache', 'llama.cpp'),
    join(home, '.cache', 'huggingface', 'hub'), join(home, '.local', 'share', 'llama.cpp')
  ].filter((value, index, all) => value && all.indexOf(value) === index);
  const executableRoots = [
    join(home, '.local', 'bin'), ...pathRoots, '/usr/local/bin', '/usr/bin'
  ].filter((value, index, all) => value && all.indexOf(value) === index);
  const models: DiscoveredLocalAiFiles['models'] = [];
  const runtimes: DiscoveredLocalAiFiles['runtimes'] = [];
  const visited = new Set<string>();
  let visitedDirectories = 0;
  const addFile = (path: string, name: string): void => {
    try {
      const info = lstatSync(path);
      if (!info.isFile() || info.isSymbolicLink() || info.size < 1024) return;
      if (/\.gguf$/i.test(name) && info.size >= 1024 * 1024 && info.size <= MAX_MODEL_BYTES && models.length < 50) {
        const descriptor = openSync(path, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
        try {
          const magic = Buffer.alloc(4);
          if (readSync(descriptor, magic, 0, 4, 0) === 4 && magic.toString('ascii') === 'GGUF') {
            models.push({ path, filename: name, sizeBytes: info.size });
          }
        } finally { closeSync(descriptor); }
      }
      if (/^llama-server(?:\.exe)?$/i.test(name) && info.size <= MAX_RUNTIME_BYTES && runtimes.length < 20) {
        if (process.platform === 'win32') runtimes.push({ path, filename: name, sizeBytes: info.size });
        else {
          try { accessSync(path, fsConstants.X_OK); runtimes.push({ path, filename: name, sizeBytes: info.size }); } catch {}
        }
      }
    } catch { /* Unreadable or disappearing files are not candidates. */ }
  };
  const walk = (directory: string, depth: number): void => {
    if (depth < 0 || visitedDirectories >= 500 || visited.has(directory) ||
        (models.length >= 50 && runtimes.length >= 20)) return;
    try {
      const directoryInfo = lstatSync(directory);
      if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) return;
    } catch { return; }
    visited.add(directory);
    visitedDirectories += 1;
    let entries;
    try { entries = readdirSync(directory, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isFile()) addFile(path, entry.name);
      else if (entry.isDirectory() && !['node_modules', '.git', 'proc', 'sys', 'dev', 'tmp'].includes(entry.name)) {
        walk(path, depth - 1);
      }
    }
  };
  for (const root of modelRoots) walk(resolvePath(root), 5);
  for (const root of executableRoots) {
    if (runtimes.length >= 20) break;
    let entries;
    try {
      const directoryInfo = lstatSync(resolvePath(root));
      if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) continue;
      entries = readdirSync(resolvePath(root), { withFileTypes: true });
    } catch { continue; }
    for (const entry of entries) {
      if (entry.isFile() && !entry.isSymbolicLink()) addFile(join(resolvePath(root), entry.name), entry.name);
      if (runtimes.length >= 20) break;
    }
  }
  return {
    models: models.toSorted((left, right) => left.filename.localeCompare(right.filename)).slice(0, 50),
    runtimes: runtimes.toSorted((left, right) => left.path.localeCompare(right.path)).slice(0, 20)
  };
}

export async function adoptLocalAiFiles(input: { modelPath?: string; runtimePath?: string }): Promise<LocalAiSettings> {
  const patch: Partial<LocalAiSettings> = {};
  if (input.modelPath !== undefined) {
    const file = resolvePath(input.modelPath);
    const info = lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink() || !file.toLowerCase().endsWith('.gguf') ||
        info.size < 1024 * 1024 || info.size > MAX_MODEL_BYTES) {
      throw new Error('Choose a regular GGUF file of at least 1 MiB. Symbolic links are not accepted.');
    }
    const descriptor = openSync(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    try {
      const magic = Buffer.alloc(4);
      if (readSync(descriptor, magic, 0, 4, 0) !== 4 || magic.toString('ascii') !== 'GGUF') {
        throw new Error('The selected model does not have a valid GGUF header.');
      }
    } finally { closeSync(descriptor); }
    patch.modelId = 'custom';
    patch.customModelPath = file;
    patch.customModelName = basename(file);
    patch.customModelSha256 = await hashCustomModel(file);
  }
  if (input.runtimePath !== undefined) {
    const file = resolvePath(input.runtimePath);
    const info = lstatSync(file);
    if (!info.isFile() || info.isSymbolicLink() || info.size < 1024 || info.size > MAX_RUNTIME_BYTES) {
      throw new Error('Choose a regular llama-server executable no larger than 650 MiB.');
    }
    if (process.platform !== 'win32') accessSync(file, fsConstants.X_OK);
    patch.runtimePath = file;
    patch.runtimeSha256 = await hashLocalExecutable(file);
  }
  if (!Object.keys(patch).length) throw new Error('Select a discovered model or llama-server executable.');
  const current = getLocalAiSettings();
  const hasModel = input.modelPath !== undefined || current.modelId === 'custom' && Boolean(current.customModelPath);
  const hasRuntime = input.runtimePath !== undefined || Boolean(current.runtimePath);
  if (hasModel && hasRuntime) {
    patch.provider = 'local';
    patch.enabled = true;
    patch.setupCompletedAt = new Date().toISOString();
  }
  return saveSettings(patch);
}

function readManagedModelSha256(file: string): string | null {
  const sidecar = file + '.sha256';
  let descriptor: number;
  try {
    const info = lstatSync(sidecar);
    if (!info.isFile() || info.isSymbolicLink() || info.size < 64 || info.size > 80) return null;
    descriptor = openSync(sidecar, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  } catch { return null; }
  try {
    const info = fstatSync(descriptor);
    if (!info.isFile() || info.size < 64 || info.size > 80) return null;
    const bytes = Buffer.alloc(80);
    const length = readSync(descriptor, bytes, 0, bytes.length, 0);
    const digest = bytes.subarray(0, length).toString('utf8').trim().toLowerCase();
    return /^[a-f0-9]{64}$/.test(digest) ? digest : null;
  } finally { closeSync(descriptor); }
}

function writeManagedModelSha256(file: string, digest: string): void {
  const normalized = digest.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalized)) throw new Error('A valid SHA-256 digest is required for a managed model file.');
  const sidecar = file + '.sha256';
  const temporary = sidecar + '.' + randomUUID() + '.tmp';
  try {
    writeFileSync(temporary, normalized + '\n', { flag: 'wx', mode: 0o600 });
    try { chmodSync(temporary, 0o600); } catch { /* Windows ACLs are managed by the user account. */ }
    rmSync(sidecar, { force: true });
    renameSync(temporary, sidecar);
  } finally { rmSync(temporary, { force: true }); }
}

async function assertManagedModelIntegrity(file: string): Promise<void> {
  const expected = readManagedModelSha256(file);
  if (!expected) throw new Error('The managed model has no approved SHA-256 sidecar. Reinstall it through the AI Model Setup Wizard.');
  const actual = await hashCustomModel(file);
  if (actual !== expected) throw new Error('The managed model no longer matches its approved SHA-256. Reinstall it through the AI Model Setup Wizard.');
}

export async function assertLocalAiManagedModelIntegrity(file: string): Promise<void> {
  const root = resolvePath(getDataDirectory(), 'local-ai', 'models');
  const target = resolvePath(file);
  const relativePath = relative(root, target);
  if (!relativePath || relativePath === '..' || relativePath.startsWith('../') ||
      relativePath.startsWith('..\\') || isAbsolute(relativePath)) {
    throw new Error('The requested model is outside Maxer’s managed local-AI model directory.');
  }
  await assertManagedModelIntegrity(target);
}

function modelFilePath(modelId: string, customPath = getLocalAiSettings().customModelPath): string | null {
  if (modelId === 'custom') {
    if (!customPath) return null;
    const file = resolvePath(customPath);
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
    return info.isFile() && !info.isSymbolicLink() && Boolean(readManagedModelSha256(file)) ? file : null;
  } catch { return null; }
}

function modelAdapterFilePath(modelId: string): string | null {
  const model = MODELS.find((item) => item.id === modelId);
  if (!model?.adapterFilename) return null;
  const directory = join(getDataDirectory(), 'local-ai', 'models', model.id);
  try {
    const file = join(directory, model.adapterFilename);
    const info = lstatSync(file);
    return info.isFile() && !info.isSymbolicLink() && Boolean(readManagedModelSha256(file)) ? file : null;
  } catch { return null; }
}

function hashLocalFile(file: string, maximumBytes: number, description: string): Promise<string> {
  const pathInfo = lstatSync(file);
  if (!pathInfo.isFile() || pathInfo.isSymbolicLink()) {
    throw new Error('The ' + description + ' path must not be a symbolic link.');
  }

  const descriptor = openSync(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  let openedInfo: ReturnType<typeof fstatSync>;
  try {
    openedInfo = fstatSync(descriptor);
    if (!openedInfo.isFile() || openedInfo.dev !== pathInfo.dev || openedInfo.ino !== pathInfo.ino ||
        openedInfo.size < 1 || openedInfo.size > maximumBytes) {
      throw new Error('The ' + description + ' changed while it was being opened or exceeds its size limit.');
    }
  } catch (error) {
    closeSync(descriptor);
    throw error;
  }

  const stream = createReadStream(file, {
    fd: descriptor,
    autoClose: true,
    highWaterMark: 1024 * 1024
  });
  return new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256');
    let bytesRead = 0;
    stream.on('data', (chunk: Buffer) => {
      bytesRead += chunk.length;
      if (bytesRead > maximumBytes) {
        stream.destroy(new Error('The ' + description + ' exceeds its size limit.'));
        return;
      }
      hash.update(chunk);
    });
    stream.once('error', reject);
    stream.once('end', () => {
      try {
        if (bytesRead !== openedInfo.size) {
          throw new Error('The ' + description + ' changed while it was being hashed.');
        }
        const finalInfo = fstatSync(descriptor);
        if (finalInfo.dev !== openedInfo.dev || finalInfo.ino !== openedInfo.ino ||
            finalInfo.size !== openedInfo.size || finalInfo.mtimeMs !== openedInfo.mtimeMs ||
            finalInfo.ctimeMs !== openedInfo.ctimeMs) {
          throw new Error('The ' + description + ' changed while it was being hashed.');
        }
        resolve(hash.digest('hex'));
      } catch (error) {
        reject(error);
      }
    });
  });
}

async function hashLocalExecutable(file: string): Promise<string> {
  return hashLocalFile(file, MAX_RUNTIME_BYTES, 'runtime executable');
}

async function hashCustomModel(file: string): Promise<string> {
  return hashLocalFile(file, MAX_MODEL_BYTES, 'custom GGUF model');
}

function isManagedRuntimePath(file: string): boolean {
  const root = resolvePath(getDataDirectory(), 'local-ai', 'runtime');
  const relativePath = relative(root, resolvePath(file));
  return Boolean(relativePath) && relativePath !== '..' &&
    !relativePath.startsWith('../') && !relativePath.startsWith('..\\') && !isAbsolute(relativePath);
}

function runtimeFilePath(settings = getLocalAiSettings()): string | null {
  const configured = settings.runtimePath.trim();
  if (configured) {
    const file = resolvePath(configured);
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


const RECOMMENDATION_EMBEDDING_MODEL: LocalAiModel = {
  id: 'nomic-embed-text-v1.5',
  name: 'Nomic Embed Text v1.5 · Recommendations',
  description: 'Dedicated local embedding model for semantic job and career matching.',
  repository: 'nomic-ai/nomic-embed-text-v1.5-GGUF',
  filename: 'nomic-embed-text-v1.5.Q4_K_M.gguf',
  quantization: 'Q4_K_M',
  sizeBytes: 85 * 1024 * 1024,
  estimatedRuntimeMemoryBytes: 700 * 1024 * 1024,
  minimumMemoryBytes: 2 * GIB,
  license: 'Apache-2.0',
  tasks: ['Semantic job retrieval', 'Career similarity'],
  specialist: true
};

export function getLocalAiRuntimePath(): string | null {
  return runtimeFilePath(getLocalAiSettings());
}

function isWithinManagedModelDirectory(file: string): boolean {
  const root = resolvePath(getDataDirectory(), 'local-ai', 'models');
  const target = resolvePath(file);
  const relativePath = relative(root, target);
  return Boolean(relativePath) && relativePath !== '..' && !relativePath.startsWith('../') &&
    !relativePath.startsWith('..\\') && !isAbsolute(relativePath);
}

function assertLocalRecommendationEmbeddingFile(file: string): void {
  const info = lstatSync(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size < 1024 * 1024 || info.size > MAX_MODEL_BYTES) {
    throw new Error('The Nomic embedding model must be a regular GGUF file of at least 1 MB.');
  }
  const descriptor = openSync(file, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
  try {
    const opened = fstatSync(descriptor);
    if (!opened.isFile() || opened.dev !== info.dev || opened.ino !== info.ino || opened.size !== info.size) {
      throw new Error('The Nomic embedding model changed while it was being opened.');
    }
    const magic = Buffer.alloc(4);
    if (readSync(descriptor, magic, 0, 4, 0) !== 4 || magic.toString('ascii') !== 'GGUF') {
      throw new Error('The selected Nomic embedding model is not a valid GGUF file.');
    }
  } finally { closeSync(descriptor); }
}

export function getRecommendationEmbeddingModelPath(): string | null {
  const managed = join(getDataDirectory(), 'local-ai', 'models', 'recommendation-embeddings', RECOMMENDATION_EMBEDDING_MODEL.filename);
  try {
    const info = lstatSync(managed);
    if (info.isFile() && !info.isSymbolicLink() && info.size >= 1024 * 1024 && info.size <= MAX_MODEL_BYTES &&
        readManagedModelSha256(managed)) {
      assertLocalRecommendationEmbeddingFile(managed);
      return managed;
    }
  } catch { /* Continue to the previously supported scanned-folder path. */ }

  const discovered = discoverLocalAiFiles().models.find((item) =>
    /nomic.*embed.*text.*v?1[._-]?5/i.test(item.filename)
  );
  if (!discovered) return null;
  try {
    assertLocalRecommendationEmbeddingFile(discovered.path);
    return discovered.path;
  } catch { return null; }
}

export async function assertRecommendationEmbeddingModelIntegrity(file: string): Promise<void> {
  const target = resolvePath(file);
  if (isWithinManagedModelDirectory(target)) {
    await assertManagedModelIntegrity(target);
    assertLocalRecommendationEmbeddingFile(target);
    return;
  }
  const discovered = discoverLocalAiFiles().models.some((item) => resolvePath(item.path) === target);
  if (!discovered) {
    throw new Error('The selected embedding model is neither a managed Maxer download nor a verified regular GGUF file in a scanned model directory.');
  }
  assertLocalRecommendationEmbeddingFile(target);
  await hashCustomModel(target);
}
export async function installRecommendationEmbeddingModel(): Promise<string> {
  const existing = getRecommendationEmbeddingModelPath();
  if (existing) {
    try {
      await assertRecommendationEmbeddingModelIntegrity(existing);
      return existing;
    } catch {
      // Replace a corrupted managed copy using the pinned upstream SHA-256.
    }
  }
  const artifact = await resolveModelFile(RECOMMENDATION_EMBEDDING_MODEL);
  assertDiskSpace(getModelDiskRequirement(artifact.size), RECOMMENDATION_EMBEDDING_MODEL.name);
  const directory = privateDirectory('models', 'recommendation-embeddings');
  const destination = join(directory, artifact.filename);
  const temporary = join(directory, randomUUID() + '.download');
  try {
    setInstallState({
      phase: 'embedding',
      message: 'Downloading the checksum-verified Nomic embedding model…',
      modelId: RECOMMENDATION_EMBEDDING_MODEL.id,
      downloadedBytes: 0,
      totalBytes: artifact.size
    });
    await downloadVerified(artifact.url, temporary, artifact.sha256, MAX_MODEL_BYTES,
      (downloadedBytes) => setInstallState({ downloadedBytes, totalBytes: artifact.size }));
    const descriptor = openSync(temporary, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0));
    try {
      const magic = Buffer.alloc(4);
      if (readSync(descriptor, magic, 0, 4, 0) !== 4 || magic.toString('ascii') !== 'GGUF') {
        throw new Error('The downloaded recommendation embedding model is not a valid GGUF file.');
      }
    } finally { closeSync(descriptor); }
    rmSync(destination + '.sha256', { force: true });
    rmSync(destination, { force: true });
    renameSync(temporary, destination);
    writeManagedModelSha256(destination, artifact.sha256);
    return destination;
  } finally {
    rmSync(temporary, { force: true });
  }
}

export function isLocalAiProductionPlatformSupported(targetPlatform: NodeJS.Platform = process.platform): boolean {
  return targetPlatform === 'linux';
}

export async function assertLocalAiSandboxAvailable(): Promise<void> {
  if (process.env.NODE_ENV === 'production') await verifyLocalAiLinuxSandbox();
}

export async function assertLocalAiRuntimeIntegrity(executable: string): Promise<void> {
  const settings = getLocalAiSettings();
  const approvedPath = runtimeFilePath(settings);
  if (!approvedPath || resolvePath(approvedPath) !== resolvePath(executable)) {
    throw new Error('The selected llama.cpp runtime is not the configured Maxer runtime.');
  }
  const actual = await hashLocalExecutable(executable);
  if (!settings.runtimeSha256 || actual !== settings.runtimeSha256.toLowerCase()) {
    throw new Error('The llama.cpp executable no longer matches its approved SHA-256.');
  }
}

export function isLocalAiReady(): boolean {
  if (process.env.NODE_ENV === 'production' &&
      (process.platform !== 'linux' || process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED === '1')) return false;
  const settings = getLocalAiSettings();
  const model = MODELS.find((item) => item.id === settings.modelId);
  return settings.enabled &&
    Boolean(modelFilePath(settings.modelId, settings.customModelPath)) &&
    (!model?.adapterFilename || Boolean(modelAdapterFilePath(settings.modelId))) &&
    Boolean(runtimeFilePath(settings)) &&
    /^[a-f0-9]{64}$/.test(settings.runtimeSha256) &&
    (!settings.customModelPath || /^[a-f0-9]{64}$/.test(settings.customModelSha256));
}

export function isLocalAiSetupPending(): boolean {
  return getLocalAiSettings().setupCompletedAt === null;
}

type LocalAiSettingsPatch = Partial<LocalAiSettings> & {
  providerApiKey?: string;
  clearProviderApiKey?: boolean;
};

export interface LocalAiProviderCredentials {
  apiKey: string;
  model: string;
  baseUrl: string;
  compatibleApi: boolean;
  label: string;
}

export function getLocalAiProviderCredentials(): LocalAiProviderCredentials {
  const row = ensureSettingsRow();
  const savedKey = decryptDatabaseSecret(row.provider_api_key);
  const baseUrl = row.provider_api_base_url?.trim() || 'https://api.openai.com/v1';
  const isOfficialOpenAiEndpoint = baseUrl === 'https://api.openai.com/v1';
  const environmentKey = isOfficialOpenAiEndpoint ? process.env.MAXER_OPENAI_API_KEY?.trim() || '' : '';
  const apiKey = savedKey || environmentKey;
  const model = row.provider_model?.trim() || (isOfficialOpenAiEndpoint ? process.env.MAXER_OPENAI_MODEL?.trim() : '') || '';
  return {
    apiKey,
    model,
    baseUrl,
    compatibleApi: Boolean(savedKey),
    label: savedKey || !isOfficialOpenAiEndpoint ? 'External API' : 'OpenAI'
  };
}

function validateExternalProviderBaseUrl(value: string): string {
  let url: URL;
  try { url = new URL(value); }
  catch { throw new Error('Enter a valid external API base URL.'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
      (url.port && url.port !== '443') || !url.hostname || url.hostname === 'localhost' ||
      url.hostname.endsWith('.local') || url.hostname.endsWith('.internal')) {
    throw new Error('External AI providers must use a public HTTPS endpoint on port 443 without embedded credentials, query parameters, or fragments.');
  }
  const normalizedPath = url.pathname.replace(/\/+$/, '');
  if (normalizedPath.split('/').some((part) => part === '.' || part === '..')) {
    throw new Error('The external API base URL contains an invalid path.');
  }
  return url.origin + normalizedPath;
}

async function saveSettings(patch: LocalAiSettingsPatch): Promise<LocalAiSettings> {
  const { providerApiKey, clearProviderApiKey, ...settingsPatch } = patch;
  const current = getLocalAiSettings();
  const next = { ...current, ...settingsPatch };
  let encryptedProviderApiKey: string | null | undefined;
  if (clearProviderApiKey) encryptedProviderApiKey = null;
  else if (providerApiKey !== undefined && providerApiKey.length) {
    const key = providerApiKey.trim();
    if (!key || key.length > 512 || /\s/.test(key)) throw new Error('The external AI API key must contain 1 to 512 non-whitespace characters.');
    encryptedProviderApiKey = encryptDatabaseSecret(key);
  }
  next.providerApiBaseUrl = validateExternalProviderBaseUrl(next.providerApiBaseUrl);
  if (next.providerModel && !/^[A-Za-z0-9._:/-]{1,120}$/.test(next.providerModel)) {
    throw new Error('The external AI model identifier contains unsupported characters.');
  }
  next.providerApiKeyConfigured = encryptedProviderApiKey === null ? false :
    encryptedProviderApiKey !== undefined ? true : current.providerApiKeyConfigured;
  if (!['local', 'openai'].includes(next.provider)) throw new Error('Choose a supported AI provider.');
  if (!MODELS.some((model) => model.id === next.modelId) && next.modelId !== 'custom') throw new Error('Choose a recommended model or a custom model.');
  if (next.modelId === 'custom') {
    if (!next.customModelPath.trim()) throw new Error('Enter the path to a local GGUF model file.');
    const file = resolvePath(next.customModelPath);
    let info;
    try { info = lstatSync(file); } catch { throw new Error('The custom model file could not be found.'); }
    if (!info.isFile() || info.isSymbolicLink() || !file.toLowerCase().endsWith('.gguf')) throw new Error('Custom models must be regular GGUF files, not symlinks or folders.');
    if (info.size < 1024 * 1024 || !Number.isSafeInteger(info.size)) throw new Error('The custom GGUF must be at least 1 MB and within supported filesystem size limits.');
    const approvedHash = next.customModelSha256.trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(approvedHash)) {
      throw new Error('Enter the GGUF SHA-256 checksum to explicitly approve this custom model.');
    }
    const approvalChanged = next.customModelPath !== current.customModelPath ||
      next.customModelSha256 !== current.customModelSha256 || next.modelId !== current.modelId;
    if (approvalChanged && await hashCustomModel(file) !== approvedHash) {
      throw new Error('The custom model SHA-256 does not match the GGUF file.');
    }
    next.customModelSha256 = approvedHash;
  } else {
    next.customModelPath = '';
    next.customModelName = '';
    next.customModelSha256 = '';
  }
  if (next.runtimePath.trim()) {
    const file = resolvePath(next.runtimePath);
    let info;
    try { info = lstatSync(file); } catch { throw new Error('The llama-server executable could not be found.'); }
    if (!info.isFile() || info.isSymbolicLink()) throw new Error('The runtime path must point to a regular executable file.');
    const approvalChanged = next.runtimePath !== current.runtimePath || next.runtimeSha256 !== current.runtimeSha256;
    if (isManagedRuntimePath(file)) {
      if (approvalChanged || !/^[a-f0-9]{64}$/.test(next.runtimeSha256)) {
        next.runtimeSha256 = await hashLocalExecutable(file);
      }
    } else {
      const approvedHash = next.runtimeSha256.trim().toLowerCase();
      if (!/^[a-f0-9]{64}$/.test(approvedHash)) {
        throw new Error('Enter the executable SHA-256 checksum to explicitly approve this custom runtime.');
      }
      if (approvalChanged && await hashLocalExecutable(file) !== approvedHash) {
        throw new Error('The custom runtime SHA-256 does not match the executable. Verify the download and approve its exact hash.');
      }
      next.runtimeSha256 = approvedHash;
    }
  } else {
    next.runtimeSha256 = '';
  }
  if (!['low-memory', 'balanced', 'full-power'].includes(next.performanceMode)) throw new Error('Choose a supported performance mode.');
  if (![2048, 4096, 8192, 16384, 32768].includes(next.contextTokens)) throw new Error('Choose a supported context length.');
  if (next.threads !== null && (!Number.isInteger(next.threads) || next.threads < 1 || next.threads > 64)) throw new Error('CPU threads must be between 1 and 64, or automatic.');
  if (!Number.isInteger(next.gpuLayers) || next.gpuLayers < -1 || next.gpuLayers > 999) throw new Error('GPU layers must be automatic or between 0 and 999.');
  if (!Number.isInteger(next.maxMemoryPercent) || next.maxMemoryPercent < 25 || next.maxMemoryPercent > 90) throw new Error('Memory usage must be between 25% and 90%.');
  if (!['quick', 'balanced', 'deep'].includes(next.reasoningEffort)) throw new Error('Choose a supported reasoning effort.');
  if (![1024, 2048, 4096, 8192, 12000].includes(next.maxOutputTokens)) throw new Error('Choose a supported maximum output length.');
  if (!Number.isFinite(next.temperature) || next.temperature < 0 || next.temperature > 1) throw new Error('Temperature must be between 0 and 1.');
  if (!Number.isFinite(next.topP) || next.topP < 0.1 || next.topP > 1) throw new Error('Top-p must be between 0.1 and 1.');
  if (!Number.isFinite(next.repeatPenalty) || next.repeatPenalty < 1 || next.repeatPenalty > 1.5) throw new Error('Repeat penalty must be between 1 and 1.5.');
  const accessFlags = [next.includeJobDescription, next.includeExperience, next.includeSkills, next.includeEducation, next.includeCertifications, next.includeProjects, next.includeVolunteerExperience, next.includeAwards, next.includeLanguages, next.allowResumeSummaryEditing, next.allowResumeExperienceEditing, next.allowResumeSkillsEditing, next.allowCoverLetterEditing, next.abliteratedSearchEnabled];
  if (accessFlags.some((value) => typeof value !== 'boolean')) throw new Error('AI data-access and model-search permissions must be enabled or disabled explicitly.');
  const endpoint = validateLocalSearchEndpoint(next.searchEndpoint);
  if (next.searchEnabled && !endpoint) throw new Error('Local search must use a loopback SearXNG URL such as http://127.0.0.1:8080.');
  if (!endpoint) next.searchEndpoint = 'http://127.0.0.1:8080';

  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE local_ai_settings SET provider = ?, provider_api_base_url = ?, provider_model = ?, provider_api_key = COALESCE(?, provider_api_key), enabled = ?, model_id = ?, custom_model_path = ?, custom_model_name = ?, custom_model_sha256 = ?, runtime_path = ?, runtime_sha256 = ?, performance_mode = ?, context_tokens = ?, threads = ?, gpu_layers = ?, max_memory_percent = ?, reasoning_effort = ?, max_output_tokens = ?, temperature = ?, top_p = ?, repeat_penalty = ?, include_job_description = ?, include_experience = ?, include_skills = ?, include_education = ?, include_certifications = ?, include_projects = ?, include_volunteer_experience = ?, include_awards = ?, include_languages = ?, allow_resume_summary_editing = ?, allow_resume_experience_editing = ?, allow_resume_skills_editing = ?, allow_cover_letter_editing = ?, abliterated_search_enabled = ?, search_enabled = ?, search_endpoint = ?, setup_completed_at = ?, updated_at = ? WHERE id = 1'
  ).run(next.provider, next.providerApiBaseUrl, next.providerModel || null, encryptedProviderApiKey ?? null, Number(next.enabled), next.modelId, next.customModelPath || null, next.customModelName.trim().slice(0, 80) || null,
    next.customModelSha256 || null, next.runtimePath || null, next.runtimeSha256 || null, next.performanceMode, next.contextTokens, next.threads, next.gpuLayers, next.maxMemoryPercent,
    next.reasoningEffort, next.maxOutputTokens, next.temperature, next.topP, next.repeatPenalty,
    Number(next.includeJobDescription), Number(next.includeExperience), Number(next.includeSkills), Number(next.includeEducation),
    Number(next.includeCertifications), Number(next.includeProjects), Number(next.includeVolunteerExperience), Number(next.includeAwards),
    Number(next.includeLanguages), Number(next.allowResumeSummaryEditing), Number(next.allowResumeExperienceEditing),
    Number(next.allowResumeSkillsEditing), Number(next.allowCoverLetterEditing), Number(next.abliteratedSearchEnabled), Number(next.searchEnabled), next.searchEndpoint, next.setupCompletedAt, timestamp);
   if (clearProviderApiKey) getDatabase().sqlite.prepare('UPDATE local_ai_settings SET provider_api_key = NULL WHERE id = 1').run();
  if (!next.enabled || next.provider !== 'local' || next.modelId !== current.modelId || next.customModelPath !== current.customModelPath ||
      next.runtimePath !== current.runtimePath || next.contextTokens !== current.contextTokens || next.performanceMode !== current.performanceMode ||
      next.threads !== current.threads || next.gpuLayers !== current.gpuLayers || next.maxMemoryPercent !== current.maxMemoryPercent) stopLocalAiServer();
  return getLocalAiSettings();
}

export async function updateLocalAiSettings(patch: LocalAiSettingsPatch): Promise<LocalAiSettings> {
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
  try { const searchUrl = new URL(url);
    if (searchUrl.username || searchUrl.password) throw new Error('The local search URL contains credentials.');
    const host = searchUrl.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    const loopback = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (!loopback || !['http:', 'https:'].includes(searchUrl.protocol)) {
      throw new Error('The search endpoint must use local loopback HTTP or HTTPS.');
    }
    response = await fetch(searchUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
      redirect: 'error'
    }); }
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
      content: (typeof item.content === 'string' ? item.content : '').replace(/\s+/g, ' ').trim().slice(0, 1200)
    }];
  });
}

export function localModelFitsHardware(model: LocalAiModel, hardware: LocalAiHardware): boolean {
  const requiredAvailable = model.estimatedRuntimeMemoryBytes * 1.15 + 512 * 1024 * 1024;
  return hardware.totalMemoryBytes >= model.minimumMemoryBytes &&
    hardware.availableMemoryBytes >= requiredAvailable &&
    hardware.cpuThreads >= (model.minimumCpuThreads ?? 2);
}

export function estimateLocalAiModelResources(sizeBytes: number, hardware: LocalAiHardware): Pick<
  LocalAiGgufFileOption,
  'estimatedRuntimeMemoryBytes' | 'minimumMemoryBytes' | 'requiredAvailableMemoryBytes' |
  'compatibility' | 'compatibilityReason' | 'gpuMemoryAvailableBytes'
> {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 1024 * 1024) {
    throw new Error('A valid GGUF file size is required to estimate model resources.');
  }
  // Conservative CPU/system-RAM estimate; actual use depends on architecture, context, and offload.
  const estimatedRuntimeMemoryBytes = Math.ceil(sizeBytes * 1.3) + GIB;
  const minimumMemoryBytes = Math.ceil(estimatedRuntimeMemoryBytes * 1.15 + GIB);
  const requiredAvailableMemoryBytes = Math.ceil(estimatedRuntimeMemoryBytes * 1.15 + 512 * 1024 * 1024);
  const gpuMemoryAvailableBytes = Math.max(0, ...hardware.gpu.map((device) =>
    device.memoryFreeBytes ?? device.memoryBytes ?? 0
  ));
  const cpuFits = hardware.cpuThreads >= 2;
  const totalMemoryFits = hardware.totalMemoryBytes >= minimumMemoryBytes;
  const availableMemoryFits = hardware.availableMemoryBytes >= requiredAvailableMemoryBytes;
  const compatibility = !cpuFits || !totalMemoryFits
    ? 'unlikely' as const
    : !availableMemoryFits
      ? 'memory-pressure' as const
      : 'likely' as const;
  const compatibilityReason = !cpuFits
    ? 'The computer reports fewer than two logical CPU threads.'
    : !totalMemoryFits
      ? 'Estimated minimum system RAM is ' + formatLocalAiBytesForMessage(minimumMemoryBytes) +
        ', above the detected ' + formatLocalAiBytesForMessage(hardware.totalMemoryBytes) + ' total.'
      : !availableMemoryFits
        ? 'Total RAM meets the estimate, but current free RAM is below the recommended ' +
          formatLocalAiBytesForMessage(requiredAvailableMemoryBytes) + '. Close other applications and reassess.'
        : 'Detected CPU threads, total RAM, and currently available RAM meet the conservative estimate.';
  return {
    estimatedRuntimeMemoryBytes,
    minimumMemoryBytes,
    requiredAvailableMemoryBytes,
    compatibility,
    compatibilityReason,
    gpuMemoryAvailableBytes
  };
}

function formatLocalAiBytesForMessage(bytes: number): string {
  const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return value.toFixed(unit === 0 ? 0 : 1) + ' ' + units[unit];
}

function hardwareFingerprint(hardware: LocalAiHardware): string {
  return createHash('sha256').update([
    hardware.platform,hardware.architecture,hardware.cpuModel,hardware.cpuThreads,String(hardware.totalMemoryBytes),
    ...hardware.gpu.map((gpu)=>[gpu.name,gpu.vendor,gpu.memoryBytes ?? 0,gpu.backend].join(':'))
  ].join('|')).digest('hex');
}

export async function getLocalAiOverview() {
  const settings = getLocalAiSettings();
  const hardware = await detectLocalAiHardware();
  const recommendation = recommendLocalAiModel(hardware);
  const selectedModel = MODELS.find((item) => item.id === settings.modelId);
  const selectedModelPath = modelFilePath(settings.modelId,settings.customModelPath);
  const awaitingRecommendedSetup = settings.setupCompletedAt === null && !selectedModelPath && settings.modelId !== 'custom';
  const generationModel = awaitingRecommendedSetup ? recommendation : selectedModel ?? recommendation;
  const generativeModelFits = localModelFitsHardware(generationModel,hardware);
  const embeddingModelFits = localModelFitsHardware(RECOMMENDATION_EMBEDDING_MODEL,hardware);
  const executionMode = generativeModelFits ? 'generation-and-embeddings' as const : embeddingModelFits ? 'embeddings-only' as const : 'deterministic-only' as const;
  const executionModel = generativeModelFits ? generationModel : embeddingModelFits ? RECOMMENDATION_EMBEDDING_MODEL : null;
  const executionRecommendation = {
    mode: executionMode,
    reason: generativeModelFits
      ? 'The selected local model fits the detected RAM and CPU constraints.'
      : embeddingModelFits
        ? 'A local language model exceeds this device’s memory or CPU budget. Maxer will use local embeddings and deterministic document tools only.'
        : 'Neither the local language model nor the embedding model fits the detected memory and CPU budget. Maxer will use deterministic document tools only.',
    modelName: executionModel?.name ?? 'No local model fits this device',
    quantization: executionModel?.quantization ?? 'not applicable',
    requiredMemoryBytes: executionModel?.estimatedRuntimeMemoryBytes ?? 0,
    minimumSystemMemoryBytes: executionModel?.minimumMemoryBytes ?? 0
  };
  const recommendedModelInstalled = Boolean(modelFilePath(recommendation.id)) &&
    (!recommendation.adapterFilename || Boolean(modelAdapterFilePath(recommendation.id)));
  const recommendationDownloadStatus = getLocalAiModelDownloadStatus(
    getLocalAiModelDownloadBytes(recommendation),
    hardware.storage.availableBytes,
    recommendedModelInstalled
  );
  const recommendedSetupDiskRequiredBytes = recommendationDownloadStatus.diskRequirementBytes;
  const recommendedSetupDiskEnough = recommendationDownloadStatus.diskEnough;
  const runtime = runtimeFilePath(settings);
  const runtimeManaged = Boolean(runtime && isManagedRuntimePath(runtime));
  let runtimeVerified = false;
  if (runtime && /^[a-f0-9]{64}$/.test(settings.runtimeSha256)) {
    try { runtimeVerified = await hashLocalExecutable(runtime) === settings.runtimeSha256.toLowerCase(); }
    catch { runtimeVerified = false; }
  }
  const runtimeRepairable = !runtime || runtimeManaged;
  const retrievalPreferences = getDatabase().sqlite.prepare('SELECT recommendation_embedding_dimensions AS embeddingDimensions,recommendation_reranker_enabled AS rerankerEnabled FROM preferences WHERE id=1').get() as { embeddingDimensions: number; rerankerEnabled: number } | undefined;
  const selectedModelAdapterPath = modelAdapterFilePath(settings.modelId);
  const selectedModelDownloadBytes = selectedModel ? getLocalAiModelDownloadBytes(selectedModel) : null;
  const selectedModelDiskRequiredBytes = selectedModelDownloadBytes === null ? null : getModelDiskRequirement(selectedModelDownloadBytes);
  const jobMatchingModelPath = getRecommendationEmbeddingModelPath();
  const jobMatchingModelInstalled = Boolean(jobMatchingModelPath);
  const jobMatchingModelCompatible = localModelFitsHardware(RECOMMENDATION_EMBEDDING_MODEL, hardware);
  const jobMatchingModelDownloadStatus = getLocalAiModelDownloadStatus(
    RECOMMENDATION_EMBEDDING_MODEL.sizeBytes,
    hardware.storage.availableBytes,
    jobMatchingModelInstalled
  );
  const jobMatchingModelDiskRequirementBytes = jobMatchingModelDownloadStatus.diskRequirementBytes;
  const jobMatchingModelDiskEnough = jobMatchingModelDownloadStatus.diskEnough;
  const jobMatchingModelInstallabilityReason = jobMatchingModelDownloadStatus.installabilityReason;
  return {
    settings,
    hardware,
    models: getLocalAiModels().map((model) => {
      const installed = Boolean(modelFilePath(model.id)) && (!model.adapterFilename || Boolean(modelAdapterFilePath(model.id)));
      const downloadSizeBytes = getLocalAiModelDownloadBytes(model);
      const downloadStatus = getLocalAiModelDownloadStatus(downloadSizeBytes, hardware.storage.availableBytes, installed);
      const compatible = localModelFitsHardware(model, hardware);
      return {
        ...model,
        installed,
        compatible,
        installable: downloadStatus.installable,
        installabilityReason: downloadStatus.installabilityReason,
        downloadSizeBytes,
        diskRequirementBytes: downloadStatus.diskRequirementBytes,
        diskEnough: downloadStatus.diskEnough,
        qualityTier: model.id === 'apex-resume-qwen25-3b' ? 'Experimental specialist' :
          model.id === 'qwen35-general-0.8b' ? 'Basic' :
            model.id === 'qwen35-general-2b' ? 'Entry-level' :
              model.id === 'qwen35-general-4b' || model.id === 'qwen35-writing-4b' ? 'Balanced' :
                model.id === 'qwen35-general-9b' ? 'High capability' : 'Workstation class',
        qualityNote: model.id === 'apex-resume-qwen25-3b'
          ? 'Resume-focused community fine-tune; experimental and not independently benchmarked by Maxer.'
          : 'Qualitative model-size/task estimate, not a comparative Maxer benchmark.'
      };
    }),
    recommendation: {
      ...recommendation,
      compatible: localModelFitsHardware(recommendation, hardware),
      installabilityReason: recommendationDownloadStatus.installabilityReason,
      installable: recommendationDownloadStatus.installable,
      diskRequirementBytes: recommendationDownloadStatus.diskRequirementBytes,
      diskEnough: recommendationDownloadStatus.diskEnough
    },
    jobMatchingModel: {
      ...RECOMMENDATION_EMBEDDING_MODEL,
      installed: jobMatchingModelInstalled,
      compatible: jobMatchingModelCompatible,
      installable: jobMatchingModelDownloadStatus.installable,
      installabilityReason: jobMatchingModelInstallabilityReason,
      diskEnough: jobMatchingModelDiskEnough,
      diskRequirementBytes: jobMatchingModelDiskRequirementBytes,
      qualityTier: 'Embedding specialist',
      qualityNote: 'Produces semantic vectors for job and career matching; it does not write resumes or cover letters.'
    },
    inferencePlatform: {
      supported: process.platform === 'linux',
      platform: process.platform,
      reason: process.platform === 'linux'
        ? 'Production local inference requires a working systemd user session with network and filesystem isolation.'
        : 'Production local inference is currently disabled on this operating system until an equivalent OS-level sandbox is available.'
    },
    retrievalPreferences: { embeddingDimensions: (retrievalPreferences?.embeddingDimensions === 256 ? 256 : 768) as 256 | 768, rerankerEnabled: Boolean(retrievalPreferences?.rerankerEnabled) },
    executionRecommendation,
    runtimeBenchmark: (getDatabase().sqlite.prepare('SELECT model_id AS modelId,hardware_fingerprint AS hardwareFingerprint,elapsed_ms AS elapsedMs,response_chars AS responseChars,benchmarked_at AS benchmarkedAt FROM local_ai_runtime_benchmarks WHERE model_id=? AND hardware_fingerprint=?').get(settings.modelId,hardwareFingerprint(hardware)) as { modelId: string; hardwareFingerprint: string; elapsedMs: number; responseChars: number; benchmarkedAt: string } | undefined) ?? null,
    recommendedSettings: recommendLocalAiSettings(hardware),
    recommendationDiskRequiredBytes: recommendedSetupDiskRequiredBytes,
    selectedModelDownloadBytes,
    selectedModelDiskRequiredBytes,
    selectedModelDiskEnough: selectedModelDiskRequiredBytes === null ? null : hasSufficientDiskSpace(hardware.storage.availableBytes, selectedModelDiskRequiredBytes),
    recommendationDiskEnough: recommendedSetupDiskEnough,
    storage: hardware.storage,
    runtimeInstalled: Boolean(runtime),
    runtimeVerified,
    runtimeRepairable,
    runtimePath: runtime,
    modelInstalled: Boolean(selectedModelPath) && (!selectedModel?.adapterFilename || Boolean(selectedModelAdapterPath)),
    modelPath: selectedModelPath,
    adapterInstalled: !selectedModel?.adapterFilename || Boolean(selectedModelAdapterPath),
    ready: isLocalAiReady(),
    providerInfo: { ...localAiProviderInfo(), available: localAiProviderInfo().available && (settings.provider !== 'local' || generativeModelFits) },
    running: Boolean(localChild && localChild.exitCode === null),
    discoveredFiles: discoverLocalAiFiles(),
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
    const current = stack.pop();
    if (!current) break;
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

export function getLocalAiRuntimeAssetPattern(hardware: LocalAiHardware): RegExp {
  if (hardware.architecture !== 'arm64' && hardware.architecture !== 'x64') throw new Error('Local AI requires a supported 64-bit CPU architecture.');
  const suffix = hardware.architecture === 'arm64' ? 'arm64' : 'x64';
  if (hardware.platform === 'darwin') return new RegExp('^llama-.*-bin-macos-' + suffix + '\\.tar\\.gz$');
  if (hardware.platform === 'win32') {
    const vendor = hardware.gpu.find((device) => device.vendor === 'nvidia')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'amd' && device.backend === 'rocm')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'intel' && device.backend === 'vulkan')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'amd')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'intel')?.vendor;
    if (vendor === 'nvidia') return new RegExp('^llama-.*-bin-win-cuda-(?:13\\.5|12\\.4)-' + suffix + '\\.zip$');
    if (vendor === 'amd') return new RegExp('^llama-.*-bin-win-rocm-10\\.0-' + suffix + '\\.zip$');
    if (vendor === 'intel' && hardware.gpu.some((device) => device.backend === 'vulkan')) return new RegExp('^llama-.*-bin-win-vulkan-' + suffix + '\\.zip$');
    return new RegExp('^llama-.*-bin-win-cpu-' + suffix + '\\.zip$');
  }
  if (hardware.platform === 'linux') {
    const vendor = hardware.gpu.find((device) => device.vendor === 'nvidia')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'amd' && device.backend === 'rocm')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'intel' && device.backend === 'vulkan')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'amd')?.vendor ??
      hardware.gpu.find((device) => device.vendor === 'intel')?.vendor;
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
  const { response } = await fetchPinnedPublicWithRedirects(
    url,
    { headers: { 'user-agent': 'Maxer-local-ai-installer' }, signal: AbortSignal.timeout(30 * 60 * 1000) },
    5,
    (redirectDestination) => redirectDestination.protocol === 'https:' && !redirectDestination.username && !redirectDestination.password &&
      (!redirectDestination.port || redirectDestination.port === '443') &&
      TRUSTED_MODEL_DOWNLOAD_HOSTS.some((host) => redirectDestination.hostname === host || redirectDestination.hostname.endsWith('.' + host))
  );
  if (!response.ok || !response.body) throw new Error('The download server returned HTTP ' + response.status + '.');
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
  const releaseResponse = await fetchPinnedPublic('https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=8', {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'Maxer-local-ai-installer' },
    signal: AbortSignal.timeout(15_000)
  });
  if (!releaseResponse.ok) throw new Error('The official llama.cpp release list could not be reached.');
  const releases = await releaseResponse.json() as Array<{ tag_name: string; draft: boolean; assets: Array<{ name: string; browser_download_url: string; size: number; digest?: string | null }> }>;
  const pattern = getLocalAiRuntimeAssetPattern(hardware);
  const compatibleRelease = releases
    .filter((item) => !item.draft && item.assets?.length)
    .map((item) => ({
      release: item,
      asset: item.assets.find((candidate) => pattern.test(candidate.name) && candidate.digest?.startsWith('sha256:'))
    }))
    .find((item) => Boolean(item.asset));
  const release = compatibleRelease?.release;
  const asset = compatibleRelease?.asset;
  if (!release || !asset) throw new Error('A checksum-verifiable official llama.cpp runtime is not published for this OS, CPU architecture, and detected GPU backend. Choose a compatible runtime in Settings or use an external AI provider.');
  const assetDigest = asset.digest;
  if (!assetDigest?.startsWith('sha256:')) throw new Error('The selected runtime archive does not have a verified SHA-256 digest.');
  if (asset.size > MAX_RUNTIME_BYTES) throw new Error('The selected runtime archive is larger than Maxer allows.');
  assertDiskSpace(asset.size * 2 + 256 * 1024 * 1024, 'the llama.cpp runtime');
  const tempRoot = privateDirectory('tmp');
  const archive = join(tempRoot, randomUUID() + (asset.name.endsWith('.zip') ? '.zip' : '.tar.gz'));
  const extraction = join(tempRoot, randomUUID());
  mkdirSync(extraction, { recursive: true, mode: 0o700 });
  try {
    setInstallState({ message: 'Downloading the official runtime (' + release.tag_name + ')…', totalBytes: asset.size });
    await downloadVerified(asset.browser_download_url, archive, assetDigest.slice('sha256:'.length), MAX_RUNTIME_BYTES,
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
    await saveSettings({ runtimePath: installedExecutable, runtimeSha256: '' });
    setInstallState({ message: 'Runtime installed and verified (' + release.tag_name + ').' });
  } finally {
    rmSync(archive, { force: true });
    rmSync(extraction, { recursive: true, force: true });
  }
}

function parseHubSha256(value: string | null | undefined): string | null {
  const normalized = value?.trim().replace(/^W\//i, '').replace(/^"|"$/g, '').replace(/^sha256:/i, '');
  return normalized && /^[a-f0-9]{64}$/i.test(normalized) ? normalized.toLowerCase() : null;
}

async function resolveModelFile(model: LocalAiModel, requestedFilename = model.filename): Promise<{ revision: string; filename: string; url: string; sha256: string; size: number }> {
  const metadataResponse = await fetchPinnedPublic('https://huggingface.co/api/models/' + model.repository, {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!metadataResponse.ok) throw new Error('The model repository could not be verified on Hugging Face.');
  const metadata = await metadataResponse.json() as {
    sha?: string;
    cardData?: { license?: string };
    tags?: string[];
    gated?: boolean;
    siblings?: Array<{ rfilename?: string }>;
  };
  if (!metadata.sha || metadata.gated) throw new Error('The selected model is gated or has no immutable revision.');
  const declaredLicense = (metadata.cardData?.license ?? metadata.tags?.find((tag) => tag.startsWith('license:'))?.slice(8) ?? '').toLowerCase();
  if (declaredLicense !== 'apache-2.0' || model.license.toLowerCase() !== 'apache-2.0') throw new Error('The model license could not be verified as Apache 2.0.');
  const treeResponse = await fetchPinnedPublic('https://huggingface.co/api/models/' + model.repository + '/tree/' + metadata.sha + '?recursive=false&expand=true', {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(20_000)
  });
  if (!treeResponse.ok) throw new Error('The model file metadata could not be verified.');
  const files = await treeResponse.json() as Array<{ type?: string; path?: string; size?: number; lfs?: { oid?: string; size?: number } }>;
  const matchesRequestedFile = (path: string) => path === requestedFilename ||
    (requestedFilename === model.filename && Boolean(model.filePattern && new RegExp(model.filePattern).test(path)));
  const file = files.find((item) => item.type === 'file' && item.path && matchesRequestedFile(item.path));
  const siblingPath = metadata.siblings?.find((item) => typeof item.rfilename === 'string' && matchesRequestedFile(item.rfilename))?.rfilename;
  const filePath = file?.path ?? siblingPath ?? requestedFilename;
  const url = 'https://huggingface.co/' + model.repository + '/resolve/' + metadata.sha + '/' +
    filePath.split('/').map((part) => encodeURIComponent(part)).join('/');
  let sha256 = parseHubSha256(file?.lfs?.oid);
  let size = file?.lfs?.size ?? file?.size ?? null;

  if (!sha256 || !Number.isSafeInteger(size) || !size) {
    const headResponse = await fetchPinnedPublic(url, {
      method: 'HEAD',
      headers: { accept: 'application/octet-stream' },
      signal: AbortSignal.timeout(20_000),
      redirect: 'manual'
    });
    if (!headResponse.ok && ![301, 302, 303, 307, 308].includes(headResponse.status)) {
      throw new Error('The selected GGUF file metadata could not be verified on Hugging Face.');
    }
    sha256 ??= parseHubSha256(headResponse.headers.get('x-linked-etag'));
    const linkedSize = Number(headResponse.headers.get('x-linked-size'));
    if (Number.isSafeInteger(linkedSize) && linkedSize > 0) size = linkedSize;
  }

  if (!sha256) throw new Error('The selected GGUF file has no verifiable SHA-256 metadata.');
  const verifiedSize = size;
  if (typeof verifiedSize !== 'number' || !Number.isSafeInteger(verifiedSize) ||
      verifiedSize < 1024 * 1024 || verifiedSize > MAX_MODEL_BYTES) {
    throw new Error('The selected GGUF file is outside Maxer’s size limits.');
  }
  return {
    revision: metadata.sha,
    filename: basename(filePath),
    url,
    sha256,
    size: verifiedSize
  };
}

async function resolveModelArtifacts(model: LocalAiModel): Promise<Array<{ revision: string; filename: string; url: string; sha256: string; size: number }>> {
  const artifacts = [
    { filename: model.filename },
    ...(model.adapterFilename ? [{ filename: model.adapterFilename }] : [])
  ];
  return Promise.all(artifacts.map((artifact) => resolveModelFile(model, artifact.filename)));
}

async function installModel(modelId: string, preResolved?: Array<{ revision: string; filename: string; url: string; sha256: string; size: number }>): Promise<void> {
  const model = MODELS.find((item) => item.id === modelId);
  if (!model) throw new Error('Choose one of Maxer’s recommended models.');
  const artifacts = [
    { filename: model.filename, label: 'model' },
    ...(model.adapterFilename ? [{ filename: model.adapterFilename, label: 'writing adapter' }] : [])
  ];
  const resolvedFiles = preResolved ?? await resolveModelArtifacts(model);
  const directory = privateDirectory('models', model.id);
  const totalBytes = resolvedFiles.reduce((total, item) => total + item.size, 0);
  assertDiskSpace(getModelDiskRequirement(totalBytes), model.name);
  let completedBytes = 0;

  if (resolvedFiles.length !== artifacts.length) throw new Error('The resolved model artifacts do not match the selected model files.');
  for (let index = 0; index < resolvedFiles.length; index += 1) {
    const resolved = resolvedFiles[index];
    const artifact = artifacts[index];
    if (!resolved || !artifact) throw new Error('A resolved model artifact was missing before download.');
    const destination = join(directory, resolved.filename);
    const temporary = join(directory, randomUUID() + '.download');
    setInstallState({
      phase: 'model',
      message: 'Downloading ' + model.name + ' ' + artifact.label + ' (' + (resolved.size / GIB).toFixed(2) + ' GiB)…',
      modelId,
      downloadedBytes: completedBytes,
      totalBytes
    });
    try {
      await downloadVerified(resolved.url, temporary, resolved.sha256, MAX_MODEL_BYTES,
        (downloadedBytes, total) => setInstallState({ downloadedBytes: completedBytes + downloadedBytes, totalBytes }));
      const header = await openFile(temporary, 'r');
      try {
        const magic = Buffer.alloc(4);
        await header.read(magic, 0, 4, 0);
        if (magic.toString('ascii') !== 'GGUF') throw new Error('The downloaded ' + artifact.label + ' is not a valid GGUF file.');
      } finally { await header.close(); }
      rmSync(destination + '.sha256', { force: true });
      if (existsSync(destination)) rmSync(destination, { force: true });
      renameSync(temporary, destination);
      writeManagedModelSha256(destination, resolved.sha256);
      completedBytes += resolved.size;
    } finally { rmSync(temporary, { force: true }); }
  }
  setInstallState({ downloadedBytes: totalBytes, totalBytes, message: model.name + ' and its writing adapter were checksum-verified.' });
}

async function ensureLocalAiRuntimeInstalled(): Promise<void> {
  const existing = getLocalAiRuntimePath();
  if (!existing) {
    await installRuntime();
    return;
  }
  try {
    await assertLocalAiRuntimeIntegrity(existing);
  } catch (error) {
    if (!isManagedRuntimePath(existing)) throw error;
    setInstallState({ phase: 'runtime', message: 'The managed llama.cpp runtime failed its integrity check. Reinstalling the official verified runtime…' });
    await installRuntime();
  }
}

async function hasVerifiedManagedModel(model: LocalAiModel): Promise<boolean> {
  const basePath = modelFilePath(model.id);
  if (!basePath) return false;
  try {
    await assertManagedModelIntegrity(basePath);
    if (model.adapterFilename) {
      const adapterPath = modelAdapterFilePath(model.id);
      if (!adapterPath) return false;
      await assertManagedModelIntegrity(adapterPath);
    }
    return true;
  } catch {
    return false;
  }
}

export async function startLocalAiInstall(
  kind: 'recommended' | 'runtime' | 'model' | 'embedding' | 'embedding-model',
  modelId?: string,
  options: { enableJobMatching?: boolean } = {}
): Promise<InstallState> {
  if (installState?.status === 'running') throw new Error('A local AI installation is already running.');
  const operationId = randomUUID();
  installState = {
    id: operationId,
    kind,
    status: 'running',
    phase: 'assessment',
    message: kind === 'model' || kind === 'embedding-model'
      ? 'Checking model metadata and available storage…'
      : 'Checking hardware, storage, and runtime requirements…',
    modelId: kind === 'embedding' || kind === 'embedding-model' ? RECOMMENDATION_EMBEDDING_MODEL.id : modelId ?? null,
    downloadedBytes: 0,
    totalBytes: null,
    error: null,
    startedAt: new Date().toISOString(),
    completedAt: null
  };

  let recommendedHardware: LocalAiHardware | null = null;
  let chosen = modelId ?? '';
  let generationModelFits = false;
  let embeddingModelFits = false;
  let embeddingsOnly = false;
  let deterministicOnly = false;
  try {
    if (kind === 'recommended' && process.env.NODE_ENV === 'production') await verifyLocalAiLinuxSandbox();
    if (kind === 'recommended' || kind === 'embedding') {
      recommendedHardware = await detectLocalAiHardware(true);
    }
    if (kind === 'recommended' || kind === 'model') {
      if (kind === 'recommended') {
        const hardware = recommendedHardware;
        if (!hardware) throw new Error('Hardware detection did not return a usable recommendation profile.');
        chosen = chosen || recommendLocalAiModel(hardware).id;
      }
      const selected = MODELS.find((item) => item.id === chosen);
      if (!selected) throw new Error('Choose a supported model from Maxer’s verified model catalogue.');
      if (kind === 'recommended' && recommendedHardware) {
        generationModelFits = localModelFitsHardware(selected, recommendedHardware);
      }
    }
    if (recommendedHardware) embeddingModelFits = localModelFitsHardware(RECOMMENDATION_EMBEDDING_MODEL, recommendedHardware);
    if (kind === 'embedding' && !embeddingModelFits) {
      throw new Error('The Nomic job-matching model exceeds this device’s current RAM or CPU budget.');
    }
    embeddingsOnly = kind === 'recommended' && !generationModelFits && embeddingModelFits;
    deterministicOnly = kind === 'recommended' && !generationModelFits && !embeddingModelFits;
    if (kind === 'recommended' && options.enableJobMatching && !embeddingModelFits) {
      throw new Error('The Nomic job-matching model does not fit the available RAM and CPU budget on this device.');
    }
    installState = {
      ...installState,
      modelId: kind === 'runtime' ? null : kind === 'embedding' || kind === 'embedding-model' ? RECOMMENDATION_EMBEDDING_MODEL.id : chosen || null,
      phase: 'starting',
      message: 'Preparing the verified local AI installation…'
    };
  } catch (error) {
    installState = {
      ...installState,
      status: 'failed',
      phase: 'failed',
      message: error instanceof Error ? error.message : 'Local AI installation could not start.',
      error: error instanceof Error ? error.message : 'Local AI installation could not start.',
      completedAt: new Date().toISOString()
    };
    return installState;
  }

  void (async () => {
    try {
      if (kind === 'embedding-model') {
        await installRecommendationEmbeddingModel();
        const timestamp = new Date().toISOString();
        await saveSettings({
          setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? timestamp
        });
        setInstallState({
          status: 'completed',
          phase: 'complete',
          message: 'The Nomic job-matching GGUF was downloaded and checksum-verified. It remains inactive until a compatible, approved runtime is configured and an embedding test succeeds.',
          downloadedBytes: RECOMMENDATION_EMBEDDING_MODEL.sizeBytes,
          totalBytes: RECOMMENDATION_EMBEDDING_MODEL.sizeBytes,
          completedAt: timestamp
        });
        return;
      }

      if (kind === 'embedding') {
        await ensureLocalAiRuntimeInstalled();
        await installRecommendationEmbeddingModel();
        const timestamp = new Date().toISOString();
        await saveSettings({
          setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? timestamp
        });
        setInstallState({
          status: 'completed',
          phase: 'complete',
          message: 'The Nomic job-matching model and llama.cpp runtime are installed and checksum-verified. Local generation remains unchanged.',
          completedAt: timestamp
        });
        return;
      }

      if (kind === 'runtime') {
        await installRuntime();
        setInstallState({
          status: 'completed',
          phase: 'complete',
          message: 'The official llama.cpp runtime was installed and checksum-verified.',
          completedAt: new Date().toISOString()
        });
        return;
      }

      const model = MODELS.find((item) => item.id === chosen);
      const shouldInstallGenerationModel = kind === 'model' || (kind === 'recommended' && !embeddingsOnly && !deterministicOnly);
      let resolvedModelFiles: Awaited<ReturnType<typeof resolveModelArtifacts>> | undefined;
      const modelAlreadyVerified = shouldInstallGenerationModel && model
        ? await hasVerifiedManagedModel(model)
        : false;
      if (shouldInstallGenerationModel && !modelAlreadyVerified) {
        if (!model) throw new Error('The selected model is not in Maxer’s verified catalogue.');
        setInstallState({ phase: 'metadata', message: 'Verifying the model repository, Apache-2.0 license, revision, file size, and SHA-256…' });
        resolvedModelFiles = await resolveModelArtifacts(model);
        const totalBytes = resolvedModelFiles.reduce((total, item) => total + item.size, 0);
        assertDiskSpace(getModelDiskRequirement(totalBytes) + (kind === 'recommended' ? 1024 * 1024 * 1024 : 0), model.name);
      } else if (modelAlreadyVerified) {
        setInstallState({ phase: 'model', message: model?.name + ' is already installed. Rechecking its saved SHA-256 before reuse…' });
      }

      if (kind === 'recommended' && !deterministicOnly) await ensureLocalAiRuntimeInstalled();

      if (deterministicOnly) {
        const hardware = recommendedHardware;
        if (!hardware) throw new Error('Hardware detection did not return a usable recommendation profile.');
        const timestamp = new Date().toISOString();
        await saveSettings({
          ...recommendLocalAiSettings(hardware),
          provider: 'local',
          enabled: false,
          modelId: chosen,
          setupCompletedAt: timestamp
        });
        getDatabase().sqlite.prepare('UPDATE preferences SET recommendation_semantic_enabled=0,recommendation_reranker_enabled=0 WHERE id=1').run();
        setInstallState({
          status: 'completed',
          phase: 'complete',
          message: 'No language or embedding model fits this device’s resource budget. Maxer left local generation disabled and retained its deterministic resume tools.',
          completedAt: timestamp
        });
        return;
      }

      if (embeddingsOnly) {
        const hardware = recommendedHardware;
        if (!hardware) throw new Error('Hardware detection did not return a usable recommendation profile.');
        setInstallState({ phase: 'embedding', message: 'Installing the compatible Nomic embedding model for semantic job matching…' });
        await installRecommendationEmbeddingModel();
        const timestamp = new Date().toISOString();
        await saveSettings({
          ...recommendLocalAiSettings(hardware),
          provider: 'local',
          enabled: false,
          modelId: chosen,
          setupCompletedAt: timestamp
        });
        getDatabase().sqlite.prepare('UPDATE preferences SET recommendation_reranker_enabled=0 WHERE id=1').run();
        setInstallState({
          status: 'completed',
          phase: 'complete',
          message: 'The Nomic job-matching model and llama.cpp runtime are installed. Resume and cover-letter generation remains disabled because no generation model fits this device.',
          completedAt: timestamp
        });
        return;
      }

      if (!model) throw new Error('The selected generation model could not be resolved.');
      if (!modelAlreadyVerified) {
        if (!resolvedModelFiles) throw new Error('The selected generation model metadata could not be verified.');
        await installModel(chosen, resolvedModelFiles);
      }
      if (kind === 'model') {
        await saveSettings({
          provider: 'local',
          enabled: false,
          modelId: chosen,
          setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? new Date().toISOString()
        });
        setInstallState({
          status: 'completed',
          phase: 'complete',
          message: modelAlreadyVerified
            ? 'The selected model and any writing adapter were reverified against their saved SHA-256 checksums.'
            : 'The selected model was downloaded and SHA-256 verified. Install or select a compatible runtime, then run the local model test before enabling generation.',
          completedAt: new Date().toISOString()
        });
        return;
      }
      if (options.enableJobMatching) {
        await ensureLocalAiRuntimeInstalled();
        setInstallState({ phase: 'embedding', message: 'Installing the optional Nomic job-matching model…' });
        await installRecommendationEmbeddingModel();
      }

      const hardware = recommendedHardware ?? await detectLocalAiHardware(true);
      await saveSettings({
        ...recommendLocalAiSettings(hardware),
        provider: 'local',
        enabled: true,
        modelId: chosen,
        setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? new Date().toISOString()
      });
      setInstallState({ phase: 'test', message: 'Running a real local inference test with the selected model…' });
      try {
        await testLocalAi();
      } catch (error) {
        await saveSettings({ enabled: false });
        throw new Error('The model and runtime were installed, but the inference test failed. Maxer disabled local generation until the model is repaired or replaced. ' +
          (error instanceof Error ? error.message : 'Unknown inference error.'), { cause: error });
      }
      setInstallState({
        status: 'completed',
        phase: 'complete',
        message: 'Local AI passed its inference test and Maxer has saved the recommended settings.',
        completedAt: new Date().toISOString()
      });
    } catch (error) {
      setInstallState({
        status: 'failed',
        phase: 'failed',
        message: error instanceof Error ? error.message : 'Local AI installation failed.',
        error: error instanceof Error ? error.message : 'Local AI installation failed.',
        completedAt: new Date().toISOString()
      });
    }
  })();
  return installState;
}

export interface LocalAiCommunityModelSelection {
  repository: string;
  revision: string;
  filename: string;
  sizeBytes: number;
  sha256: string;
  license: string;
  licenseAccepted: boolean;
}

export async function startCommunityModelInstall(selection: LocalAiCommunityModelSelection): Promise<InstallState> {
  if (installState?.status === 'running') throw new Error('A local AI installation is already running.');
  if (!selection.licenseAccepted) throw new Error('Review and accept the repository’s declared model license before installing.');
  if (!/^[A-Za-z0-9._-]{1,96}\/[A-Za-z0-9._-]{1,96}$/.test(selection.repository) ||
      !/^[a-f0-9]{7,64}$/i.test(selection.revision) ||
      !/^[a-f0-9]{64}$/i.test(selection.sha256) ||
      !Number.isSafeInteger(selection.sizeBytes) || selection.sizeBytes < 1024 * 1024 ||
      selection.sizeBytes > MAX_MODEL_BYTES ||
      typeof selection.filename !== 'string' || selection.filename.length > 240 ||
      selection.filename.startsWith('/') || selection.filename.includes('\\') ||
      selection.filename.includes('\0') ||
      selection.filename.split('/').some((part) => !part || part === '.' || part === '..') ||
      !selection.filename.toLowerCase().endsWith('.gguf') ||
      typeof selection.license !== 'string' || !selection.license.trim() || selection.license.length > 80) {
    throw new Error('The selected GGUF file metadata is invalid. Search the repository again and select a verified file.');
  }

  const operationId = randomUUID();
  installState = {
    id: operationId,
    kind: 'community-model',
    status: 'running',
    phase: 'assessment',
    message: 'Rechecking model repository, license, checksum, and storage requirements…',
    modelId: selection.repository + '/' + selection.filename,
    downloadedBytes: 0,
    totalBytes: selection.sizeBytes,
    error: null,
    startedAt: new Date().toISOString(),
    completedAt: null
  };

  void (async () => {
    try {
      setInstallState({ phase: 'metadata', message: 'Revalidating the immutable Hugging Face revision, license, file size, and SHA-256…' });
      const repositoryFiles = await listHuggingFaceGgufFiles(selection.repository);
      const verifiedFile = repositoryFiles.files.find((file) => file.filename === selection.filename);
      if (repositoryFiles.revision !== selection.revision ||
          repositoryFiles.license !== selection.license ||
          !verifiedFile ||
          verifiedFile.sizeBytes !== selection.sizeBytes ||
          verifiedFile.sha256 !== selection.sha256.toLowerCase()) {
        throw new Error('The selected repository file changed after discovery. Search again and review the updated model details.');
      }

      assertDiskSpace(getModelDiskRequirement(selection.sizeBytes), selection.repository + '/' + selection.filename);
      setInstallState({ phase: 'model', message: 'Downloading the selected GGUF file from its pinned repository revision…' });
      const repositorySlug = selection.repository.toLowerCase().replace(/[^a-z0-9._-]+/g, '-');
      const directory = privateDirectory('models', 'community', repositorySlug);
      const destination = join(directory, selection.sha256.toLowerCase() + '.gguf');
      const temporary = join(directory, randomUUID() + '.download');
      try {
        if (existsSync(destination)) {
          if (await hashCustomModel(destination) !== selection.sha256.toLowerCase()) {
            throw new Error('A file already exists at the selected model path but does not match its SHA-256. It was left untouched.');
          }
        } else {
          const url = 'https://huggingface.co/' + selection.repository + '/resolve/' + selection.revision + '/' +
            selection.filename.split('/').map((part) => encodeURIComponent(part)).join('/');
          await downloadVerified(url, temporary, selection.sha256, MAX_MODEL_BYTES,
            (downloadedBytes, totalBytes) => setInstallState({ downloadedBytes, totalBytes: totalBytes ?? selection.sizeBytes }));
          const downloadedSize = lstatSync(temporary).size;
          if (downloadedSize !== selection.sizeBytes) throw new Error('The downloaded GGUF size did not match Hugging Face metadata.');
          renameSync(temporary, destination);
        }
      } finally {
        rmSync(temporary, { force: true });
      }
      const destinationInfo = lstatSync(destination);
      if (!destinationInfo.isFile() || destinationInfo.isSymbolicLink()) {
        throw new Error('The cached model path is not a regular file. It was left unselected.');
      }
      if (destinationInfo.size !== selection.sizeBytes) {
        throw new Error('The cached GGUF size did not match Hugging Face metadata. It was left unselected.');
      }
      const header = await openFile(destination, 'r');
      try {
        const magic = Buffer.alloc(4);
        await header.read(magic, 0, 4, 0);
        if (magic.toString('ascii') !== 'GGUF') throw new Error('The selected file is not a valid GGUF model.');
      } finally {
        await header.close();
      }
      writeManagedModelSha256(destination, selection.sha256);

      const displayName = (selection.repository + ' · ' + basename(selection.filename)).slice(0, 80);
      await saveSettings({
        provider: 'local',
        enabled: false,
        modelId: 'custom',
        customModelPath: destination,
        customModelName: displayName,
        customModelSha256: selection.sha256.toLowerCase(),
        setupCompletedAt: getLocalAiSettings().setupCompletedAt ?? new Date().toISOString()
      });
      setInstallState({
        status: 'completed',
        phase: 'complete',
        message: 'The community GGUF model was downloaded and checksum-verified. It is installed but remains disabled until a compatible, approved runtime is configured and the model passes an inference test.',
        downloadedBytes: selection.sizeBytes,
        totalBytes: selection.sizeBytes,
        completedAt: new Date().toISOString()
      });
    } catch (error) {
      setInstallState({
        status: 'failed',
        phase: 'failed',
        message: error instanceof Error ? error.message : 'Community model installation failed.',
        error: error instanceof Error ? error.message : 'Community model installation failed.',
        completedAt: new Date().toISOString()
      });
    }
  })();

  return installState;
}

function getRuntimeArguments(modelPath: string, port: number, apiKey: string, settings: LocalAiSettings, hardware: LocalAiHardware, adapterPath?: string | null): string[] {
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
  const args = [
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
  if (adapterPath) args.push('--lora', adapterPath, '--lora-init-without-apply');
  return args;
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

function stopLocalAiServer(): void {
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  const child = localChild;
  const scope = localSystemdScope;
  localChild = null;
  localSystemdScope = null;
  localPort = null;
  localApiKey = null;
  localModelPath = null;
  localStartPromise = null;
  if (scope) {
    void execFileAsync('systemctl', ['--user', 'stop', scope], { timeout: 10000, windowsHide: true })
      .catch(() => recordDiagnostic({
        scope: 'local-ai',
        level: 'warn',
        event: 'local-ai.runtime.scope_stop_failed',
        message: 'The operating-system inference scope could not be stopped cleanly.',
        details: { platform: process.platform }
      }));
  }
  if (child && child.exitCode === null) child.kill('SIGTERM');
}

async function startLocalAiServer(): Promise<string> {
  const settings = getLocalAiSettings();
  if (!settings.enabled || settings.provider !== 'local') throw new Error('Enable the local AI provider in Settings first.');
  const modelPath = modelFilePath(settings.modelId, settings.customModelPath);
  if (!modelPath) throw new Error('The selected model is not installed. Install it or choose a valid custom GGUF file in Settings.');
  const model = MODELS.find((item) => item.id === settings.modelId);
  const adapterPath = modelAdapterFilePath(settings.modelId);
  if (model?.adapterFilename && !adapterPath) throw new Error('The selected writing adapter is missing or has no approved SHA-256. Reinstall the selected model in Settings.');
  if (!settings.customModelPath) await assertManagedModelIntegrity(modelPath);
  if (adapterPath) await assertManagedModelIntegrity(adapterPath);
  const executable = runtimeFilePath(settings);
  if (!executable) throw new Error('llama.cpp is not installed. Install the recommended runtime in Settings.');
  const executableHash = await hashLocalExecutable(executable);
  if (!settings.runtimeSha256 || executableHash !== settings.runtimeSha256.toLowerCase()) {
    throw new Error('The llama.cpp executable no longer matches its approved SHA-256. Reinstall the managed runtime or re-verify and approve the custom executable.');
  }
  const networkIsolated = await verifyLocalAiLinuxSandbox();
  const hardware = await detectLocalAiHardware();
  const selectedModel = MODELS.find((item) => item.id === settings.modelId);
  const modelInfo: LocalAiModel = selectedModel ?? (() => {
    const modelBytes = lstatSync(modelPath).size;
    const estimatedRuntimeMemoryBytes = Math.ceil(modelBytes * 1.3) + GIB;
    return {
      id: 'custom',
      name: settings.customModelName || basename(modelPath),
      description: 'User-selected GGUF model.',
      repository: '',
      filename: basename(modelPath),
      sizeBytes: modelBytes,
      estimatedRuntimeMemoryBytes,
      minimumMemoryBytes: Math.ceil(estimatedRuntimeMemoryBytes * 1.15 + GIB),
      license: 'user-selected',
      tasks: ['General assistance'],
      specialist: false,
      minimumCpuThreads: 2
    };
  })();
  if (!localModelFitsHardware(modelInfo, hardware)) {
    throw new Error('The model is installed, but its estimated RAM or CPU requirements exceed the resources currently available. The file remains installed; use a smaller quantization or free system resources before running it.');
  }
  const port = await freePort();
  const key = randomUUID().replace(/-/g, '');
  const args = getRuntimeArguments(modelPath, port, key, settings, hardware, adapterPath);
  if (settings.customModelPath) {
    const actualModelHash = await hashCustomModel(modelPath);
    if (!settings.customModelSha256 || actualModelHash !== settings.customModelSha256.toLowerCase()) {
      throw new Error('The custom GGUF no longer matches its approved SHA-256.');
    }
  }
  const executableHashAtLaunch = await hashLocalExecutable(executable);
  if (!settings.runtimeSha256 || executableHashAtLaunch !== settings.runtimeSha256.toLowerCase()) {
    throw new Error('The llama.cpp executable changed after validation. Re-verify its SHA-256 before launch.');
  }
  const launch = createLocalAiLaunchSpec(executable, args, {
    platform: process.platform,
    allowUnsandboxed: process.env.NODE_ENV !== 'production' &&
      process.platform === 'linux' && process.env.MAXER_LOCAL_AI_ALLOW_UNSANDBOXED === '1',
    requireIsolation: process.env.NODE_ENV === 'production',
    filesystemPaths: [...new Set([dirname(executable), modelPath, ...(adapterPath ? [adapterPath] : [])])]
  });
  if (process.platform === 'linux' && networkIsolated !== launch.networkIsolated) {
    throw new Error('The local inference network-isolation policy changed during startup.');
  }
  const runtimeEnvironment: NodeJS.ProcessEnv = { ...process.env, GGML_LOG_LEVEL: 'error' };
  delete runtimeEnvironment.MAXER_DATABASE_KEY;
  const child = spawn(launch.command, launch.args, {
    cwd: dirname(executable),
    stdio: 'ignore',
    windowsHide: true,
    env: runtimeEnvironment
  });
  localSystemdScope = launch.systemdScope;
  localChild = child;
  localPort = port;
  localApiKey = key;
  localModelPath = modelPath;
  child.once('exit', (code, signal) => {
    if ((code !== null && code !== 0) || (signal && !['SIGTERM', 'SIGINT'].includes(signal))) {
      recordDiagnostic({
        scope: 'local-ai',
        level: 'error',
        event: 'local-ai.runtime.process_exit',
        message: 'The local inference runtime exited unexpectedly.',
        details: { modelId: settings.modelId, exitCode: code, signal: signal ?? 'none' }
      });
    }
    if (localChild === child) {
      localChild = null;
      localSystemdScope = null;
      localPort = null;
      localApiKey = null;
      localModelPath = null;
    }
  });
  child.once('error', (error) => {
    recordException(error, {
      scope: 'local-ai',
      event: 'local-ai.runtime.process_error',
      details: { modelId: settings.modelId }
    });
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

export async function completeLocalAi(
  messages: Array<{ role: 'system' | 'user'; content: string }>,
  jsonSchema: Record<string, unknown>,
  options: { writingTask?: boolean } = {}
): Promise<string> {
  const settings = getLocalAiSettings();
  const selectedModel = MODELS.find((item) => item.id === settings.modelId);
  if (selectedModel && !localModelFitsHardware(selectedModel,await detectLocalAiHardware())) {
    throw new Error('Local generation is disabled by the hardware safety check. Maxer can continue using local embeddings and deterministic tools on this device.');
  }
  const baseUrl = await ensureLocalAiServer();
  const key = localApiKey;
  if (!key) throw new Error('The local inference session is no longer available.');
  activeLocalAiRequests += 1;
  if (localIdleTimer) clearTimeout(localIdleTimer);
  localIdleTimer = null;
  try {
    const context = settings.performanceMode === 'low-memory' ? Math.min(settings.contextTokens, 4096)
      : settings.performanceMode === 'balanced' ? Math.min(settings.contextTokens, 8192) : settings.contextTokens;
    const effortLimit = settings.reasoningEffort === 'quick' ? 2048 : settings.reasoningEffort === 'balanced' ? 4096 : 12000;
    const performanceLimit = settings.performanceMode === 'low-memory' ? 1800 : settings.performanceMode === 'balanced' ? 6500 : 12000;
    const maxTokens = Math.min(settings.maxOutputTokens, effortLimit, performanceLimit, Math.max(512, context - 2048));
    const response = await fetch(baseUrl + '/chat/completions', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        model: 'local-model',
        messages,
        temperature: settings.temperature,
        top_p: settings.topP,
        repeat_penalty: settings.repeatPenalty,
        max_tokens: maxTokens,
        response_format: { type: 'json_schema', json_schema: { name: 'maxer_document', strict: true, schema: jsonSchema } },
        ...(settings.modelId.startsWith('qwen35-') ? { chat_template_kwargs: { enable_thinking: settings.modelId !== 'qwen35-writing-4b' && settings.reasoningEffort !== 'quick' } } : {}),
        ...(options.writingTask && settings.modelId === 'qwen35-writing-4b' ? { lora: [{ id: 0, scale: 1.0 }] } : {})
      })
    });
    if (!response.ok) throw new Error('The local model returned HTTP ' + response.status + '. Your draft has not been changed.');
    const payload = await response.json() as { choices?: Array<{ message?: { content?: unknown } }> };
    const content = payload.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('The local model returned no document. Your draft has not been changed.');
    return content;
  } catch (error) {
    if (error instanceof Error && /local model returned HTTP|returned no document|hardware safety check/.test(error.message)) throw error;
    throw new Error('The local model could not be reached. Your draft has not been changed.', { cause: error });
  } finally {
    activeLocalAiRequests = Math.max(0, activeLocalAiRequests - 1);
    if (activeLocalAiRequests === 0) refreshLocalAiIdleTimer();
  }
}
export async function testLocalAi(): Promise<{ ok: true; model: string; response: string; elapsedMs: number; benchmarkedAt: string }> {
  const started = performance.now();
  const content = await completeLocalAi([
    { role: 'system', content: 'Reply with one short sentence.' },
    { role: 'user', content: 'Say that Maxer local AI is ready.' }
  ], { type: 'object', properties: { response: { type: 'string' } }, required: ['response'], additionalProperties: false });
  const elapsedMs = Number(Math.max(0,performance.now()-started).toFixed(2));
  const settings = getLocalAiSettings();
  const hardware = await detectLocalAiHardware();
  const benchmarkedAt = new Date().toISOString();
  getDatabase().sqlite.prepare('INSERT INTO local_ai_runtime_benchmarks(model_id,hardware_fingerprint,elapsed_ms,response_chars,benchmarked_at) VALUES(?,?,?,?,?) ON CONFLICT(model_id) DO UPDATE SET hardware_fingerprint=excluded.hardware_fingerprint,elapsed_ms=excluded.elapsed_ms,response_chars=excluded.response_chars,benchmarked_at=excluded.benchmarked_at')
    .run(settings.modelId,hardwareFingerprint(hardware),elapsedMs,content.length,benchmarkedAt);
  return { ok: true, model: settings.modelId, response: content.slice(0, 300), elapsedMs, benchmarkedAt };
}

export async function testExternalAiProvider(): Promise<{ ok: true; provider: string; model: string; response: string; elapsedMs: number }> {
  const settings = getLocalAiSettings();
  if (settings.provider !== 'openai') throw new Error('Select an external AI provider before testing the connection.');
  const credentials = getLocalAiProviderCredentials();
  if (!credentials.apiKey || !credentials.model) throw new Error('Enter an external API key and model identifier before testing the connection.');
  if (!/^[A-Za-z0-9._:/-]{1,120}$/.test(credentials.model)) throw new Error('The configured external model identifier is invalid.');

  const startedAt = Date.now();
  const compatibleEndpoint = credentials.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const endpoint = credentials.compatibleApi ? compatibleEndpoint : 'https://api.openai.com/v1/responses';
  const requestBody = credentials.compatibleApi
    ? {
        model: credentials.model,
        messages: [{ role: 'user', content: 'Reply with the single word OK.' }],
        max_tokens: 8,
        temperature: 0
      }
    : {
        model: credentials.model,
        store: false,
        input: 'Reply with the single word OK.',
        max_output_tokens: 8
      };

  let response: Response;
  try {
    response = await fetchPinnedPublic(endpoint, {
      method: 'POST',
      headers: { authorization: 'Bearer ' + credentials.apiKey, 'content-type': 'application/json', accept: 'application/json' },
      signal: AbortSignal.timeout(20_000),
      redirect: 'error',
      body: JSON.stringify(requestBody)
    });
  } catch {
    throw new Error('The external provider could not be reached. Verify the HTTPS endpoint and network connection.');
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) throw new Error('The external provider rejected the API key.');
    if (response.status === 429) throw new Error('The external provider rate limit or account quota was reached.');
    throw new Error('The external provider returned HTTP ' + response.status + '. Verify the model identifier and API endpoint.');
  }

  const payload = await response.json() as {
    choices?: Array<{ message?: { content?: unknown } }>;
    output?: Array<{ content?: Array<{ type?: string; text?: string }> }>;
  };
  const output = credentials.compatibleApi
    ? payload.choices?.[0]?.message?.content
    : payload.output?.flatMap((part) => part.content ?? []).find((part) => part.type === 'output_text')?.text;
  if (typeof output !== 'string' || !output.trim()) throw new Error('The external provider connected but returned no text response.');
  return {
    ok: true,
    provider: credentials.label,
    model: credentials.model,
    response: output.trim().slice(0, 80),
    elapsedMs: Date.now() - startedAt
  };
}

export function localAiProviderInfo(): { provider: LocalAiProvider; label: string; available: boolean; searchEnabled: boolean } {
  const settings = getLocalAiSettings();
  const localAvailable = isLocalAiReady();
  const external = getLocalAiProviderCredentials();
  const openAiAvailable = Boolean(external.apiKey && external.model);
  const provider = settings.provider;
  return {
    provider,
    label: provider === 'local' ? 'Local AI' : external.label,
    available: settings.enabled && (provider === 'local' ? localAvailable : openAiAvailable),
    searchEnabled: settings.searchEnabled
  };
}

export function removeManagedLocalAiFiles(): void {
  if (installState?.status === 'running') throw new Error('Wait for the current installation to finish before removing local AI files.');
  stopLocalAiServer();
  const settings = getLocalAiSettings();
  const root = resolvePath(getDataDirectory(), 'local-ai');
  let rootExists = true;
  try {
    const rootInfo = lstatSync(root);
    if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) {
      throw new Error('Refusing to remove an unexpected local AI storage path.');
    }
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
    rootExists = false;
  }
  if (rootExists) {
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
  }
  const managedRuntime = join(root, 'runtime');
  const runtimePath = settings.runtimePath ? resolvePath(settings.runtimePath) : '';
  const runtimeRelative = runtimePath ? relative(managedRuntime, runtimePath) : '';
  const runtimeIsManaged = Boolean(runtimePath) && Boolean(runtimeRelative) && runtimeRelative !== '..' &&
    !runtimeRelative.startsWith('../') && !runtimeRelative.startsWith('..\\') && !isAbsolute(runtimeRelative);
  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE local_ai_settings SET enabled = ?, runtime_path = ?, runtime_sha256 = NULL, updated_at = ? WHERE id = 1'
  ).run(Number(settings.provider === 'openai' && settings.enabled), runtimeIsManaged ? null : (settings.runtimePath || null), timestamp);
  installState = null;
}

export async function acknowledgeLocalAiSetup(): Promise<LocalAiSettings> {
  return saveSettings({ setupCompletedAt: new Date().toISOString() });
}

process.once('exit', stopLocalAiServer);
