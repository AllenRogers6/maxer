import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { GET as listAchievements, POST as createAchievement } from './+server.js';
import { DELETE as removeAchievement, PUT as updateAchievement } from './[id]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, ownerId: number | null, body?: unknown, id = 'achievement-id'): never {
  return {
    locals: { ownerId },
    params: { id },
    request: new Request('http://127.0.0.1/api/achievements' + (method === 'GET' || method === 'POST' ? '' : '/' + id), {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) })
    })
  } as never;
}

function validAchievement(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Improved a team workflow',
    category: 'work',
    context: 'A recurring handoff issue slowed down a small team.',
    action: 'Documented the handoff steps and introduced a shared checklist.',
    result: 'Team members had a consistent process and fewer missed steps.',
    impact: 'Reduced avoidable rework.',
    skills: ['Process improvement', 'Documentation'],
    evidenceNotes: 'Supported by the updated process guide.',
    evidenceUrl: 'https://example.test/process-guide',
    status: 'reviewed',
    ...overrides
  };
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-achievements-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase().sqlite.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)')
    .run('achievements-api-owner', new Date().toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('achievements API', () => {
  it('requires authentication for listing and every mutation', async () => {
    expect((await listAchievements(event('GET', null))).status).toBe(401);
    expect((await createAchievement(event('POST', null, validAchievement()))).status).toBe(401);
    expect((await updateAchievement(event('PUT', null, validAchievement()))).status).toBe(401);
    expect((await removeAchievement(event('DELETE', null))).status).toBe(401);
  });

  it('creates, lists, updates, and deletes owner-scoped achievements', async () => {
    const createdResponse = await createAchievement(event('POST', 1, validAchievement()));
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).achievement as { id: string; title: string };
    expect(created.title).toBe('Improved a team workflow');

    const listedResponse = await listAchievements(event('GET', 1));
    expect(listedResponse.status).toBe(200);
    const listed = (await listedResponse.json()).achievements as Array<{ id: string }>;
    expect(listed.some((item) => item.id === created.id)).toBe(true);

    const updatedResponse = await updateAchievement(event('PUT', 1, validAchievement({
      title: 'Standardized team handoffs',
      status: 'draft'
    }), created.id));
    expect(updatedResponse.status).toBe(200);
    expect((await updatedResponse.json()).achievement).toMatchObject({
      id: created.id,
      title: 'Standardized team handoffs',
      status: 'draft'
    });

    expect((await updateAchievement(event('PUT', 2, validAchievement(), created.id))).status).toBe(404);
    expect((await removeAchievement(event('DELETE', 2, undefined, created.id))).status).toBe(404);
    expect((await removeAchievement(event('DELETE', 1, undefined, created.id))).status).toBe(200);

    const afterDelete = await listAchievements(event('GET', 1));
    const remaining = (await afterDelete.json()).achievements as Array<{ id: string }>;
    expect(remaining.some((item) => item.id === created.id)).toBe(false);
  });

  it('rejects invalid payloads and unsafe evidence URLs', async () => {
    expect((await createAchievement(event('POST', 1, validAchievement({ title: ' ' })))).status).toBe(400);
    expect((await createAchievement(event('POST', 1, validAchievement({
      evidenceUrl: 'javascript:alert(1)'
    })))).status).toBe(400);
  });
});
