import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { DELETE, GET, PATCH, POST } from './[id]/browser-assistance/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
const applicationId = '00000000-0000-4000-8000-000000000077';

function event(method: string, ownerId: number | null, body?: unknown): never {
  return {
    locals: { ownerId },
    params: { id: applicationId },
    request: new Request('http://127.0.0.1/api/applications/' + applicationId + '/browser-assistance', {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-browser-assistance-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application browser assistance API failure handling', () => {
  it('requires owner authentication for every operation', async () => {
    expect((await GET(event('GET', null))).status).toBe(401);
    expect((await POST(event('POST', null, {}))).status).toBe(401);
    expect((await PATCH(event('PATCH', null, { action: 'pause' }))).status).toBe(401);
    expect((await DELETE(event('DELETE', null))).status).toBe(401);
  });

  it('rejects malformed startup and session-action payloads before starting a browser', async () => {
    const malformed = {
      locals: { ownerId: 1 },
      params: { id: applicationId },
      request: new Request('http://127.0.0.1/api/applications/' + applicationId + '/browser-assistance', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{'
      })
    } as never;
    expect((await POST(malformed)).status).toBe(400);
    expect((await POST(event('POST', 1, { accountId: 'not-a-uuid', unexpected: true }))).status).toBe(400);
    expect((await PATCH(event('PATCH', 1, { action: 'stop' }))).status).toBe(400);
  });

  it('returns a typed manual-handoff error when no supported employer application exists', async () => {
    const response = await POST(event('POST', 1, { accountId: null }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      code: expect.any(String),
      error: expect.stringMatching(/direct employer application page/i)
    });
  });

  it('reports an absent session without launching a browser and makes stop idempotent', async () => {
    const inspected = await GET(event('GET', 1));
    expect(inspected.status).toBe(200);
    expect(await inspected.json()).toEqual({ session: null });

    const stopped = await DELETE(event('DELETE', 1));
    expect(stopped.status).toBe(200);
    expect(await stopped.json()).toEqual({ stopped: false });
  });
});
