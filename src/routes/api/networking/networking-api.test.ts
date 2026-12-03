import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { GET, POST } from './+server.js';
import { DELETE, PATCH } from './[id]/+server.js';
import { GET as getInteractions, POST as postInteraction } from './[id]/interactions/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, ownerId: number | null, body?: unknown, id = 'contact-id'): never {
  return {
    locals: { ownerId }, params: { id },
    request: new Request('http://127.0.0.1/api/networking', {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) })
    })
  } as never;
}

const contact = {
  fullName: 'Taylor Jordan',
  company: 'Example Systems',
  role: 'Recruiter',
  email: 'taylor@example.com',
  relationshipType: 'recruiter',
  status: 'prospect',
  linkedinUrl: 'https://www.linkedin.com/in/taylor-jordan/',
  notes: 'Met at a professional networking event.'
};

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-networking-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase().sqlite.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)')
    .run('networking-api-owner', new Date().toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('networking API', () => {
  it('requires authentication on contact and interaction operations', async () => {
    expect((await GET(event('GET', null))).status).toBe(401);
    expect((await POST(event('POST', null, contact))).status).toBe(401);
    expect((await PATCH(event('PATCH', null, contact))).status).toBe(401);
    expect((await DELETE(event('DELETE', null))).status).toBe(401);
    expect((await getInteractions(event('GET', null))).status).toBe(401);
    expect((await postInteraction(event('POST', null, { kind: 'note', summary: 'Private note' }))).status).toBe(401);
  });

  it('creates, lists, updates, logs interactions, and deletes a contact', async () => {
    const createdResponse = await POST(event('POST', 1, contact));
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).contact as { id: string; fullName: string };
    expect(created.fullName).toBe('Taylor Jordan');
    expect((await GET(event('GET', 1))).status).toBe(200);

    const updatedResponse = await PATCH(event('PATCH', 1, { ...contact, status: 'connected' }, created.id));
    expect(updatedResponse.status).toBe(200);
    expect((await updatedResponse.json()).contact.status).toBe('connected');

    const interactionResponse = await postInteraction(event('POST', 1, {
      kind: 'email',
      summary: 'Sent a brief introduction and attached a resume.'
    }, created.id));
    expect(interactionResponse.status).toBe(201);
    expect((await getInteractions(event('GET', 1, undefined, created.id))).status).toBe(200);

    expect((await DELETE(event('DELETE', 1, undefined, created.id))).status).toBe(200);
    expect((await DELETE(event('DELETE', 1, undefined, created.id))).status).toBe(404);
  });

  it('rejects malformed records and prevents cross-owner mutation', async () => {
    expect((await POST(event('POST', 1, { ...contact, relationshipType: 'unknown' }))).status).toBe(400);
    const created = await POST(event('POST', 1, contact));
    const id = ((await created.json()).contact as { id: string }).id;
    expect((await PATCH(event('PATCH', 2, { ...contact, status: 'connected' }, id))).status).toBe(404);
    expect((await DELETE(event('DELETE', 2, undefined, id))).status).toBe(404);
    expect((await postInteraction(event('POST', 2, { kind: 'note', summary: 'Cross-owner' }, id))).status).toBe(404);
  });
});
