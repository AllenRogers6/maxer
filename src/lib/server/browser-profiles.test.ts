import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addConnectedAccount } from './connected-accounts.js';
import { getDatabase } from './db/index.js';
import {
  deleteBrowserProfile,
  listBrowserProfiles,
  loadBrowserProfileSnapshot,
  restoreNodriverBrowserProfile,
  saveBrowserProfileSnapshot,
  saveNodriverBrowserProfile
} from './browser-profiles.js';
import { createVault, lockVault } from './vault.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-browser-profiles-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(async () => {
  await lockVault();
  getDatabase().sqlite.exec('DELETE FROM browser_profiles; DELETE FROM vault_credentials; DELETE FROM vault_config; DELETE FROM vault_unlock_attempts; DELETE FROM connected_accounts; DELETE FROM audit_events;');
});

afterAll(async () => {
  await lockVault();
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('encrypted account-scoped browser profiles', () => {
  it('encrypts profile snapshots, enforces driver isolation, and requires recent authentication for deletion', async () => {
    const account = addConnectedAccount({ platformId: 'greenhouse', displayName: 'Profile test account' });
    await createVault('a distinct browser profile master password');
    const original = Buffer.from('browser profile state must not be stored in plaintext');
    saveBrowserProfileSnapshot(account.id, 'playwright', original);

    const stored = getDatabase().sqlite.prepare(
      'SELECT ciphertext, snapshot_bytes FROM browser_profiles WHERE account_id = ?'
    ).get(account.id) as { ciphertext: string; snapshot_bytes: number };
    expect(stored.ciphertext).not.toContain(original.toString('utf8'));
    expect(stored.snapshot_bytes).toBe(original.length);
    expect(listBrowserProfiles()).toHaveLength(1);
    expect(() => loadBrowserProfileSnapshot(account.id, 'nodriver')).toThrow('another browser driver');

    const restored = loadBrowserProfileSnapshot(account.id, 'playwright');
    expect(restored?.equals(original)).toBe(true);
    restored?.fill(0);
    expect(deleteBrowserProfile(account.id)).toBe(true);
    expect(listBrowserProfiles()).toHaveLength(0);
  });

  it('restores the last encrypted Nodriver checkpoint after the temporary profile is force-removed', async () => {
    const account = addConnectedAccount({ platformId: 'greenhouse', displayName: 'Crash recovery account' });
    await createVault('a distinct browser profile master password');
    const sourceDirectory = mkdtempSync(join(testDirectory!, 'browser-source-'));
    const sourceProfile = join(sourceDirectory, 'profile');
    mkdirSync(sourceProfile, { mode: 0o700 });
    writeFileSync(join(sourceProfile, 'Cookies'), 'encrypted-checkpoint-cookie-state');
    await saveNodriverBrowserProfile(account.id, sourceDirectory, false);

    const stored = getDatabase().sqlite.prepare(
      'SELECT ciphertext FROM browser_profiles WHERE account_id = ?'
    ).get(account.id) as { ciphertext: string };
    expect(stored.ciphertext).not.toContain('encrypted-checkpoint-cookie-state');

    rmSync(sourceDirectory, { recursive: true, force: true });
    expect(existsSync(sourceProfile)).toBe(false);
    const restoredDirectory = mkdtempSync(join(testDirectory!, 'browser-restored-'));
    await restoreNodriverBrowserProfile(account.id, restoredDirectory);
    expect(readFileSync(join(restoredDirectory, 'profile', 'Cookies'), 'utf8')).toBe('encrypted-checkpoint-cookie-state');
    rmSync(restoredDirectory, { recursive: true, force: true });
  });
});
