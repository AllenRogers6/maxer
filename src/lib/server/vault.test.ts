import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addConnectedAccount, removeConnectedAccount } from './connected-accounts.js';
import { getDatabase } from './db/index.js';
import {
  createVault,
  deleteVaultCredential,
  exportVaultBackup,
  getVaultStatus,
  isVaultUnlocked,
  lockVault,
  revealVaultCredential,
  revealVaultCredentialDetails,
  restoreVaultBackup,
  reauthenticateVault,
  refreshVaultAutoLock,
  saveVaultCredential,
  unlockVault,
  unlockVaultWithRecovery,
  updateVaultCredential
} from './vault.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-vault-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
  const now = new Date().toISOString();
  getDatabase().sqlite.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
});

afterEach(async () => {
  await lockVault();
  const client = getDatabase().sqlite;
  client.exec('DELETE FROM vault_credentials; DELETE FROM vault_config; DELETE FROM vault_unlock_attempts; DELETE FROM connected_accounts; DELETE FROM audit_events; UPDATE preferences SET vault_idle_timeout_minutes = 5 WHERE id = 1;');
});

afterAll(async () => {
  await lockVault();
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('local credential vault', () => {
  it('encrypts credentials at rest and requires master-password unlock', async () => {
    const account = addConnectedAccount({ platformId: 'indeed', displayName: 'Vault test account' });
    const secret = 'Never-store-this-password-123!';
    await createVault('a long separate master password');
    const credential = saveVaultCredential(account.id, secret);
    const stored = getDatabase().sqlite.prepare('SELECT ciphertext FROM vault_credentials WHERE id = ?').get(credential.id) as { ciphertext: string };

    expect(stored.ciphertext).not.toContain(secret);
    expect(stored.ciphertext).not.toContain('Never-store-this-password');
    expect(getVaultStatus()).toMatchObject({ configured: true, unlocked: true, credentials: [{ id: credential.id }] });

    await lockVault();
    expect(getVaultStatus().unlocked).toBe(false);
    expect(() => revealVaultCredential(credential.id)).toThrow('Vault is locked.');
    expect(await unlockVault('incorrect master password')).toBe(false);
    expect(await unlockVault('a long separate master password')).toBe(true);
    expect(revealVaultCredential(credential.id)).toBe(secret);

    const updated = updateVaultCredential(credential.id, 'Updated-secret-987!');
    expect(updated.accountId).toBe(account.id);
    expect(revealVaultCredential(credential.id)).toBe('Updated-secret-987!');
    vi.useFakeTimers();
    try {
      vi.setSystemTime(Date.now() + 60_001);
      expect(() => revealVaultCredential(credential.id)).toThrow('Re-authenticate');
      expect(await reauthenticateVault('a long separate master password')).toBe(true);
      expect(revealVaultCredential(credential.id)).toBe('Updated-secret-987!');
      expect(deleteVaultCredential(credential.id)).toBe(true);
      vi.setSystemTime(Date.now() + 5 * 60 * 1000 + 1);
      expect(isVaultUnlocked()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
    expect(getVaultStatus().credentials).toHaveLength(0);
  }, 15000);

  it('keeps the vault unlocked when inactivity locking is disabled', async () => {
    await createVault('never lock test master password');
    vi.useFakeTimers();
    try {
      getDatabase().sqlite.prepare('UPDATE preferences SET vault_idle_timeout_minutes = 0 WHERE id = 1').run();
      refreshVaultAutoLock();
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(isVaultUnlocked()).toBe(true);
      expect(getVaultStatus().idleTimeoutSeconds).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('requires recent vault authentication before account deletion removes a saved password', async () => {
    const masterPassword = 'account deletion master password';
    const account = addConnectedAccount({ platformId: 'indeed', displayName: 'Protected account' });
    await createVault(masterPassword);
    saveVaultCredential(account.id, 'Protected-account-password');
    await lockVault();

    expect(() => removeConnectedAccount(account.id)).toThrow('Vault is locked.');
    expect(await unlockVault(masterPassword)).toBe(true);
    expect(removeConnectedAccount(account.id)).toBe(true);
    expect(getVaultStatus().credentials).toHaveLength(0);
  });

  it('exports and restores an authenticated encrypted backup using the recovery key', async () => {
    const account = addConnectedAccount({ platformId: 'linkedin', displayName: 'Backup test account' });
    const secret = 'Backup-secret-that-must-stay-encrypted';
    const recoveryKey = await createVault('another strong master password');
    const credential = saveVaultCredential(account.id, secret, 'backup-user@example.com');
    const backup = await exportVaultBackup(recoveryKey);

    expect(JSON.stringify(backup)).not.toContain(secret);
    expect(JSON.stringify(backup)).not.toContain(recoveryKey);
    expect(JSON.stringify(backup)).not.toContain('backup-user@example.com');
    await lockVault();
    getDatabase().sqlite.exec('DELETE FROM vault_credentials; DELETE FROM vault_config;');

    restoreVaultBackup(backup, recoveryKey);
    expect(getVaultStatus()).toMatchObject({ configured: true, unlocked: true });
    expect(revealVaultCredential(credential.id)).toBe(secret);
    expect(revealVaultCredentialDetails(credential.id)).toEqual({ username: 'backup-user@example.com', password: secret });

    await lockVault();
    expect(unlockVaultWithRecovery(recoveryKey)).toBe(true);
    expect(revealVaultCredential(credential.id)).toBe(secret);
  });

  it('rejects a tampered backup and does not initialize a vault', async () => {
    const recoveryKey = await createVault('yet another strong master password');
    const backup = await exportVaultBackup(recoveryKey);
    await lockVault();
    getDatabase().sqlite.exec('DELETE FROM vault_config;');
    const tampered = { ...backup, encrypted: String(backup.encrypted) + 'x' };

    expect(() => restoreVaultBackup(tampered, recoveryKey)).toThrow();
    expect(getVaultStatus().configured).toBe(false);
  });
});
