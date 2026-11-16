import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { POST } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function request(ownerId: number | null, body: unknown): never {
  return {
    locals: { ownerId },
    request: new Request('http://127.0.0.1/api/sources/policies/bulk', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-policy-bulk-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});
afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('bulk source policy review', () => {
  it('requires owner authentication and explicit confirmation', async () => {
    const payload = { confirmOwnerReview: true, entries: [{ sourceId: '00000000-0000-4000-8000-000000000001', evidenceUrl: 'https://example.com/terms', permissionBasis: 'written_authorization' }] };
    expect((await POST(request(null, payload))).status).toBe(401);
    expect((await POST(request(1, { ...payload, confirmOwnerReview: false }))).status).toBe(400);
  });

  it('does not approve unknown sources', async () => {
    const response = await POST(request(1, {
      confirmOwnerReview: true,
      entries: [{ sourceId: '00000000-0000-4000-8000-000000000001', evidenceUrl: 'https://example.com/terms', permissionBasis: 'written_authorization' }]
    }));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ ok: false, approved: 0, failed: [{ sourceId: '00000000-0000-4000-8000-000000000001' }] });
  });
});
