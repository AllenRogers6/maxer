import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDatabase } from '#lib/server/db/index.js';
import { GET as listCoverLetters } from './cover-letters/+server.js';
import { GET as getCoverLetter } from './cover-letters/[id]/+server.js';
import { GET as listTailorings, POST as createTailoring } from './resume-tailorings/+server.js';
import { GET as getTailoring } from './resume-tailorings/[id]/+server.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(ownerId: number | null, id = '', body?: unknown): never {
  return {
    locals: { ownerId },
    params: { id },
    request: new Request('http://127.0.0.1/api/test', {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-cli-document-library-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('cover letter and resume tailoring library APIs', () => {
  it('requires an owner session to list cover letters and tailorings', async () => {
    expect((await listCoverLetters(event(null))).status).toBe(401);
    expect((await listTailorings(event(null))).status).toBe(401);
  });

  it('returns private empty library collections for an authenticated owner', async () => {
    const letters = await listCoverLetters(event(1));
    expect(letters.status).toBe(200);
    expect(letters.headers.get('cache-control')).toBe('private, no-store');
    expect((await letters.json()).coverLetters).toEqual([]);

    const tailorings = await listTailorings(event(1));
    expect(tailorings.status).toBe(200);
    expect(tailorings.headers.get('cache-control')).toBe('private, no-store');
    expect((await tailorings.json()).tailorings).toEqual([]);
  });

  it('returns not-found for unknown private document IDs and validates creation input', async () => {
    const missingLetter = await getCoverLetter(event(1, '00000000-0000-4000-8000-000000000001'));
    expect(missingLetter.status).toBe(404);
    const missingTailoring = await getTailoring(event(1, '00000000-0000-4000-8000-000000000001'));
    expect(missingTailoring.status).toBe(404);

    const invalid = await createTailoring(event(1, '', { jobId: 'not-a-uuid' }));
    expect(invalid.status).toBe(400);
  });
});
