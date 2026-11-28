import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { getLocalAiSettings, updateLocalAiSettings } from '#lib/server/local-ai.js';
import { PATCH } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
let originalSettings: ReturnType<typeof getLocalAiSettings>;

function event(ownerId: number | null, body: unknown): never {
  return {
    locals: { ownerId },
    request: new Request('http://127.0.0.1/api/local-ai', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-local-ai-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
  originalSettings = getLocalAiSettings();
});

afterEach(async () => {
  await updateLocalAiSettings(originalSettings);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('local AI settings API', () => {
  it('requires an authenticated owner and rejects empty or malformed updates', async () => {
    expect((await PATCH(event(null, { temperature: 0.2 }))).status).toBe(401);
    expect((await PATCH(event(1, {}))).status).toBe(400);
    expect((await PATCH(event(1, { temperature: 1.01 }))).status).toBe(400);
    expect((await PATCH(event(1, { contextTokens: 6000 }))).status).toBe(400);
    expect((await PATCH(event(1, { runtimeSha256: 'not-a-digest' }))).status).toBe(400);
    expect((await PATCH(event(1, { unexpectedSetting: true }))).status).toBe(400);
  });

  it('updates selected settings without resetting unrelated local AI preferences', async () => {
    const before = getLocalAiSettings();
    const response = await PATCH(event(1, {
      temperature: 0.2,
      reasoningEffort: 'deep',
      includeSkills: false,
      includeProjects: false,
      maxOutputTokens: 8192
    }));
    expect(response.status).toBe(200);
    const saved = getLocalAiSettings();
    expect(saved).toMatchObject({
      temperature: 0.2,
      reasoningEffort: 'deep',
      includeSkills: false,
      includeProjects: false,
      maxOutputTokens: 8192,
      provider: before.provider,
      modelId: before.modelId,
      searchEndpoint: before.searchEndpoint,
      searchEnabled: before.searchEnabled
    });
  });

  it('accepts boundary values while rejecting path and hash values with invalid shapes', async () => {
    const response = await PATCH(event(1, {
      temperature: 0,
      topP: 0.1,
      repeatPenalty: 1,
      maxMemoryPercent: 90,
      threads: 64,
      gpuLayers: 999,
      contextTokens: 32768,
      maxOutputTokens: 12000,
      customModelSha256: '',
      runtimeSha256: ''
    }));
    expect(response.status).toBe(200);
    expect(getLocalAiSettings()).toMatchObject({
      temperature: 0,
      topP: 0.1,
      repeatPenalty: 1,
      maxMemoryPercent: 90,
      threads: 64,
      gpuLayers: 999,
      contextTokens: 32768,
      maxOutputTokens: 12000
    });
  });

  it('does not persist a partially valid update when any field fails schema validation', async () => {
    const before = getLocalAiSettings();
    const response = await PATCH(event(1, {
      temperature: 0.1,
      includeSkills: false,
      maxOutputTokens: 3333
    }));
    expect(response.status).toBe(400);
    expect(getLocalAiSettings()).toEqual(before);
  });
});
