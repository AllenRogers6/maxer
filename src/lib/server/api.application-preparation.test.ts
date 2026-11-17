import { describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PATCH } from '../../routes/api/applications/[id]/preparation/+server.js';

describe('application resume selection', () => {
  it('rejects requests that select both an original and tailored resume', async () => {
    const applicationId = randomUUID();
    const response = await PATCH({
      locals: { ownerId: 1 },
      params: { id: applicationId },
      request: new Request('http://127.0.0.1:4173/api/applications/' + applicationId + '/preparation', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          resumeId: randomUUID(),
          tailoringId: randomUUID(),
          coverLetterId: null,
          attachmentIds: []
        })
      })
    } as never);

    expect(response.status).toBe(400);
  });
});
