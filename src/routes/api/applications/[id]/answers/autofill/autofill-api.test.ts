import { describe, expect, it } from 'vitest';
import { POST } from './+server.js';

function event(ownerId: number | null, body: unknown): never {
  const url = new URL('/api/applications/00000000-0000-4000-8000-000000000001/answers/autofill', 'http://127.0.0.1:4173');
  return {
    locals: { ownerId },
    params: { id: '00000000-0000-4000-8000-000000000001' },
    request: new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  } as never;
}

describe('reviewed application answer autofill API', () => {
  it('requires an authenticated local owner', async () => {
    const response = await POST(event(null, { questionKeys: ['question-0123456789abcdefabcd-1'], approveThisApplication: true }));
    expect(response.status).toBe(401);
  });

  it('requires explicit approval for the current application', async () => {
    const response = await POST(event(1, { questionKeys: ['question-0123456789abcdefabcd-1'], approveThisApplication: false }));
    expect(response.status).toBe(400);
  });

  it('rejects empty or duplicate selections', async () => {
    const empty = await POST(event(1, { questionKeys: [], approveThisApplication: true }));
    const duplicate = await POST(event(1, { questionKeys: ['question-0123456789abcdefabcd-1', 'question-0123456789abcdefabcd-1'], approveThisApplication: true }));
    expect(empty.status).toBe(400);
    expect(duplicate.status).toBe(400);
  });
});
