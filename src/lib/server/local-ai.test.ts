import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getDatabase, getDataDirectory } from './db/index.js';
import { getLocalAiModels, getLocalAiSettings, isLocalAiReady, recommendLocalAiModel, removeManagedLocalAiFiles, updateLocalAiSettings } from './local-ai.js';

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

describe('local AI first-run defaults', () => {
  it('starts in the lowest-memory profile before the user changes settings', () => {
    expect(getLocalAiSettings()).toMatchObject({
      enabled: false,
      performanceMode: 'low-memory',
      contextTokens: 4096,
      searchEnabled: false,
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
    gpu: gpuMemory === null ? [] : [{ name: 'Test GPU', vendor: 'nvidia' as const, memoryBytes: gpuMemory, backend: 'cuda' as const }]
  });

  it('recommends the resume-tailoring fine-tune for capable CPU-only systems', () => {
    expect(recommendLocalAiModel(hardware(32 * GIB, 16 * GIB)).id).toBe('apex-resume-qwen25-3b');
  });

  it('chooses the high-capability model only when system and dedicated graphics memory allow it', () => {
    expect(recommendLocalAiModel(hardware(32 * GIB, 16 * GIB, 8 * GIB)).id).toBe('qwen35-general-9b');
    expect(recommendLocalAiModel(hardware(64 * GIB, 24 * GIB)).id).toBe('qwen35-general-9b');
  });

  it('uses the writing model when a discrete GPU and host memory budget can support it', () => {
    expect(recommendLocalAiModel(hardware(32 * GIB, 16 * GIB, 6 * GIB)).id).toBe('qwen35-writing-4b');
  });

  it('does not recommend a model that fits VRAM but exceeds available host memory', () => {
    expect(recommendLocalAiModel(hardware(8 * GIB, 3 * GIB, 8 * GIB)).id).toBe('qwen35-general-0.8b');
  });

  it('falls back to smaller models when system memory or CPU capacity is constrained', () => {
    expect(recommendLocalAiModel(hardware(8 * GIB, 4 * GIB)).id).toBe('qwen35-general-2b');
    expect(recommendLocalAiModel(hardware(4 * GIB, 1 * GIB)).id).toBe('qwen35-general-0.8b');
    expect(recommendLocalAiModel({ ...hardware(32 * GIB, 16 * GIB), cpuThreads: 2 }).id).toBe('qwen35-general-2b');
  });
});

describe('local AI managed file cleanup', () => {
  it('requires the separate writing adapter before marking the specialist model ready', () => {
    const root = join(getDataDirectory(), 'local-ai');
    const modelDirectory = join(root, 'models', 'qwen35-writing-4b');
    const runtimeDirectory = join(root, 'runtime');
    const modelPath = join(modelDirectory, 'Qwen3.5-4B-Q4_K_M.gguf');
    const adapterPath = join(modelDirectory, 'Qwen3.5-4B-Boollm-LoRA-F16.gguf');
    const runtimePath = join(runtimeDirectory, 'llama-server');
    mkdirSync(modelDirectory, { recursive: true });
    mkdirSync(runtimeDirectory, { recursive: true });
    writeFileSync(modelPath, 'base-model');
    writeFileSync(adapterPath, 'writing-adapter');
    writeFileSync(runtimePath, 'runtime');
    updateLocalAiSettings({ provider: 'local', enabled: true, modelId: 'qwen35-writing-4b', runtimePath });

    expect(isLocalAiReady()).toBe(true);
    rmSync(adapterPath);
    expect(isLocalAiReady()).toBe(false);
    writeFileSync(adapterPath, 'writing-adapter');
  });

  it('catalogues the writing model as a base model and separate adapter', () => {
    const model = getLocalAiModels().find((item) => item.id === 'qwen35-writing-4b');
    expect(model).toMatchObject({
      filename: 'Qwen3.5-4B-Q4_K_M.gguf',
      adapterFilename: 'Qwen3.5-4B-Boollm-LoRA-F16.gguf',
      license: 'Apache-2.0'
    });
  });

  it('removes downloaded models and runtime without deleting a custom model', () => {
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
    writeFileSync(customModel, Buffer.alloc(1024 * 1024));

    updateLocalAiSettings({
      provider: 'local',
      enabled: true,
      customModelPath: customModel,
      runtimePath: runtime
    });

    removeManagedLocalAiFiles();

    expect(existsSync(modelDirectory)).toBe(false);
    expect(existsSync(join(root, 'runtime'))).toBe(false);
    expect(existsSync(customModel)).toBe(true);
  });
});
