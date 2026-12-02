import { describe, expect, it } from 'vitest';
import { POST as enhanceResume } from './+server.js';

function event(ownerId: number | null, body: unknown): never {
  const url = new URL('http://127.0.0.1/api/resume-tailorings/test-tailoring/enhance');
  return {
    locals: { ownerId },
    params: { id: 'test-tailoring' },
    request: new Request(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    }),
    url
  } as never;
}

describe('tailored resume AI enhancement API', () => {
  it('requires authentication before processing the request', async () => {
    const response = await enhanceResume(event(null, {
      sections: ['summary'],
      instruction: 'Improve clarity',
      consent: true
    }));

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: 'Authentication required.' });
  });

  it('requires explicit consent and valid section selections before reading saved drafts', async () => {
    const missingConsent = await enhanceResume(event(1, {
      sections: ['summary'],
      instruction: 'Improve clarity',
      consent: false
    }));
    expect(missingConsent.status).toBe(400);

    const duplicateSections = await enhanceResume(event(1, {
      sections: ['summary', 'summary'],
      instruction: 'Improve clarity',
      consent: true
    }));
    expect(duplicateSections.status).toBe(400);

    const invalidSection = await enhanceResume(event(1, {
      sections: ['private_notes'],
      instruction: 'Improve clarity',
      consent: true
    }));
    expect(invalidSection.status).toBe(400);
  });
});
