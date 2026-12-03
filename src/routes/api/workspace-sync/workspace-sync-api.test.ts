import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { createWorkspacePersonalizationProfile, listWorkspacePersonalizationProfiles } from '#lib/server/workspace-personalization.js';
import { POST as exportSync } from './export/+server.js';
import { POST as importSync } from './import/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(ownerId: number | null, body?: unknown): never {
  return {
    locals: { ownerId },
    request: new Request('http://127.0.0.1/api/workspace-sync', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body ?? {})
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-workspace-sync-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  const client = getDatabase().sqlite;
  client.prepare('DELETE FROM workspace_personalization_profiles').run();
  client.prepare('DELETE FROM workspace_sync_imports').run();
  client.prepare('DELETE FROM workspace_sync_profile_deletions').run();
  client.prepare('DELETE FROM preferences').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('encrypted workspace sync API', () => {
  it('requires authentication on export and import', async () => {
    expect((await exportSync(event(null, { passphrase: 'strong enough passphrase' }))).status).toBe(401);
    expect((await importSync(event(null, { passphrase: 'strong enough passphrase', bundle: {} }))).status).toBe(401);
  });

  it('exports and imports an encrypted personalization bundle', async () => {
    const profile = createWorkspacePersonalizationProfile({ name: 'Remote engineering' });
    const exported = await exportSync(event(1, { passphrase: 'strong enough passphrase' }));
    expect(exported.status).toBe(200);
    const bundle = (await exported.json()).bundle;
    expect(bundle).toMatchObject({ format: 'maxer-encrypted-sync', version: 1 });
    expect(JSON.stringify(bundle)).not.toContain('Remote engineering');

    getDatabase().sqlite.prepare('DELETE FROM workspace_personalization_profiles WHERE id = ?').run(profile.id);
    const imported = await importSync(event(1, { passphrase: 'strong enough passphrase', bundle }));
    expect(imported.status).toBe(200);
    expect(await imported.json()).toMatchObject({
      ok: true, created: 1, updated: 0, deleted: 0, ignored: 0, alreadyImported: false
    });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(1);
    expect(listWorkspacePersonalizationProfiles()[0]?.id).toBe(profile.id);

    const repeated = await importSync(event(1, { passphrase: 'strong enough passphrase', bundle }));
    expect(await repeated.json()).toMatchObject({
      ok: true, created: 0, updated: 0, deleted: 0, ignored: 0, alreadyImported: true
    });
  });

  it('rejects weak passphrases and corrupted sync files', async () => {
    expect((await exportSync(event(1, { passphrase: 'short' }))).status).toBe(400);
    expect((await importSync(event(1, { passphrase: 'strong enough passphrase', bundle: { format: 'unknown' } }))).status).toBe(400);
  });
});
