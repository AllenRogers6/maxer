import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { GET, POST } from './+server.js';
import { DELETE, PATCH } from './[id]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function request(method: string, ownerId: number | null, body?: unknown, id = 'board-id'): never {
  return {
    locals: { ownerId },
    params: { id },
    request: new Request('http://127.0.0.1/api/custom-boards', {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-custom-boards-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('custom job board API', () => {
  it('requires authentication', async () => {
    expect((await POST(request('POST', null, { displayName: 'Custom', url: 'https://careers.example.com' }))).status).toBe(401);
    expect((await GET(request('GET', null))).status).toBe(401);
  });

  it('saves user boards, detects platforms, and lists them', async () => {
    const created = await POST(request('POST', 1, { displayName: 'Acme Careers', url: 'https://careers.acme.com/jobs' }));
    expect(created.status).toBe(201);
    const payload = await created.json();
    expect(payload.board).toMatchObject({ displayName: 'Acme Careers', platformId: 'custom', platformName: 'Employer-hosted application', enabled: true });
    const listed = await GET(request('GET', 1));
    expect((await listed.json()).boards).toHaveLength(1);
  });

  it('rejects unsafe and duplicate board destinations', async () => {
    const rejected = await Promise.all(
      ['http://careers.example.com', 'https://localhost', 'https://10.0.0.1/jobs']
        .map((url) => POST(request('POST', 1, { displayName: 'Unsafe', url })))
    );
    for (const response of rejected) expect(response.status).toBe(400);
    expect((await POST(request('POST', 1, { displayName: 'Duplicate', url: 'https://careers.acme.com/jobs' }))).status).toBe(400);
  });

  it('allows owners to disable and remove a board', async () => {
    const row = getDatabase().sqlite.prepare('SELECT id FROM custom_boards LIMIT 1').get() as { id: string };
    const patch = await PATCH(request('PATCH', 1, { enabled: false }, row.id));
    expect(patch.status).toBe(200);
    expect((getDatabase().sqlite.prepare('SELECT enabled FROM custom_boards WHERE id = ?').get(row.id) as { enabled: number }).enabled).toBe(0);
    expect((await DELETE(request('DELETE', 1, undefined, row.id))).status).toBe(200);
  });
});
