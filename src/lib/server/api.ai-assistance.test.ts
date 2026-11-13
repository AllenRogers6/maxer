import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { POST } from '../../routes/api/ai/improve/+server.js';

const previousApiKey = process.env.MAXER_OPENAI_API_KEY;
const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(body: unknown, ownerId: number | null = 1): never {
  const url = new URL('/api/ai/improve', 'http://127.0.0.1:4173');
  return {
    locals: { ownerId },
    request: new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    url,
    params: {},
    cookies: { get: () => undefined, set: () => undefined, delete: () => undefined }
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-ai-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
  delete process.env.MAXER_OPENAI_API_KEY;
});
afterAll(() => {
  getDatabase().sqlite.close();
  if (previousApiKey === undefined) delete process.env.MAXER_OPENAI_API_KEY;
  else process.env.MAXER_OPENAI_API_KEY = previousApiKey;
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('optional AI document assistance', () => {
  it('requires an authenticated owner', async () => {
    const response = await POST(event({ documentType: 'resume', documentId: '00000000-0000-4000-8000-000000000000', consent: true }, null));
    expect(response.status).toBe(401);
  });

  it('rejects requests without explicit per-request consent', async () => {
    const response = await POST(event({ documentType: 'resume', documentId: '00000000-0000-4000-8000-000000000000' }));
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/consent/i);
  });

  it('does not contact a provider when no server-side API key is configured', async () => {
    const response = await POST(event({ documentType: 'resume', documentId: '00000000-0000-4000-8000-000000000000', consent: true }));
    expect(response.status).toBe(503);
    expect((await response.json()).error).toMatch(/Install and enable a local AI model/);
  });
});
