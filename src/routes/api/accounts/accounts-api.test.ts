import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { GET, POST } from './+server.js';
import { DELETE, PATCH } from './[id]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function request(method: string, ownerId: number | null, body?: unknown, id = 'account-id'): never {
  return {
    locals: { ownerId },
    params: { id },
    request: new Request('http://127.0.0.1/api/accounts', {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-accounts-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('connected account API', () => {
  it('requires authentication for every operation', async () => {
    expect((await GET(request('GET', null))).status).toBe(401);
    expect((await POST(request('POST', null, { platformId: 'indeed', displayName: 'Personal' }))).status).toBe(401);
    expect((await PATCH(request('PATCH', null, { status: 'connected' }))).status).toBe(401);
    expect((await DELETE(request('DELETE', null))).status).toBe(401);
  });

  it('creates and lists accounts associated with supported platform records', async () => {
    const created = await POST(request('POST', 1, {
      platformId: 'indeed',
      displayName: 'Personal Indeed',
      loginIdentifier: 'candidate@example.com'
    }));
    expect(created.status).toBe(201);
    expect((await created.json()).account).toMatchObject({
      platformId: 'indeed',
      platformName: 'Indeed',
      displayName: 'Personal Indeed',
      loginIdentifier: 'candidate@example.com',
      status: 'not_connected'
    });
    const listed = await GET(request('GET', 1));
    expect((await listed.json()).accounts).toHaveLength(1);
  });

  it('rejects unsupported platforms and invalid account data', async () => {
    expect((await POST(request('POST', 1, { platformId: 'unknown-platform', displayName: 'Invalid' }))).status).toBe(400);
    expect((await POST(request('POST', 1, { platformId: 'indeed', displayName: '' }))).status).toBe(400);
    expect((await PATCH(request('PATCH', 1, {}))).status).toBe(400);
  });

  it('allows editing account details, platform, and status', async () => {
    const row = getDatabase().sqlite.prepare('SELECT id FROM connected_accounts LIMIT 1').get() as { id: string };
    const response = await PATCH(request('PATCH', 1, {
      platformId: 'linkedin',
      displayName: 'Updated LinkedIn',
      loginIdentifier: 'updated@example.com',
      notes: 'Personal account',
      status: 'connected'
    }, row.id));
    expect(response.status).toBe(200);
    expect((await response.json()).account).toMatchObject({
      platformId: 'linkedin',
      platformName: 'LinkedIn Jobs',
      displayName: 'Updated LinkedIn',
      loginIdentifier: 'updated@example.com',
      notes: 'Personal account',
      status: 'connected'
    });
  });

  it('allows status-only updates and permanent deletion', async () => {
    const row = getDatabase().sqlite.prepare('SELECT id FROM connected_accounts LIMIT 1').get() as { id: string };
    const updated = await PATCH(request('PATCH', 1, { status: 'disabled' }, row.id));
    expect((await updated.json()).account.status).toBe('disabled');
    expect((await DELETE(request('DELETE', 1, undefined, row.id))).status).toBe(200);
    expect((await DELETE(request('DELETE', 1, undefined, row.id))).status).toBe(404);
    const listed = await GET(request('GET', 1));
    expect((await listed.json()).accounts).toHaveLength(0);
  });
});
