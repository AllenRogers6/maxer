import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { POST } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function request(ownerId: number | null): never {
  return {
    locals: { ownerId },
    params: { id: '00000000-0000-4000-8000-000000000001' },
    request: new Request('http://localhost/api/applications/00000000-0000-4000-8000-000000000001/browser-assistance/autofill', {
      method: 'POST'
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-browser-autofill-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('confirmed-profile browser autofill API', () => {
  it('requires an authenticated local owner session', async () => {
    const response = await POST(request(null));
    expect(response.status).toBe(401);
  });

  it('requires a visible assisted browser session for the requested application', async () => {
    const response = await POST(request(1));
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: 'Open the assisted browser for this application before autofilling.' });
  });
});
