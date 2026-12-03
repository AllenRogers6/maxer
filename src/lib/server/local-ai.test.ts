import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getDatabase, getDataDirectory } from './db/index.js';
import { adoptLocalAiFiles, assertLocalAiManagedModelIntegrity, discoverLocalAiFiles, getLocalAiInstallState, getLocalAiModels, getLocalAiProviderCredentials, getLocalAiSettings, getModelDiskRequirement, getLocalAiModelDownloadStatus, estimateLocalAiModelResources, hasSufficientDiskSpace, getLocalAiModelDownloadBytes, getRecommendationEmbeddingModelPath, assertRecommendationEmbeddingModelIntegrity, isLocalAiReady, localModelFitsHardware, recommendLocalAiModel, recommendLocalAiSettings, getLocalAiRuntimeAssetPattern, isLocalAiProductionPlatformSupported, removeManagedLocalAiFiles, listHuggingFaceGgufFiles, searchHuggingFaceModels, searchLocalSearxng, startCommunityModelInstall, startLocalAiInstall, updateLocalAiSettings, createLocalAiLaunchSpec } from './local-ai.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
const GIB = 1024 ** 3;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-local-ai-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('existing local AI file discovery', () => {
  it('detects valid GGUF files and executable llama-server files without executing them', () => {
    const root = join(testDirectory!, 'existing-local-ai');
    mkdirSync(root, { recursive: true });
    const modelPath = join(root, 'qwen-local.gguf');
    const runtimePath = join(root, 'llama-server');
    const model = Buffer.alloc(1024 * 1024);
    model.write('GGUF', 0, 'ascii');
    writeFileSync(modelPath, model);
    const runtimeBytes = Buffer.alloc(1024, 0x20);
    runtimeBytes.write('#!/bin/sh\nexit 0\n', 0, 'ascii');
    writeFileSync(runtimePath, runtimeBytes);
    chmodSync(runtimePath, 0o755);
    const previous = process.env.MAXER_LOCAL_MODELS_DIR;
    process.env.MAXER_LOCAL_MODELS_DIR = root;
    try {
      const discovered = discoverLocalAiFiles();
      expect(discovered.models).toContainEqual({ path: modelPath, filename: 'qwen-local.gguf', sizeBytes: model.length });
      expect(discovered.runtimes).toContainEqual(expect.objectContaining({ path: runtimePath, filename: 'llama-server' }));
    } finally {
      if (previous === undefined) delete process.env.MAXER_LOCAL_MODELS_DIR;
      else process.env.MAXER_LOCAL_MODELS_DIR = previous;
    }
  });

  it('adopts existing model and runtime files and enables local AI only when both exist', async () => {
    const root = join(testDirectory!, 'adopt-local-ai');
    mkdirSync(root, { recursive: true });
    const modelPath = join(root, 'selected.gguf');
    const runtimePath = join(root, 'llama-server');
    const model = Buffer.alloc(1024 * 1024);
    model.write('GGUF', 0, 'ascii');
    writeFileSync(modelPath, model);
    const runtimeBytes = Buffer.alloc(1024, 0x20);
    runtimeBytes.write('#!/bin/sh\nexit 0\n', 0, 'ascii');
    writeFileSync(runtimePath, runtimeBytes);
    chmodSync(runtimePath, 0o755);

    const previous = getLocalAiSettings();
    try {
      const settings = await adoptLocalAiFiles({ modelPath, runtimePath });
      expect(settings).toMatchObject({
        provider: 'local',
        enabled: true,
        modelId: 'custom',
        customModelPath: modelPath,
        customModelName: 'selected.gguf',
        runtimePath
      });
      expect(settings.customModelSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(settings.runtimeSha256).toMatch(/^[a-f0-9]{64}$/);
      expect(settings.setupCompletedAt).toBeTruthy();
      expect(isLocalAiReady()).toBe(true);
    } finally {
      await updateLocalAiSettings(previous);
    }
  });

  it('clears stale custom model paths when switching to a catalog model', async () => {
    const root = join(testDirectory!, 'switch-local-ai-model');
    mkdirSync(root, { recursive: true });
    const modelPath = join(root, 'custom.gguf');
    const model = Buffer.alloc(1024 * 1024);
    model.write('GGUF', 0, 'ascii');
    writeFileSync(modelPath, model);

    const previous = getLocalAiSettings();
    try {
      await adoptLocalAiFiles({ modelPath });
      const switched = await updateLocalAiSettings({
        modelId: 'qwen35-general-2b',
        enabled: false
      });
      expect(switched).toMatchObject({
        modelId: 'qwen35-general-2b',
        customModelPath: '',
        customModelName: '',
        customModelSha256: ''
      });
    } finally {
      await updateLocalAiSettings(previous);
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('restricts production local inference to Linux, where the required systemd sandbox is enforced', () => {
    expect(isLocalAiProductionPlatformSupported('linux')).toBe(true);
    expect(isLocalAiProductionPlatformSupported('darwin')).toBe(false);
    expect(isLocalAiProductionPlatformSupported('win32')).toBe(false);
  });
});

describe('local SearXNG endpoint containment', () => {
  it('supports loopback HTTPS and refuses redirects', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(
      JSON.stringify({ results: [] }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    ));
    try {
      await updateLocalAiSettings({
        searchEnabled: true,
        searchEndpoint: 'https://localhost:8080'
      });
      expect(await searchLocalSearxng('office jobs')).toEqual([]);
      const [requestUrl, requestOptions] = fetchMock.mock.calls[0]!;
      expect(String(requestUrl)).toBe('https://localhost:8080/search?format=json&q=office+jobs');
      expect(requestOptions).toMatchObject({ redirect: 'error' });
      await expect(updateLocalAiSettings({
        searchEnabled: true,
        searchEndpoint: 'https://searx.example.test'
      })).rejects.toThrow(/loopback/i);
    } finally {
      fetchMock.mockRestore();
      await updateLocalAiSettings({
        searchEnabled: false,
        searchEndpoint: 'http://127.0.0.1:8080'
      });
    }
  });
});


describe('local SearXNG provider failure handling', () => {
  it('fails closed on local search provider outages and filters unsafe result URLs', async () => {
    const previous = getLocalAiSettings();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    try {
      await updateLocalAiSettings({
        searchEnabled: true,
        searchEndpoint: 'http://127.0.0.1:8080'
      });

      fetchMock.mockRejectedValueOnce(new Error('simulated local provider timeout'));
      await expect(searchLocalSearxng('customer support jobs'))
        .rejects.toThrow('The local SearXNG service could not be reached.');

      fetchMock.mockResolvedValueOnce(new Response('provider unavailable', { status: 503 }));
      await expect(searchLocalSearxng('customer support jobs'))
        .rejects.toThrow('The local search service returned HTTP 503.');

      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
        results: [
          { title: 'Valid result', url: 'https://jobs.example.test/support', content: '  Helpful\n support resource  ' },
          { title: 'Script URL', url: 'javascript:alert(1)', content: 'Must be dropped.' },
          { title: 'Credential URL', url: 'https://user:password@jobs.example.test/private', content: 'Must be dropped.' },
          { url: 'https://jobs.example.test/missing-title', content: 'Must be dropped.' }
        ]
      }), { status: 200, headers: { 'content-type': 'application/json' } }));

      await expect(searchLocalSearxng('customer support jobs')).resolves.toEqual([
        {
          title: 'Valid result',
          url: 'https://jobs.example.test/support',
          content: 'Helpful support resource'
        }
      ]);
    } finally {
      fetchMock.mockRestore();
      await updateLocalAiSettings(previous);
    }
  });
});

