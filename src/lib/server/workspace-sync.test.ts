import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  createWorkspacePersonalizationProfile,
  deleteWorkspacePersonalizationProfile,
  listWorkspacePersonalizationProfiles,
  listWorkspaceProfileSyncDeletions
} from './workspace-personalization.js';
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
  client.prepare('DELETE FROM workspace_sync_profile_deletions').run();
  client.prepare('DELETE FROM preferences').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('encrypted workspace personalization sync', () => {
  it('exports encrypted profile snapshots and deletion tombstones and imports idempotently', async () => {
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

    getDatabase().sqlite.prepare('DELETE FROM workspace_personalization_profiles WHERE id = ?').run(profile.id);
    const first = await importWorkspaceSyncBundle('correct horse battery staple', bundle);
    expect(first).toEqual({ created: 1, updated: 0, deleted: 0, ignored: 0, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(1);
    expect(listWorkspacePersonalizationProfiles()[0]).toMatchObject({
      id: profile.id,
      name: 'Apprenticeship search'
    });

    const reorderedBundle = {
      ciphertext: bundle.ciphertext,
      tag: bundle.tag,
      nonce: bundle.nonce,
      salt: bundle.salt,
      kdf: {
        p: bundle.kdf.p,
        r: bundle.kdf.r,
        N: bundle.kdf.N,
        algorithm: bundle.kdf.algorithm
      },
      version: bundle.version,
      format: bundle.format
    };
    const repeated = await importWorkspaceSyncBundle('correct horse battery staple', reorderedBundle);
    expect(repeated).toEqual({ created: 0, updated: 0, deleted: 0, ignored: 0, alreadyImported: true });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(1);

    deleteWorkspacePersonalizationProfile(profile.id);
    const deletionBundle = await createWorkspaceSyncBundle('correct horse battery staple');
    expect(JSON.stringify(deletionBundle)).not.toContain(profile.id);
    getDatabase().sqlite.prepare('DELETE FROM workspace_sync_profile_deletions WHERE profile_id = ?').run(profile.id);
    const deletionResult = await importWorkspaceSyncBundle('correct horse battery staple', deletionBundle);
    expect(deletionResult).toEqual({ created: 0, updated: 0, deleted: 0, ignored: 1, alreadyImported: false });
    expect(listWorkspacePersonalizationProfiles()).toHaveLength(0);
    expect(listWorkspaceProfileSyncDeletions()).toHaveLength(1);
  }, 15000);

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
