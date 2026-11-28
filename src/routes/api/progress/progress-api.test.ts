import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDatabase } from '#lib/server/db/index.js';
import { GET as getProgress, PUT as updateProgress } from './+server.js';
import { PUT as updateCosmetics } from './cosmetics/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const goals = [
  { period: 'weekly', metric: 'applications', target: 4 },
  { period: 'weekly', metric: 'saved_jobs', target: 6 },
  { period: 'weekly', metric: 'documents_created', target: 2 },
  { period: 'monthly', metric: 'applications', target: 16 },
  { period: 'monthly', metric: 'saved_jobs', target: 24 },
  { period: 'monthly', metric: 'documents_created', target: 8 },
  { period: 'yearly', metric: 'applications', target: 160 },
  { period: 'yearly', metric: 'saved_jobs', target: 240 },
  { period: 'yearly', metric: 'documents_created', target: 48 }
];

function event(method: string, path: string, ownerId: number | null, body?: unknown): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId },
    url,
    request: new Request(url, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-progress-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('progress configuration API', () => {
  it('requires an authenticated owner for progress and cosmetic changes', async () => {
    expect((await getProgress(event('GET', '/api/progress', null))).status).toBe(401);
    expect((await updateProgress(event('PUT', '/api/progress', null, {}))).status).toBe(401);
    expect((await updateCosmetics(event('PUT', '/api/progress/cosmetics', null, { titleId: null, frameId: 'standard' }))).status).toBe(401);
  });

  it('rejects incomplete goals, duplicates, invalid reminder times, and unknown cosmetic selections', async () => {
    const incomplete = await updateProgress(event('PUT', '/api/progress', 1, {
      goals: goals.slice(0, 8),
      reminders: { enabled: false, frequency: 'weekly', time: '18:00', timezone: 'America/Chicago' }
    }));
    expect(incomplete.status).toBe(400);

    const duplicate = [...goals.slice(0, 8), { ...goals[0]!, target: 9 }];
    const duplicated = await updateProgress(event('PUT', '/api/progress', 1, {
      goals: duplicate,
      reminders: { enabled: false, frequency: 'weekly', time: '18:00', timezone: 'America/Chicago' }
    }));
    expect(duplicated.status).toBe(400);

    const invalidTime = await updateProgress(event('PUT', '/api/progress', 1, {
      goals,
      reminders: { enabled: true, frequency: 'daily', time: '25:99', timezone: 'Not/A_Timezone' }
    }));
    expect(invalidTime.status).toBe(400);

    expect((await updateCosmetics(event('PUT', '/api/progress/cosmetics', 1, {
      titleId: 'not-an-unlocked-title', frameId: 'standard'
    }))).status).toBe(400);
    expect((await updateCosmetics(event('PUT', '/api/progress/cosmetics', 1, {
      titleId: null, frameId: 'unknown-frame'
    }))).status).toBe(400);
  });

  it('persists all nine goal settings and reminder preferences and returns the same snapshot', async () => {
    const response = await updateProgress(event('PUT', '/api/progress', 1, {
      goals,
      reminders: { enabled: true, frequency: 'weekly', time: '18:35', timezone: 'America/Chicago' }
    }));
    expect(response.status).toBe(200);
    const updated = await response.json();
    expect(updated.progress.goals).toEqual(expect.arrayContaining([
      expect.objectContaining({ period: 'weekly', metric: 'applications', target: 4 }),
      expect.objectContaining({ period: 'monthly', metric: 'saved_jobs', target: 24 }),
      expect.objectContaining({ period: 'yearly', metric: 'documents_created', target: 48 })
    ]));
    expect(updated.progress.reminders).toEqual({
      enabled: true, frequency: 'weekly', time: '18:35', timezone: 'America/Chicago'
    });

    const reread = await getProgress(event('GET', '/api/progress', 1));
    expect((await reread.json()).progress).toMatchObject({
      reminders: { enabled: true, frequency: 'weekly', time: '18:35', timezone: 'America/Chicago' }
    });
  });
});