describe('local inference operating-system isolation', () => {
  it('launches Linux inference in a transient systemd service with network and filesystem isolation', () => {
    const launch = createLocalAiLaunchSpec('/opt/maxer/llama-server', ['--host', '127.0.0.1'], {
      platform: 'linux',
      scopeName: 'maxer-local-ai-test.service',
      filesystemPaths: ['/opt/maxer/runtime', '/opt/maxer/model.gguf']
    });
    expect(launch).toMatchObject({
      command: 'systemd-run',
      systemdScope: 'maxer-local-ai-test.service',
      networkIsolated: true
    });
    expect(launch.args).toEqual(expect.arrayContaining([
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
      '--property=BindReadOnlyPaths=/opt/maxer/runtime /opt/maxer/model.gguf',
      '--property=IPAddressDeny=any',
      '--property=IPAddressAllow=127.0.0.0/8',
      '--property=IPAddressAllow=::1/128',
      '--property=RestrictAddressFamilies=AF_UNIX AF_INET AF_INET6'
    ]));
    expect(launch.args.slice(-3)).toEqual(['/opt/maxer/llama-server', '--host', '127.0.0.1']);
  });

  it('requires an explicit unsafe override before running Linux inference outside systemd isolation', () => {
    const launch = createLocalAiLaunchSpec('/opt/maxer/llama-server', ['--host', '127.0.0.1'], {
      platform: 'linux',
      allowUnsandboxed: true
    });
    expect(launch).toEqual({
      command: '/opt/maxer/llama-server',
      args: ['--host', '127.0.0.1'],
      systemdScope: null,
      networkIsolated: false
    });
  });

  it('refuses production inference on platforms without an approved OS sandbox', () => {
    expect(() => createLocalAiLaunchSpec('/Applications/Maxer/llama-server', ['--version'], {
      platform: 'darwin',
      requireIsolation: true
    })).toThrow('operating-system sandbox');
    expect(() => createLocalAiLaunchSpec('C:\\Maxer\\llama-server.exe', ['--version'], {
      platform: 'win32',
      requireIsolation: true
    })).toThrow('operating-system sandbox');
  });

  it('uses the native executable on non-Linux platforms during development', () => {
    const launch = createLocalAiLaunchSpec('/Applications/Maxer/llama-server', ['--version'], {
      platform: 'darwin'
    });
    expect(launch).toEqual({
      command: '/Applications/Maxer/llama-server',
      args: ['--version'],
      systemdScope: null,
      networkIsolated: false
    });
  });
});

describe('local AI first-run defaults', () => {
  it('starts in the lowest-memory profile before the user changes settings', () => {
    expect(getLocalAiSettings()).toMatchObject({
      enabled: false,
      performanceMode: 'low-memory',
      contextTokens: 4096,
      searchEnabled: false,
      reasoningEffort: 'balanced',
      maxOutputTokens: 4096,
      temperature: 0.2,
      topP: 0.9,
      repeatPenalty: 1.05,
      includeJobDescription: true,
      includeExperience: true,
      includeSkills: true,
      includeEducation: true,
      includeCertifications: true,
      includeProjects: true,
      includeVolunteerExperience: true,
      includeAwards: true,
      includeLanguages: true,
      allowResumeSummaryEditing: true,
      allowResumeExperienceEditing: true,
      allowResumeSkillsEditing: true,
      allowCoverLetterEditing: true,
      abliteratedSearchEnabled: false,
      setupCompletedAt: null
    });
  });
});

