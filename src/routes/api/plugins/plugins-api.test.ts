import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { getDatabase } from '#lib/server/db/index.js';
import { DELETE as deletePlugin, PATCH as updatePlugin } from './[id]/+server.js';
import { GET as exportPlugin } from './[id]/export/+server.js';
import { DELETE as deleteStorage, GET as getStorage, PUT as putStorage } from './[id]/storage/+server.js';
import { GET as listPlugins, POST as createPlugin } from './+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
const rules = {
  matchTerms: ['support'],
  excludeTerms: [],
  scoreAdjustment: 2,
  badge: 'Support match',
  categorySlugs: []
};
const sourceCode = "Maxer.registerPage({ id: 'test-page', title: 'Test page', render() {} });";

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

async function createStoragePlugin(): Promise<string> {
  const response = await createPlugin(event('POST', '/api/plugins', 1, {
    name: 'Storage permission fixture',
    version: '1.0.0',
    description: 'Exercises explicit storage grants.',
    rules,
    sourceCode,
    permissions: ['storage', 'jobs.read']
  }));
  expect(response.status).toBe(201);
  return String((await response.json()).id);
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-plugin-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.exec('DROP TRIGGER IF EXISTS reject_plugin_storage_write');
  getDatabase().sqlite.prepare('DELETE FROM user_plugins').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('plugin management and capability storage APIs', () => {
  it('requires an authenticated owner and rejects malformed plugin manifests', async () => {
    expect((await listPlugins(event('GET', '/api/plugins', null))).status).toBe(401);
    expect((await createPlugin(event('POST', '/api/plugins', null, {}))).status).toBe(401);
    expect((await createPlugin(event('POST', '/api/plugins', 1, {
      name: '', version: 'not a version', description: '', rules
    }))).status).toBe(400);
  });

  it('advertises the separately granted planner and networking read capabilities', async () => {
    const response = await listPlugins(event('GET', '/api/plugins', 1));
    expect(response.status).toBe(200);
    expect((await response.json()).capabilities).toEqual(expect.arrayContaining([
      'planner.read',
      'networking.read'
    ]));
  });

  it('installs curated starter plugins disabled with only their declared capabilities', async () => {
    const entryLevel = await createPlugin(event('POST', '/api/plugins', 1, {
      starterId: 'entry-level-role-finder'
    }));
    expect(entryLevel.status).toBe(201);
    const entryResult = await entryLevel.json();
    expect(entryResult.id).toBeTruthy();

    const applicationOverview = await createPlugin(event('POST', '/api/plugins', 1, {
      starterId: 'application-pipeline-overview'
    }));
    expect(applicationOverview.status).toBe(201);
    const applicationResult = await applicationOverview.json();

    const listing = await listPlugins(event('GET', '/api/plugins', 1));
    expect((await listing.json()).plugins).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: entryResult.id,
        name: 'Entry-level Role Finder',
        enabled: false,
        permissions: [],
        rules: expect.objectContaining({ badge: 'Entry-level', scoreAdjustment: 4 })
      }),
      expect.objectContaining({
        id: applicationResult.id,
        name: 'Application Pipeline Overview',
        enabled: false,
        permissions: ['applications.read', 'ui.pages', 'ui.navigation'],
        sourceCode: expect.stringContaining('data.applications()')
      })
    ]));
  });

  it('rejects unknown plugin starter identifiers', async () => {
    const response = await createPlugin(event('POST', '/api/plugins', 1, {
      starterId: 'remote-code-marketplace-plugin'
    }));
    expect(response.status).toBe(400);
  });

  it('continues importing previously exported JSON plugin manifests', async () => {
    const response = await createPlugin(event('POST', '/api/plugins', 1, {
      manifestVersion: 1,
      name: 'Legacy JSON rule pack',
      version: '1.2.0',
      description: 'Imported from a previously exported JSON manifest.',
      rules,
      permissions: []
    }));

    expect(response.status).toBe(201);
    const result = await response.json();
    expect(result.ok).toBe(true);
    expect(result.id).toBeTruthy();

    const listing = await listPlugins(event('GET', '/api/plugins', 1));
    expect((await listing.json()).plugins).toEqual([
      expect.objectContaining({ id: result.id, name: 'Legacy JSON rule pack', enabled: false })
    ]);
  });

  it('keeps executable plugins disabled until explicitly enabled and lists their requested capabilities', async () => {
    const id = await createStoragePlugin();
    const listing = await listPlugins(event('GET', '/api/plugins', 1));
    expect(await listing.json()).toMatchObject({
      plugins: [expect.objectContaining({
        id,
        enabled: false,
        permissions: ['storage', 'jobs.read']
      })]
    });
    const unavailable = await getStorage(event('GET', '/api/plugins/' + id + '/storage?key=profile', 1, undefined, id));
    expect(unavailable.status).toBe(409);

    const enabled = await updatePlugin(event('PATCH', '/api/plugins/' + id, 1, {
      name: 'Storage permission fixture', version: '1.0.0',
      description: 'Exercises explicit storage grants.', rules,
      sourceCode, permissions: ['storage', 'jobs.read'], enabled: true
    }, id));
    expect(enabled.status).toBe(200);
    const updatedListing = await listPlugins(event('GET', '/api/plugins', 1));
    expect((await updatedListing.json()).plugins)
      .toEqual([expect.objectContaining({ id, enabled: true })]);
  });

  it('exports a valid installed plugin manifest as downloadable JSON', async () => {
    const id = await createStoragePlugin();
    const response = await exportPlugin(event(
      'GET',
      '/api/plugins/' + id + '/export?format=json',
      1,
      undefined,
      id
    ));
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('content-disposition')).toContain('maxer-plugin.json');
    expect(await response.json()).toMatchObject({
      manifestVersion: 1,
      name: 'Storage permission fixture',
      permissions: ['storage', 'jobs.read']
    });
  });

  it('stores, reads, and removes only JSON values through a granted storage capability', async () => {
    const id = await createStoragePlugin();
    const enabled = await updatePlugin(event('PATCH', '/api/plugins/' + id, 1, {
      name: 'Storage permission fixture', version: '1.0.0',
      description: 'Exercises explicit storage grants.', rules,
      sourceCode, permissions: ['storage', 'jobs.read'], enabled: true
    }, id));
    expect(enabled.status).toBe(200);

    const saved = await putStorage(event('PUT', '/api/plugins/' + id + '/storage', 1, {
      key: 'profile.preferences', value: { theme: 'dark', pinned: ['jobs', 'career'] }
    }, id));
    expect(saved.status).toBe(200);
    const stored = await getStorage(event('GET', '/api/plugins/' + id + '/storage?key=profile.preferences', 1, undefined, id));
    expect(await stored.json()).toEqual({ value: { theme: 'dark', pinned: ['jobs', 'career'] } });

    const removed = await deleteStorage(event('DELETE', '/api/plugins/' + id + '/storage', 1, { key: 'profile.preferences' }, id));
    expect(await removed.json()).toMatchObject({ ok: true, removed: true });
    const afterRemoval = await getStorage(event('GET', '/api/plugins/' + id + '/storage?key=profile.preferences', 1, undefined, id));
    expect(await afterRemoval.json()).toEqual({ value: null });
  });

  it('atomically rejects storage writes when SQLite fails and does not leave a partial value', async () => {
    const id = await createStoragePlugin();
    const enabled = await updatePlugin(event('PATCH', '/api/plugins/' + id, 1, {
      name: 'Storage permission fixture', version: '1.0.0',
      description: 'Exercises explicit storage grants.', rules,
      sourceCode, permissions: ['storage', 'jobs.read'], enabled: true
    }, id));
    expect(enabled.status).toBe(200);

    const database = getDatabase().sqlite;
    database.exec(`
      CREATE TRIGGER reject_plugin_storage_write
      BEFORE INSERT ON user_plugin_storage
      BEGIN
        SELECT RAISE(ABORT, 'forced plugin storage failure');
      END;
    `);
    const failed = await putStorage(event('PUT', '/api/plugins/' + id + '/storage', 1, {
      key: 'must-not-persist', value: { marker: 'failure' }
    }, id));
    expect(failed.status).toBe(400);
    expect(database.prepare('SELECT COUNT(*) AS count FROM user_plugin_storage WHERE plugin_id = ?').get(id))
      .toMatchObject({ count: 0 });
  });

  it('revokes storage immediately when the plugin capability grant changes', async () => {
    const id = await createStoragePlugin();
    const enable = await updatePlugin(event('PATCH', '/api/plugins/' + id, 1, {
      name: 'Storage permission fixture', version: '1.0.0',
      description: 'Exercises explicit storage grants.', rules,
      sourceCode, permissions: ['storage', 'jobs.read'], enabled: true
    }, id));
    expect(enable.status).toBe(200);
    expect((await putStorage(event('PUT', '/api/plugins/' + id + '/storage', 1, {
      key: 'private', value: 'before-revocation'
    }, id))).status).toBe(200);

    const revoked = await updatePlugin(event('PATCH', '/api/plugins/' + id, 1, {
      name: 'Storage permission fixture', version: '1.0.0',
      description: 'Storage access revoked.', rules,
      sourceCode, permissions: ['jobs.read'], enabled: true
    }, id));
    expect(revoked.status).toBe(200);
    const listing = await listPlugins(event('GET', '/api/plugins', 1));
    expect((await listing.json()).plugins).toEqual([expect.objectContaining({
      id, enabled: false, permissions: ['jobs.read']
    })]);
    const disabledStorage = await getStorage(event('GET', '/api/plugins/' + id + '/storage?key=private', 1, undefined, id));
    expect(disabledStorage.status).toBe(409);
    expect(await disabledStorage.json()).toMatchObject({
      error: expect.stringMatching(/enable the plugin/i)
    });

    const reenabledWithoutStorage = await updatePlugin(event('PATCH', '/api/plugins/' + id, 1, {
      name: 'Storage permission fixture', version: '1.0.0',
      description: 'Storage access remains revoked.', rules,
      sourceCode, permissions: ['jobs.read'], enabled: true
    }, id));
    expect(reenabledWithoutStorage.status).toBe(200);
    const forbiddenStorage = await getStorage(event('GET', '/api/plugins/' + id + '/storage?key=private', 1, undefined, id));
    expect(forbiddenStorage.status).toBe(403);
    expect(await forbiddenStorage.json()).toMatchObject({
      error: expect.stringMatching(/storage permission/i)
    });
  });

  it('returns not-found for unknown plugin resources and deletes an installed plugin', async () => {
    const missing = '00000000-0000-4000-8000-000000000099';
    expect((await getStorage(event('GET', '/api/plugins/' + missing + '/storage?key=private', 1, undefined, missing))).status).toBe(404);
    const id = await createStoragePlugin();
    expect((await deletePlugin(event('DELETE', '/api/plugins/' + id, 1, undefined, id))).status).toBe(200);
    const remaining = await listPlugins(event('GET', '/api/plugins', 1));
    expect((await remaining.json()).plugins).toEqual([]);
  });
});