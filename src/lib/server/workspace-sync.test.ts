import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { createWorkspacePersonalizationProfile, listWorkspacePersonalizationProfiles } from './workspace-personalization.js';
import { createWorkspaceSyncBundle, importWorkspaceSyncBundle, WorkspaceSyncError } from './workspace-sync.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-workspace-sync-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  const client = getDatabase().sqlite;
  client.prepare('DELETE FROM workspace_personalization_profiles').run();
  client.prepare('DELETE FROM workspace_sync_imports').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('encrypted workspace personalization sync', () => {
  it('exports a compressed AES-256-GCM bundle and imports it idempotently', async () => {
    const profile = createWorkspacePersonalizationProfile({
      name: 'Apprenticeship search',
      description: 'A focused training and apprenticeship search.'
    });
    const bundle = await createWorkspaceSyncBundle('correct horse battery staple');
    expect(bundle).toMatchObject({
      format: 'maxer-encrypted-sync',
      version: 1,
      kdf: { algorithm: 'scrypt', N: 131072, r: 8, p: 1 }
    });
    expect(JSON.stringify(bundle)).not.toContain('Apprenticeship search');
    expect(JSON.stringify(bundle)).not.toContain('Minneapolis–Saint Paul');

    const first = await importWorkspaceSyncBundle('correct horse battery staple', bundle);
    expect(first).toEqual({ imported: 1, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(2);
    const imported = listWorkspacePersonalizationProfiles().find((item) => item.name.includes('Apprenticeship search'));
    expect(imported?.id).not.toBe(profile.id);

    const repeated = await importWorkspaceSyncBundle('correct horse battery staple', bundle);
    expect(repeated).toEqual({ imported: 0, alreadyImported: true });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(2);
  });

  it('rejects an incorrect passphrase and authenticated-ciphertext tampering', async () => {
    createWorkspacePersonalizationProfile({ name: 'Confidential search profile' });
    const bundle = await createWorkspaceSyncBundle('another strong passphrase');
    await expect(importWorkspaceSyncBundle('incorrect passphrase', bundle))
      .rejects.toMatchObject({ status: 401 });
    const tampered = {
      ...bundle,
      ciphertext: (bundle.ciphertext[0] === 'A' ? 'B' : 'A') + bundle.ciphertext.slice(1)
    };
    await expect(importWorkspaceSyncBundle('another strong passphrase', tampered))
      .rejects.toMatchObject({ status: 401 });
  });

  it('rejects weak passphrases and unsupported envelopes', async () => {
    await expect(createWorkspaceSyncBundle('short')).rejects.toBeInstanceOf(WorkspaceSyncError);
    await expect(importWorkspaceSyncBundle('long enough passphrase', { format: 'unknown' }))
      .rejects.toBeInstanceOf(WorkspaceSyncError);
  });
});