describe('local AI hardware recommendations', () => {
  const hardware = (total: number, available: number, gpuMemory: number | null = null) => ({
    platform: 'linux',
    architecture: 'x64',
    cpuModel: 'Test CPU',
    cpuThreads: 8,
    totalMemoryBytes: total,
    availableMemoryBytes: available,
    storage: { path: testDirectory ?? tmpdir(), totalBytes: 200 * GIB, availableBytes: 100 * GIB },
    gpu: gpuMemory === null ? [] : [{ name: 'Test GPU', vendor: 'nvidia' as const, memoryBytes: gpuMemory, backend: 'cuda' as const, memoryKind: 'dedicated' as const }]
  });

  it('recommends the resume-tailoring fine-tune for capable CPU-only systems', () => {
    expect(recommendLocalAiModel(hardware(32 * GIB, 16 * GIB)).id).toBe('apex-resume-qwen25-3b');
  });

  it('chooses the high-capability model only when system and dedicated graphics memory allow it', () => {
    expect(recommendLocalAiModel(hardware(32 * GIB, 16 * GIB, 8 * GIB)).id).toBe('qwen35-general-9b');
    expect(recommendLocalAiModel(hardware(64 * GIB, 24 * GIB)).id).toBe('qwen35-general-9b');
  });

  it('accounts for free VRAM and Apple unified-memory capacity', () => {
    const busyGpu = { ...hardware(32 * GIB, 16 * GIB, 8 * GIB), gpu: [{ name: 'Busy GPU', vendor: 'nvidia' as const, memoryBytes: 8 * GIB, memoryFreeBytes: GIB, backend: 'cuda' as const, memoryKind: 'dedicated' as const }] };
    expect(recommendLocalAiModel(busyGpu).id).toBe('apex-resume-qwen25-3b');
    const apple = { ...hardware(32 * GIB, 12 * GIB), gpu: [{ name: 'Apple GPU', vendor: 'apple' as const, memoryBytes: 32 * GIB, memoryFreeBytes: 12 * GIB, backend: 'metal' as const, memoryKind: 'unified' as const }] };
    expect(recommendLocalAiModel(apple).id).toBe('qwen35-general-9b');
  });

  it('uses the writing model when a discrete GPU and host memory budget can support it', () => {
    expect(recommendLocalAiModel(hardware(32 * GIB, 16 * GIB, 6 * GIB)).id).toBe('qwen35-writing-4b');
  });

  it('does not recommend a model that fits VRAM but exceeds available host memory', () => {
    expect(recommendLocalAiModel(hardware(8 * GIB, 3 * GIB, 8 * GIB)).id).toBe('qwen35-general-0.8b');
  });

  it('recommends the workstation model when RAM, VRAM, CPU, and storage allow it', () => {
    const workstation = { ...hardware(64 * GIB, 35 * GIB, 24 * GIB), cpuThreads: 16 };
    expect(recommendLocalAiModel(workstation).id).toBe('qwen35-general-27b');
  });

  it('recommends separate CPU and GPU resource profiles based on available capacity', () => {
    const low = recommendLocalAiSettings({ ...hardware(8 * GIB, 3 * GIB), cpuThreads: 8 });
    expect(low).toMatchObject({ performanceMode: 'low-memory', contextTokens: 4096, threads: 4, gpuLayers: 0, reasoningEffort: 'quick', maxOutputTokens: 2048 });
    const high = recommendLocalAiSettings({ ...hardware(64 * GIB, 35 * GIB, 24 * GIB), cpuThreads: 16 });
    expect(high).toMatchObject({ performanceMode: 'full-power', contextTokens: 32768, threads: 16, gpuLayers: -1, reasoningEffort: 'deep', maxOutputTokens: 8192, maxMemoryPercent: 75 });
  });

  it('does not recommend a model that exceeds the available model-storage budget', () => {
    const constrainedDisk = { ...hardware(64 * GIB, 35 * GIB, 24 * GIB), cpuThreads: 16, storage: { path: '/models', totalBytes: 8 * GIB, availableBytes: 2 * GIB } };
    expect(recommendLocalAiModel(constrainedDisk).id).toBe('qwen35-general-2b');
    expect(recommendLocalAiModel({ ...constrainedDisk, storage: { ...constrainedDisk.storage, availableBytes: GIB } }).id).toBe('qwen35-general-0.8b');
  });

  it('selects a compatible discrete-GPU runtime on hybrid graphics systems', () => {
    const hybrid = {
      ...hardware(32 * GIB, 16 * GIB),
      gpu: [
        { name: 'Intel UHD', vendor: 'intel' as const, memoryBytes: null, backend: 'vulkan' as const, memoryKind: 'shared' as const },
        { name: 'AMD Radeon', vendor: 'amd' as const, memoryBytes: 8 * GIB, memoryFreeBytes: 6 * GIB, backend: 'rocm' as const, memoryKind: 'dedicated' as const }
      ]
    };
    const amdPattern = getLocalAiRuntimeAssetPattern(hybrid);
    expect(amdPattern.test('llama-1-bin-ubuntu-rocm-10.0-x64.tar.gz')).toBe(true);
    expect(amdPattern.test('llama-1-bin-ubuntu-vulkan-x64.tar.gz')).toBe(false);

    const nvidiaHybrid = {
      ...hybrid,
      gpu: [
        hybrid.gpu[0]!,
        { name: 'NVIDIA RTX', vendor: 'nvidia' as const, memoryBytes: 8 * GIB, memoryFreeBytes: 7 * GIB, backend: 'cuda' as const, memoryKind: 'dedicated' as const }
      ]
    };
    expect(getLocalAiRuntimeAssetPattern(nvidiaHybrid).test('llama-1-bin-ubuntu-cuda-12.8-x64.tar.gz')).toBe(true);
  });

  it('calculates a temporary-download safety margin and handles unknown space conservatively', () => {
    expect(getModelDiskRequirement(1024 * 1024 * 1024)).toBe(1024 * 1024 * 1024 + 512 * 1024 * 1024);
    expect(hasSufficientDiskSpace(2 * GIB, GIB)).toBe(true);
    expect(hasSufficientDiskSpace(512 * 1024 * 1024, GIB)).toBe(false);
    expect(hasSufficientDiskSpace(null, GIB)).toBe(null);
    const twoGiBModelAndRuntime = getModelDiskRequirement(2 * GIB) + 2 * GIB;
    expect(hasSufficientDiskSpace(375.2 * GIB, twoGiBModelAndRuntime)).toBe(true);
  });

  it('separates model download eligibility from RAM, CPU, and runtime readiness', () => {
    const largeModel = getLocalAiModels().find((model) => model.id === 'qwen35-general-27b')!;
    const lowMemoryHardware = hardware(4 * GIB, GIB);
    expect(localModelFitsHardware(largeModel, lowMemoryHardware)).toBe(false);
    expect(getLocalAiModelDownloadStatus(getLocalAiModelDownloadBytes(largeModel), 375.2 * GIB)).toMatchObject({
      installable: true,
      installabilityReason: null,
      diskEnough: true
    });
    expect(getLocalAiModelDownloadStatus(getLocalAiModelDownloadBytes(largeModel), 4 * GIB)).toMatchObject({
      installable: false,
      installabilityReason: 'insufficient_storage'
    });
    expect(getLocalAiModelDownloadStatus(getLocalAiModelDownloadBytes(largeModel), null)).toMatchObject({
      installable: false,
      installabilityReason: 'storage_unknown'
    });
  });

  it('estimates runtime RAM and explains whether searched GGUF models fit the current PC', () => {
    const likely = estimateLocalAiModelResources(3 * GIB, hardware(32 * GIB, 16 * GIB));
    expect(likely.compatibility).toBe('likely');
    const estimatedRuntimeMemoryBytes = likely.estimatedRuntimeMemoryBytes;
    if (estimatedRuntimeMemoryBytes === undefined) throw new Error('A likely-compatible model must include a runtime RAM estimate.');
    expect(estimatedRuntimeMemoryBytes).toBeGreaterThan(3 * GIB);
    expect(likely.minimumMemoryBytes).toBeGreaterThan(estimatedRuntimeMemoryBytes);
    expect(likely.compatibilityReason).toMatch(/meet the conservative estimate/i);

    const memoryPressure = estimateLocalAiModelResources(3 * GIB, hardware(16 * GIB, 4 * GIB));
    expect(memoryPressure.compatibility).toBe('memory-pressure');
    expect(memoryPressure.compatibilityReason).toMatch(/current free RAM/i);

    const insufficientRam = estimateLocalAiModelResources(3 * GIB, hardware(4 * GIB, 3 * GIB));
    expect(insufficientRam.compatibility).toBe('unlikely');
    expect(insufficientRam.compatibilityReason).toMatch(/minimum system RAM/i);
  });

  it('falls back to smaller models when system memory or CPU capacity is constrained', () => {
    expect(recommendLocalAiModel(hardware(8 * GIB, 4 * GIB)).id).toBe('qwen35-general-2b');
    expect(recommendLocalAiModel(hardware(4 * GIB, 1 * GIB)).id).toBe('qwen35-general-0.8b');
    expect(recommendLocalAiModel({ ...hardware(32 * GIB, 16 * GIB), cpuThreads: 2 }).id).toBe('qwen35-general-2b');
  });
});


