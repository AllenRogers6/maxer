import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDatabase } from '#lib/server/db/index.js';
import { GET as listResources, POST as createResource } from './+server.js';
import { DELETE as deleteResource } from './[id]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
const occupationCode = '15-1252.00';

function event(method: string, path: string, ownerId: number | null, body?: unknown, id = '00000000-0000-4000-8000-000000000001'): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId },
    params: { id },
    url,
    request: new Request(url, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-career-learning-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  const addOwner = database.prepare('INSERT OR IGNORE INTO owners (id, password_hash, created_at) VALUES (?, ?, ?)');
  addOwner.run(1, 'owner-one-test-hash', now);
  database.prepare('INSERT OR IGNORE INTO onet_occupations (code, title, description) VALUES (?, ?, ?)')
    .run(occupationCode, 'Software Developers', 'Develop and maintain software applications.');
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('career learning resource API ownership', () => {
  it('requires an authenticated owner and validates occupation and resource input', async () => {
    expect((await listResources(event('GET', '/api/career-learning-resources?occupationCode=' + occupationCode, null))).status).toBe(401);
    expect((await createResource(event('POST', '/api/career-learning-resources', null, {}))).status).toBe(401);
    expect((await listResources(event('GET', '/api/career-learning-resources?occupationCode=invalid', 1))).status).toBe(400);

    const invalid = await createResource(event('POST', '/api/career-learning-resources', 1, {
      occupationCode,
      title: 'Unsafe link',
      url: 'http://example.test/course',
      category: 'course',
      access: 'free',
      notes: ''
    }));
    expect(invalid.status).toBe(400);
  });

  it('scopes saved resources and deletion to the authenticated owner', async () => {
    const created = await createResource(event('POST', '/api/career-learning-resources', 1, {
      occupationCode,
      title: 'Private learning plan',
      url: 'https://learn.example.test/private-plan',
      category: 'course',
      access: 'free',
      notes: 'Saved by owner one.'
    }));
    expect(created.status).toBe(201);
    const resource = (await created.json()).resource as { id: string; title: string };
    expect(resource.title).toBe('Private learning plan');

    const ownerOneList = await listResources(event('GET', '/api/career-learning-resources?occupationCode=' + occupationCode, 1));
    expect((await ownerOneList.json()).resources).toEqual([expect.objectContaining({ id: resource.id })]);

    const ownerTwoList = await listResources(event('GET', '/api/career-learning-resources?occupationCode=' + occupationCode, 2));
    expect((await ownerTwoList.json()).resources).toEqual([]);
    expect((await deleteResource(event('DELETE', '/api/career-learning-resources/' + resource.id, 2, undefined, resource.id))).status).toBe(404);

    expect((await deleteResource(event('DELETE', '/api/career-learning-resources/' + resource.id, 1, undefined, resource.id))).status).toBe(200);
    const afterDelete = await listResources(event('GET', '/api/career-learning-resources?occupationCode=' + occupationCode, 1));
    expect((await afterDelete.json()).resources).toEqual([]);
  });
});