import { describe, expect, it } from 'vitest';
import { GET } from './+server.js';

function request(ownerId: number | null): never {
  return {
    locals: { ownerId },
    params: { id: '00000000-0000-4000-8000-000000000001' }
  } as never;
}

describe('manual application question review API', () => {
  it('requires an authenticated local owner session', async () => {
    const response = await GET(request(null));
    expect(response.status).toBe(401);
  });

  it('requires an active browser session for the same application', async () => {
    const response = await GET(request(1));
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: expect.any(String) });
  });
});