describe('Hugging Face model discovery', () => {
  const modelSearchResult = (id: string, tags: string[], description = '') => ({
    id, tags, cardData: { license: 'apache-2.0', description }, downloads: 120, likes: 8, lastModified: '2026-11-18T00:00:00Z'
  });

  it('returns ordinary GGUF models without exposing abliterated models by default', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(JSON.stringify([
      modelSearchResult('example/Qwen-GGUF', ['gguf', 'text-generation']),
      modelSearchResult('example/Qwen-Abliterated-GGUF', ['gguf', 'abliterated'])
    ]), {
      status: 200,
      headers: {
        'content-type': 'application/json',
        link: '<https://huggingface.co/api/models?search=qwen&filter=gguf&cursor=next-cursor-token>; rel="next"'
      }
    }));
    try {
      const page = await searchHuggingFaceModels('qwen');
      expect(page.models.map((model) => model.id)).toEqual(['example/Qwen-GGUF']);
      expect(page.models[0]).toMatchObject({ license: 'apache-2.0', downloads: 120, abliterated: false });
      expect(page.nextCursor).toBe('next-cursor-token');
      const url = new URL(String(fetchMock.mock.calls[0]?.[0]));
      expect(url.hostname).toBe('huggingface.co');
      expect(url.searchParams.get('filter')).toBe('gguf');
      expect(url.searchParams.get('limit')).toBe('100');
      await searchHuggingFaceModels('qwen', false, page.nextCursor!);
      const nextUrl = new URL(String(fetchMock.mock.calls[1]?.[0]));
      expect(nextUrl.searchParams.get('cursor')).toBe('next-cursor-token');
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('lists only GGUF files with pinned revision, declared license, size, and SHA-256 metadata', async () => {
    const revision = 'a'.repeat(40);
    const digest = 'b'.repeat(64);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === '/api/models/example/Qwen-GGUF') {
        return new Response(JSON.stringify({
          id: 'example/Qwen-GGUF',
          sha: revision,
          gated: false,
          cardData: { license: 'apache-2.0' },
          tags: ['gguf', 'license:apache-2.0']
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/models/example/Qwen-GGUF/tree/' + revision) {
        return new Response(JSON.stringify([
          { type: 'file', path: 'Qwen-2B-Q4_K_M.gguf', size: 1024 * 1024, lfs: { oid: 'sha256:' + digest, size: 1024 * 1024 } },
          { type: 'file', path: 'README.md', size: 4096 },
          { type: 'file', path: '../outside.gguf', size: 1024 * 1024, lfs: { oid: 'sha256:' + digest, size: 1024 * 1024 } },
          { type: 'file', path: 'unverified.gguf', size: 1024 * 1024 }
        ]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error('Unexpected Hugging Face URL: ' + url.href);
    });
    try {
      const result = await listHuggingFaceGgufFiles('example/Qwen-GGUF');
      expect(result).toMatchObject({
        repository: 'example/Qwen-GGUF',
        revision,
        license: 'apache-2.0',
        files: [{ filename: 'Qwen-2B-Q4_K_M.gguf', sizeBytes: 1024 * 1024, sha256: digest }]
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('does not impose the former 24 GiB model-file ceiling', async () => {
    const revision = 'c'.repeat(40);
    const digest = 'd'.repeat(64);
    const sizeBytes = 30 * GIB;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === '/api/models/example/Large-GGUF') {
        return new Response(JSON.stringify({
          id: 'example/Large-GGUF',
          sha: revision,
          gated: false,
          cardData: { license: 'apache-2.0' },
          tags: ['gguf', 'license:apache-2.0']
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/models/example/Large-GGUF/tree/' + revision) {
        return new Response(JSON.stringify([{
          type: 'file',
          path: 'Large-Model-Q4_K_M.gguf',
          size: sizeBytes,
          lfs: { oid: 'sha256:' + digest, size: sizeBytes }
        }]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error('Unexpected Hugging Face URL: ' + url.href);
    });
    try {
      const repository = await listHuggingFaceGgufFiles('example/Large-GGUF');
      expect(repository.files).toMatchObject([{ filename: 'Large-Model-Q4_K_M.gguf', sizeBytes, sha256: digest }]);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('rejects repositories without a declared license before listing files', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
      id: 'example/Unlicensed-GGUF',
      sha: 'a'.repeat(40),
      gated: false,
      tags: ['gguf']
    }), { status: 200, headers: { 'content-type': 'application/json' } }));
    try {
      await expect(listHuggingFaceGgufFiles('example/Unlicensed-GGUF')).rejects.toThrow(/declared.*license/i);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('saves a public HTTPS OpenAI-compatible provider configuration without returning credentials', async () => {
    const previous = getLocalAiSettings();
    try {
      const settings = await updateLocalAiSettings({
        provider: 'openai',
        providerApiBaseUrl: 'https://openrouter.ai/api/v1',
        providerModel: 'meta-llama/llama-3.3-70b-instruct'
      });
      expect(settings).toMatchObject({
        provider: 'openai',
        providerApiBaseUrl: 'https://openrouter.ai/api/v1',
        providerModel: 'meta-llama/llama-3.3-70b-instruct',
        providerApiKeyConfigured: false
      });
      await expect(updateLocalAiSettings({ providerApiBaseUrl: 'http://127.0.0.1:8080/v1' })).rejects.toThrow(/public HTTPS/i);
    } finally {
      await updateLocalAiSettings(previous);
    }
  });

  it('does not use OpenAI environment credentials for a different provider endpoint', async () => {
    const previous = getLocalAiSettings();
    const previousKey = process.env.MAXER_OPENAI_API_KEY;
    const previousModel = process.env.MAXER_OPENAI_MODEL;
    process.env.MAXER_OPENAI_API_KEY = 'openai-environment-key';
    process.env.MAXER_OPENAI_MODEL = 'gpt-test';
    try {
      await updateLocalAiSettings({
        provider: 'openai',
        providerApiBaseUrl: 'https://openrouter.ai/api/v1',
        providerModel: 'vendor/model-name'
      });
      expect(getLocalAiProviderCredentials()).toMatchObject({
        apiKey: '',
        model: 'vendor/model-name',
        baseUrl: 'https://openrouter.ai/api/v1',
        compatibleApi: false,
        label: 'External API'
      });
    } finally {
      await updateLocalAiSettings(previous);
      if (previousKey === undefined) delete process.env.MAXER_OPENAI_API_KEY;
      else process.env.MAXER_OPENAI_API_KEY = previousKey;
      if (previousModel === undefined) delete process.env.MAXER_OPENAI_MODEL;
      else process.env.MAXER_OPENAI_MODEL = previousModel;
    }
  });

  it('only returns abliterated results after explicit discovery is enabled', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify([
      modelSearchResult('example/Qwen-GGUF', ['gguf']),
      modelSearchResult('example/Qwen-Unfiltered-GGUF', ['gguf'], 'A community unfiltered model')
    ]), { status: 200, headers: { 'content-type': 'application/json' } }));
    try {
      const page = await searchHuggingFaceModels('', true);
      expect(page.models.map((model) => model.id)).toEqual(['example/Qwen-Unfiltered-GGUF']);
      expect(page.models[0]?.abliterated).toBe(true);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it('requires and verifies an approved SHA-256 before accepting a custom runtime', async () => {
    const runtimePath = join(testDirectory!, 'custom-llama-server');
    writeFileSync(runtimePath, 'custom runtime executable');
    const checksum = createHash('sha256').update('custom runtime executable').digest('hex');

    await expect(updateLocalAiSettings({ runtimePath })).rejects.toThrow(/SHA-256/i);
    await expect(updateLocalAiSettings({ runtimePath, runtimeSha256: '0'.repeat(64) })).rejects.toThrow(/does not match/i);
    expect(await updateLocalAiSettings({ runtimePath, runtimeSha256: checksum })).toMatchObject({
      runtimePath,
      runtimeSha256: checksum
    });

    writeFileSync(runtimePath, 'changed executable');
    await expect(updateLocalAiSettings({ runtimePath, runtimeSha256: 'f'.repeat(64) })).rejects.toThrow(/does not match/i);
  });

  it('requires a matching SHA-256 approval for custom GGUF model files', async () => {
    const modelPath = join(testDirectory!, 'custom-model.gguf');
    const modelBytes = Buffer.alloc(1024 * 1024, 0x47);
    writeFileSync(modelPath, modelBytes);
    const checksum = createHash('sha256').update(modelBytes).digest('hex');

    await expect(updateLocalAiSettings({
      modelId: 'custom', customModelPath: modelPath, customModelSha256: ''
    })).rejects.toThrow(/GGUF SHA-256/i);
    await expect(updateLocalAiSettings({
      modelId: 'custom', customModelPath: modelPath, customModelSha256: '0'.repeat(64)
    })).rejects.toThrow(/does not match/i);
    expect(await updateLocalAiSettings({
      modelId: 'custom', customModelPath: modelPath, customModelSha256: checksum
    })).toMatchObject({ modelId: 'custom', customModelSha256: checksum });

    writeFileSync(modelPath, Buffer.alloc(1024 * 1024, 0x48));
    await expect(updateLocalAiSettings({ customModelPath: modelPath, customModelSha256: 'f'.repeat(64) })).rejects.toThrow(/does not match/i);
    await updateLocalAiSettings({
      modelId: 'qwen35-writing-4b',
      customModelPath: '',
      customModelName: '',
      customModelSha256: ''
    });
  });

  it('requires a useful query unless abliterated discovery is explicitly requested', async () => {
    await expect(searchHuggingFaceModels('')).rejects.toThrow('Enter at least two search characters');
  });
});

describe('local AI managed file cleanup', () => {
  it('requires the separate writing adapter before marking the specialist model ready', async () => {
    const root = join(getDataDirectory(), 'local-ai');
    const modelDirectory = join(root, 'models', 'qwen35-writing-4b');
    const runtimeDirectory = join(root, 'runtime');
    const modelPath = join(modelDirectory, 'Qwen3.5-4B-Q4_K_M.gguf');
    const adapterPath = join(modelDirectory, 'Qwen3.5-4B-Boollm-LoRA-F16.gguf');
    const runtimePath = join(runtimeDirectory, 'llama-server');
    mkdirSync(modelDirectory, { recursive: true });
    mkdirSync(runtimeDirectory, { recursive: true });
    writeFileSync(modelPath, 'base-model');
    writeFileSync(modelPath + '.sha256', createHash('sha256').update('base-model').digest('hex') + '\n');
    writeFileSync(adapterPath, 'writing-adapter');
    writeFileSync(adapterPath + '.sha256', createHash('sha256').update('writing-adapter').digest('hex') + '\n');
    writeFileSync(runtimePath, 'runtime');
    await updateLocalAiSettings({ provider: 'local', enabled: true, modelId: 'qwen35-writing-4b', runtimePath });

    expect(isLocalAiReady()).toBe(true);
    rmSync(adapterPath);
    expect(isLocalAiReady()).toBe(false);
    writeFileSync(adapterPath, 'writing-adapter');
    writeFileSync(adapterPath + '.sha256', createHash('sha256').update('writing-adapter').digest('hex') + '\n');
  });

  it('catalogues multiple model sizes with explicit quantization choices', () => {
    expect(getLocalAiModels().map((model) => model.id)).toEqual(expect.arrayContaining(['qwen35-general-0.8b', 'qwen35-general-2b', 'qwen35-general-4b', 'qwen35-general-9b', 'qwen35-general-27b']));
    expect(getLocalAiModels().find((model) => model.id === 'qwen35-general-27b')).toMatchObject({ minimumMemoryBytes: 48 * GIB, recommendedGpuMemoryBytes: 20 * GIB, quantization: 'Q4_K_M' });
  });

  it('persists reasoning, sampling, privacy, and discovery settings', async () => {
    expect(await updateLocalAiSettings({
      reasoningEffort: 'deep', maxOutputTokens: 8192, temperature: 0.35, topP: 0.85, repeatPenalty: 1.1,
      includeJobDescription: false, includeExperience: false, includeSkills: true, includeEducation: false,
      includeCertifications: true, includeProjects: false, includeVolunteerExperience: false,
      includeAwards: true, includeLanguages: false, allowResumeSummaryEditing: false,
      allowResumeExperienceEditing: true, allowResumeSkillsEditing: false, allowCoverLetterEditing: true,
      abliteratedSearchEnabled: true
    })).toMatchObject({
      reasoningEffort: 'deep', maxOutputTokens: 8192, temperature: 0.35, topP: 0.85, repeatPenalty: 1.1,
      includeJobDescription: false, includeExperience: false, includeSkills: true, includeEducation: false,
      includeCertifications: true, includeProjects: false, includeVolunteerExperience: false,
      includeAwards: true, includeLanguages: false, allowResumeSummaryEditing: false,
      allowResumeExperienceEditing: true, allowResumeSkillsEditing: false, allowCoverLetterEditing: true,
      abliteratedSearchEnabled: true
    });
  });

  it('uses the catalogued combined writing-model size as its download estimate', () => {
    const writing = getLocalAiModels().find((item) => item.id === 'qwen35-writing-4b');
    expect(writing?.adapterFilename).toBe('Qwen3.5-4B-Boollm-LoRA-F16.gguf');
    expect(writing).toBeDefined();
    expect(getLocalAiModelDownloadBytes(writing!)).toBe(writing!.sizeBytes);
  });

  it('catalogues the writing model as a base model and separate adapter', () => {
    const model = getLocalAiModels().find((item) => item.id === 'qwen35-writing-4b');
    expect(model).toMatchObject({
      filename: 'Qwen3.5-4B-Q4_K_M.gguf',
      adapterFilename: 'Qwen3.5-4B-Boollm-LoRA-F16.gguf',
      license: 'Apache-2.0'
    });
  });

  it('removes downloaded models and runtime without deleting a custom model', async () => {
    const root = join(getDataDirectory(), 'local-ai');
    const modelDirectory = join(root, 'models', 'qwen35-writing-4b');
    const runtimeDirectory = join(root, 'runtime', 'linux', 'x64');
    const customModel = join(testDirectory!, 'my-custom-model.gguf');
    const runtime = join(runtimeDirectory, 'llama-server');
    mkdirSync(modelDirectory, { recursive: true });
    mkdirSync(runtimeDirectory, { recursive: true });
    writeFileSync(join(modelDirectory, 'Qwen3.5-4B-Q4_K_M.gguf'), 'managed-model');
    writeFileSync(join(modelDirectory, 'Qwen3.5-4B-Boollm-LoRA-F16.gguf'), 'managed-adapter');
    writeFileSync(runtime, 'managed-runtime');
    const customModelBytes = Buffer.alloc(1024 * 1024);
    writeFileSync(customModel, customModelBytes);

    await updateLocalAiSettings({
      provider: 'local',
      enabled: true,
      customModelPath: customModel,
      customModelSha256: createHash('sha256').update(customModelBytes).digest('hex'),
      runtimePath: runtime
    });

    removeManagedLocalAiFiles();

    expect(existsSync(modelDirectory)).toBe(false);
    expect(existsSync(join(root, 'runtime'))).toBe(false);
    expect(existsSync(customModel)).toBe(true);
  });
});

describe('existing recommendation embedding discovery', () => {
  it('continues to use an existing Nomic GGUF from a configured model directory', async () => {
    const previous = process.env.MAXER_LOCAL_MODELS_DIR;
    const root = join(getDataDirectory(), 'external-models');
    const modelPath = join(root, 'nomic-embed-text-v1.5.Q4_K_M.gguf');
    mkdirSync(root, { recursive: true });
    const bytes = Buffer.alloc(1024 * 1024);
    bytes.write('GGUF', 0, 'ascii');
    writeFileSync(modelPath, bytes);
    process.env.MAXER_LOCAL_MODELS_DIR = root;
    try {
      expect(getRecommendationEmbeddingModelPath()).toBe(modelPath);
      await expect(assertRecommendationEmbeddingModelIntegrity(modelPath)).resolves.toBeUndefined();
      expect(existsSync(modelPath + '.sha256')).toBe(false);
    } finally {
      if (previous === undefined) delete process.env.MAXER_LOCAL_MODELS_DIR;
      else process.env.MAXER_LOCAL_MODELS_DIR = previous;
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('Hugging Face GGUF integrity metadata', () => {
  it('resolves Xet-backed model SHA-256 from the pinned file response headers', async () => {
    const model = getLocalAiModels().find((item) => item.id === 'qwen35-general-0.8b')!;
    const revision = 'a'.repeat(40);
    const bytes = Buffer.alloc(1024 * 1024);
    bytes.write('GGUF', 0, 'ascii');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const size = String(bytes.length);
    let headRequests = 0;
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const url = new URL(requestUrl);
      if (url.pathname === '/api/models/' + model.repository) {
        return new Response(JSON.stringify({
          sha: revision,
          cardData: { license: 'apache-2.0' },
          tags: ['gguf', 'license:apache-2.0'],
          siblings: [{ rfilename: model.filename }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/models/' + model.repository + '/tree/' + revision) {
        return new Response(JSON.stringify([
          { type: 'file', path: model.filename, size: 128 }
        ]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (init?.method === 'HEAD') {
        headRequests += 1;
        assert.equal(init.redirect, 'manual');
        return new Response(null, {
          status: 302,
          headers: { 'x-linked-etag': '"' + sha256 + '"', 'x-linked-size': size }
        });
      }
      if (url.pathname.includes('/resolve/' + revision + '/')) {
        const response = new Response(bytes, {
          status: 200,
          headers: { 'content-length': size, 'content-type': 'application/octet-stream' }
        });
        Object.defineProperty(response, 'url', { value: requestUrl });
        return response;
      }
      throw new Error('Unexpected Hugging Face request: ' + requestUrl);
    });
    try {
      await startLocalAiInstall('model', model.id);
      await vi.waitFor(() => expect(getLocalAiInstallState()?.status).toBe('completed'), { timeout: 5000 });
      expect(headRequests).toBe(1);
      const installedPath = join(getDataDirectory(), 'local-ai', 'models', model.id, model.filename);
      expect(existsSync(installedPath)).toBe(true);
      const installedBytes = await import('node:fs/promises').then((fs) => fs.readFile(installedPath));
      expect(createHash('sha256').update(installedBytes).digest('hex')).toBe(sha256);
      const sidecar = await import('node:fs/promises').then((fs) => fs.readFile(installedPath + '.sha256', 'utf8'));
      expect(sidecar.trim()).toBe(sha256);
      await expect(assertLocalAiManagedModelIntegrity(installedPath)).resolves.toBeUndefined();
      const tampered = Buffer.from(installedBytes);
      tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
      writeFileSync(installedPath, tampered);
      await expect(assertLocalAiManagedModelIntegrity(installedPath)).rejects.toThrow(/approved SHA-256/);
    } finally {
      fetchMock.mockRestore();
      removeManagedLocalAiFiles();
    }
  });

  it('downloads a community model without RAM or runtime approval and leaves it disabled', async () => {
    const repository = 'example/Community-Model-GGUF';
    const filename = 'community-model.Q4_K_M.gguf';
    const revision = 'e'.repeat(40);
    const bytes = Buffer.alloc(1024 * 1024);
    bytes.write('GGUF', 0, 'ascii');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const previousSettings = getLocalAiSettings();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const url = new URL(requestUrl);
      if (url.pathname === '/api/models/' + repository) {
        return new Response(JSON.stringify({
          id: repository,
          sha: revision,
          gated: false,
          cardData: { license: 'apache-2.0' },
          tags: ['gguf', 'license:apache-2.0']
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/models/' + repository + '/tree/' + revision) {
        return new Response(JSON.stringify([{
          type: 'file',
          path: filename,
          size: bytes.length,
          lfs: { oid: 'sha256:' + sha256, size: bytes.length }
        }]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname.includes('/resolve/' + revision + '/')) {
        const response = new Response(bytes, {
          status: 200,
          headers: { 'content-length': String(bytes.length), 'content-type': 'application/octet-stream' }
        });
        Object.defineProperty(response, 'url', { value: requestUrl });
        return response;
      }
      throw new Error('Unexpected Hugging Face request: ' + requestUrl);
    });
    try {
      const install = await startCommunityModelInstall({
        repository,
        revision,
        filename,
        sizeBytes: bytes.length,
        sha256,
        license: 'apache-2.0',
        licenseAccepted: true
      });
      expect(install.kind).toBe('community-model');
      await vi.waitFor(() => expect(getLocalAiInstallState()?.status).toBe('completed'), { timeout: 5000 });
      expect(getLocalAiSettings()).toMatchObject({
        provider: 'local',
        enabled: false,
        modelId: 'custom',
        customModelName: expect.stringContaining('Community-Model-GGUF')
      });
      expect(fetchMock.mock.calls.every(([input]) => {
        const requestUrl = input instanceof Request ? input.url : String(input);
        return new URL(requestUrl).hostname === 'huggingface.co';
      })).toBe(true);
      expect(getLocalAiInstallState()?.message).toMatch(/remains disabled/i);
    } finally {
      fetchMock.mockRestore();
      await updateLocalAiSettings(previousSettings);
      rmSync(join(getDataDirectory(), 'local-ai', 'models', 'community', 'example-community-model-gguf'), { recursive: true, force: true });
    }
  });

  it('downloads the Nomic job-matching model without hardware or runtime approval', async () => {
    const repository = 'nomic-ai/nomic-embed-text-v1.5-GGUF';
    const filename = 'nomic-embed-text-v1.5.Q4_K_M.gguf';
    const revision = 'c'.repeat(40);
    const bytes = Buffer.alloc(1024 * 1024);
    bytes.write('GGUF', 0, 'ascii');
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    const previousSettings = getLocalAiSettings();
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const url = new URL(requestUrl);
      if (url.pathname === '/api/models/' + repository) {
        return new Response(JSON.stringify({
          sha: revision,
          cardData: { license: 'apache-2.0' },
          tags: ['gguf', 'license:apache-2.0'],
          siblings: [{ rfilename: filename }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/models/' + repository + '/tree/' + revision) {
        return new Response(JSON.stringify([{
          type: 'file', path: filename, size: bytes.length,
          lfs: { oid: sha256, size: bytes.length }
        }]), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname.includes('/resolve/' + revision + '/')) {
        const response = new Response(bytes, {
          status: 200,
          headers: { 'content-length': String(bytes.length), 'content-type': 'application/octet-stream' }
        });
        Object.defineProperty(response, 'url', { value: requestUrl });
        return response;
      }
      throw new Error('Unexpected Nomic repository request: ' + requestUrl);
    });
    try {
      await startLocalAiInstall('embedding-model');
      await vi.waitFor(() => expect(getLocalAiInstallState()?.status).toBe('completed'), { timeout: 5000 });
      const installedPath = getRecommendationEmbeddingModelPath()!;
      expect(installedPath).toContain('/local-ai/models/recommendation-embeddings/');
      expect(existsSync(installedPath)).toBe(true);
      const sidecar = await import('node:fs/promises').then((fs) => fs.readFile(installedPath + '.sha256', 'utf8'));
      expect(sidecar.trim()).toBe(sha256);
      await expect(assertLocalAiManagedModelIntegrity(installedPath)).resolves.toBeUndefined();
      expect(getLocalAiInstallState()?.message).toMatch(/remains inactive/i);
      expect(fetchMock.mock.calls.every(([input]) => {
        const requestUrl = input instanceof Request ? input.url : String(input);
        return new URL(requestUrl).hostname === 'huggingface.co';
      })).toBe(true);
      writeFileSync(installedPath, Buffer.alloc(bytes.length, 0x41));
      await expect(assertLocalAiManagedModelIntegrity(installedPath)).rejects.toThrow(/approved SHA-256/);
    } finally {
      fetchMock.mockRestore();
      await updateLocalAiSettings(previousSettings);
      removeManagedLocalAiFiles();
    }
  });
  it('rejects malformed Xet checksum metadata instead of skipping verification', async () => {
    const model = getLocalAiModels().find((item) => item.id === 'qwen35-general-0.8b')!;
    const revision = 'b'.repeat(40);
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const requestUrl = input instanceof Request ? input.url : String(input);
      const url = new URL(requestUrl);
      if (url.pathname === '/api/models/' + model.repository) {
        return new Response(JSON.stringify({
          sha: revision,
          cardData: { license: 'apache-2.0' },
          tags: ['gguf', 'license:apache-2.0']
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (url.pathname === '/api/models/' + model.repository + '/tree/' + revision) {
        return new Response(JSON.stringify([{ type: 'file', path: model.filename, size: 1024 * 1024 }]), {
          status: 200, headers: { 'content-type': 'application/json' }
        });
      }
      if (init?.method === 'HEAD') {
        return new Response(null, { status: 302, headers: { 'x-linked-etag': 'not-a-sha256', 'x-linked-size': String(1024 * 1024) } });
      }
      throw new Error('The model should be rejected before downloading.');
    });
    try {
      await startLocalAiInstall('model', model.id);
      await vi.waitFor(() => expect(getLocalAiInstallState()?.status).toBe('failed'), { timeout: 5000 });
      expect(getLocalAiInstallState()?.error).toContain('no verifiable SHA-256 metadata');
    } finally {
      fetchMock.mockRestore();
      removeManagedLocalAiFiles();
    }
  });
});


describe('local AI managed storage root safety', () => {
  it('refuses cleanup when the local-ai root itself is a symlink', () => {
    const previousSymlinkTestDataDirectory = process.env.MAXER_DATA_DIR;
    const isolatedDataDirectory = join(testDirectory!, 'symlink-root-data');
    const outsideDirectory = join(testDirectory!, 'outside-local-ai');
    const root = join(isolatedDataDirectory, 'local-ai');
    const marker = join(outsideDirectory, 'models', 'keep-me.gguf');
    mkdirSync(join(outsideDirectory, 'models'), { recursive: true });
    mkdirSync(join(outsideDirectory, 'runtime'), { recursive: true });
    writeFileSync(marker, 'external model data');
    mkdirSync(isolatedDataDirectory, { recursive: true });
    symlinkSync(outsideDirectory, root, 'dir');
    process.env.MAXER_DATA_DIR = isolatedDataDirectory;

    try {
      expect(() => removeManagedLocalAiFiles()).toThrow(/unexpected local AI storage path/i);
      expect(existsSync(marker)).toBe(true);
    } finally {
      unlinkSync(root);
      if (previousSymlinkTestDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
      else process.env.MAXER_DATA_DIR = previousSymlinkTestDataDirectory;
      rmSync(outsideDirectory, { recursive: true, force: true });
    }
  });
});
