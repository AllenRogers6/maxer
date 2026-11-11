import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { POST } from '../../routes/api/ai/improve/+server.js';

const previousApiKey = process.env.MAXER_OPENAI_API_KEY;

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

beforeAll(() => { delete process.env.MAXER_OPENAI_API_KEY; });
afterAll(() => {
  if (previousApiKey === undefined) delete process.env.MAXER_OPENAI_API_KEY;
  else process.env.MAXER_OPENAI_API_KEY = previousApiKey;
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
    expect((await response.json()).error).toMatch(/MAXER_OPENAI_API_KEY/);
  });
});
