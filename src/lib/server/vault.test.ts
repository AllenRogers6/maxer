import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addConnectedAccount, removeConnectedAccount } from './connected-accounts.js';
import { addManualJob, createApplication } from './jobs.js';
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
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
  rotateVaultDataKey,
  encryptVaultArtifact,
  decryptVaultArtifact,
  reauthenticateVault,
  refreshVaultAutoLock,
  saveVaultCredential,
  unlockVault,
  unlockVaultWithRecovery,
  updateVaultCredential
} from './vault.js';

function decryptVaultBackupPayload(backup: Record<string, unknown>, recoveryKey: string): Record<string, unknown> {
  const recoveryKeyBytes = Buffer.from(recoveryKey, 'base64url');
  const salt = Buffer.from(String(backup.salt), 'base64url');
  const key = Buffer.from(hkdfSync('sha256', recoveryKeyBytes, salt, Buffer.from('maxer-vault-backup-v1'), 32));
  recoveryKeyBytes.fill(0);
  try {
    const envelope = JSON.parse(String(backup.encrypted)) as { v: number; n: string; t: string; c: string };
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.n, 'base64url'));
    decipher.setAAD(Buffer.from('maxer-vault-backup-v1'));
    decipher.setAuthTag(Buffer.from(envelope.t, 'base64url'));
    const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.c, 'base64url')), decipher.final()]);
    try { return JSON.parse(plaintext.toString('utf8')) as Record<string, unknown>; }
    finally { plaintext.fill(0); }
  } finally { key.fill(0); }
}

function encryptVaultBackupPayload(backup: Record<string, unknown>, payload: Record<string, unknown>, recoveryKey: string): Record<string, unknown> {
  const recoveryKeyBytes = Buffer.from(recoveryKey, 'base64url');
  const salt = Buffer.from(String(backup.salt), 'base64url');
  const key = Buffer.from(hkdfSync('sha256', recoveryKeyBytes, salt, Buffer.from('maxer-vault-backup-v1'), 32));
  recoveryKeyBytes.fill(0);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  try {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(Buffer.from('maxer-vault-backup-v1'));
    const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    return { ...backup, encrypted: JSON.stringify({ v: 1, n: nonce.toString('base64url'), t: cipher.getAuthTag().toString('base64url'), c: ciphertext.toString('base64url') }) };
  } finally { plaintext.fill(0); key.fill(0); }
}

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
  client.exec('DELETE FROM application_answer_library; DELETE FROM application_answer_drafts; DELETE FROM browser_profiles; DELETE FROM vault_credentials; DELETE FROM vault_config; DELETE FROM vault_unlock_attempts; DELETE FROM connected_accounts; DELETE FROM audit_events; UPDATE preferences SET vault_idle_timeout_minutes = 5 WHERE id = 1;');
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

  it('stores versioned scrypt parameters and rotates every encrypted vault artifact', async () => {
    const masterPassword = 'vault key rotation master password';
    const account = addConnectedAccount({ platformId: 'indeed', displayName: 'Rotating vault account' });
    const recoveryKey = await createVault(masterPassword);
    const credential = saveVaultCredential(account.id, 'Credential before data-key rotation');

    const profileBytes = Buffer.from('browser profile session fixture');
    const profileCiphertext = encryptVaultArtifact('browser-profile-v1:' + account.id, profileBytes);
    getDatabase().sqlite.prepare(
      'INSERT INTO browser_profiles (account_id, driver, ciphertext, snapshot_bytes, last_used_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(account.id, 'playwright', profileCiphertext, profileBytes.length, null, new Date().toISOString(), new Date().toISOString());

    const questionKey = 'question-' + 'a'.repeat(20);
    const answerBytes = Buffer.from('Reviewed reusable answer');
    const answerCiphertext = encryptVaultArtifact('reusable-application-answer-v1:' + questionKey, answerBytes);
    getDatabase().sqlite.prepare(
      'INSERT INTO application_answer_library (question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(questionKey, answerCiphertext, new Date().toISOString(), new Date().toISOString(), new Date().toISOString());

    const job = addManualJob({
      title: 'Vault rotation application',
      employerName: 'Vault rotation employer',
      locationText: 'Minneapolis, MN',
      url: 'https://jobs.example.test/vault-rotation'
    });
    const application = createApplication(job.id);
    const applicationQuestionKey = 'question-' + 'b'.repeat(20);
    const applicationAnswerBytes = Buffer.from('Application-specific reviewed answer');
    const applicationAnswerDigest = createHash('sha256').update(applicationQuestionKey).digest('hex');
    const applicationAnswerCiphertext = encryptVaultArtifact(
      'application-answer-v1:' + application.id + ':' + applicationAnswerDigest,
      applicationAnswerBytes
    );
    getDatabase().sqlite.prepare(
      'INSERT INTO application_answer_drafts (id, application_id, question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('rotation-draft-' + application.id, application.id, applicationQuestionKey, applicationAnswerCiphertext,
      new Date().toISOString(), new Date().toISOString(), new Date().toISOString());

    const before = getDatabase().sqlite.prepare('SELECT kdf_algorithm, kdf_version, scrypt_n, scrypt_r, scrypt_p, scrypt_maxmem FROM vault_config WHERE id = 1').get();
    expect(before).toEqual({
      kdf_algorithm: 'scrypt',
      kdf_version: 1,
      scrypt_n: 131072,
      scrypt_r: 8,
      scrypt_p: 1,
      scrypt_maxmem: 268435456
    });

    await rotateVaultDataKey(masterPassword, recoveryKey);
    expect(revealVaultCredential(credential.id)).toBe('Credential before data-key rotation');
    expect(decryptVaultArtifact('browser-profile-v1:' + account.id,
      (getDatabase().sqlite.prepare('SELECT ciphertext FROM browser_profiles WHERE account_id = ?').get(account.id) as { ciphertext: string }).ciphertext
    )).toEqual(profileBytes);
    expect(decryptVaultArtifact('reusable-application-answer-v1:' + questionKey,
      (getDatabase().sqlite.prepare('SELECT ciphertext FROM application_answer_library WHERE question_key = ?').get(questionKey) as { ciphertext: string }).ciphertext
    )).toEqual(answerBytes);
    expect(decryptVaultArtifact('application-answer-v1:' + application.id + ':' + applicationAnswerDigest,
      (getDatabase().sqlite.prepare('SELECT ciphertext FROM application_answer_drafts WHERE application_id = ? AND question_key = ?').get(application.id, applicationQuestionKey) as { ciphertext: string }).ciphertext
    )).toEqual(applicationAnswerBytes);

    await lockVault();
    expect(await unlockVault(masterPassword)).toBe(true);
    expect(revealVaultCredential(credential.id)).toBe('Credential before data-key rotation');
    await lockVault();
    expect(unlockVaultWithRecovery(recoveryKey)).toBe(true);
    expect(revealVaultCredential(credential.id)).toBe('Credential before data-key rotation');
  });

  it('invalidates a cached data key after another Maxer process changes the vault key epoch', async () => {
    const masterPassword = 'cross-process vault key epoch';
    const account = addConnectedAccount({ platformId: 'indeed', displayName: 'Cross-process vault account' });
    await createVault(masterPassword);
    const credential = saveVaultCredential(account.id, 'Credential requiring re-unlock');
    getDatabase().sqlite.prepare('UPDATE vault_config SET updated_at = ? WHERE id = 1')
      .run(new Date(Date.now() + 1000).toISOString());

    expect(() => revealVaultCredential(credential.id)).toThrow(/changed in another Maxer process/i);
    expect(isVaultUnlocked()).toBe(false);
    expect(await unlockVault(masterPassword)).toBe(true);
    expect(revealVaultCredential(credential.id)).toBe('Credential requiring re-unlock');
  });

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
    const questionKey = 'question-' + 'a'.repeat(20);
    const reusableAnswer = 'Reviewed reusable answer that must remain encrypted.';
    const answerBytes = Buffer.from(reusableAnswer, 'utf8');
    let answerCiphertext: string;
    try { answerCiphertext = encryptVaultArtifact('reusable-application-answer-v1:' + questionKey, answerBytes); }
    finally { answerBytes.fill(0); }
    const timestamp = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO application_answer_library (question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(questionKey, answerCiphertext, timestamp, timestamp, timestamp);
    const backup = await exportVaultBackup(recoveryKey);
    const backupPayload = decryptVaultBackupPayload(backup, recoveryKey);
    expect(backupPayload.version).toBe(2);
    expect(backupPayload.reusableAnswers).toEqual([
      expect.objectContaining({ question_key: questionKey, ciphertext: answerCiphertext, reviewed_at: timestamp })
    ]);
    expect(JSON.stringify(backupPayload)).not.toContain(reusableAnswer);
    expect(JSON.stringify(backup)).not.toContain(reusableAnswer);

    expect(JSON.stringify(backup)).not.toContain(secret);
    expect(JSON.stringify(backup)).not.toContain(recoveryKey);
    expect(JSON.stringify(backup)).not.toContain('backup-user@example.com');
    await lockVault();
    getDatabase().sqlite.exec('DELETE FROM vault_credentials; DELETE FROM application_answer_library; DELETE FROM vault_config;');
    const wrongRecoveryKey = (recoveryKey[0] === 'a' ? 'b' : 'a') + recoveryKey.slice(1);
    expect(() => restoreVaultBackup(backup, wrongRecoveryKey)).toThrow('Backup could not be decrypted.');
    expect(getVaultStatus().configured).toBe(false);

    restoreVaultBackup(backup, recoveryKey);
    expect(getVaultStatus()).toMatchObject({ configured: true, unlocked: true });
    expect(revealVaultCredential(credential.id)).toBe(secret);
    expect(revealVaultCredentialDetails(credential.id)).toEqual({ username: 'backup-user@example.com', password: secret });
    const restoredAnswer = getDatabase().sqlite.prepare(
      'SELECT ciphertext FROM application_answer_library WHERE question_key = ?'
    ).get(questionKey) as { ciphertext: string };
    const restoredAnswerBytes = decryptVaultArtifact('reusable-application-answer-v1:' + questionKey, restoredAnswer.ciphertext);
    try { expect(restoredAnswerBytes.toString('utf8')).toBe(reusableAnswer); }
    finally { restoredAnswerBytes.fill(0); }

    await lockVault();
    expect(unlockVaultWithRecovery(recoveryKey)).toBe(true);
    expect(revealVaultCredential(credential.id)).toBe(secret);
  });

  it('restores version-1 Vault payloads created before reusable answers were included', async () => {
    const recoveryKey = await createVault('legacy vault backup master password');
    const backup = await exportVaultBackup(recoveryKey);
    const legacyPayload = decryptVaultBackupPayload(backup, recoveryKey);
    delete legacyPayload.reusableAnswers;
    legacyPayload.version = 1;
    const legacyBackup = encryptVaultBackupPayload(backup, legacyPayload, recoveryKey);

    await lockVault();
    getDatabase().sqlite.exec('DELETE FROM vault_config;');
    restoreVaultBackup(legacyBackup, recoveryKey);

    expect(getVaultStatus()).toMatchObject({ configured: true, unlocked: true });
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM application_answer_library').get())
      .toEqual({ count: 0 });
  });

  it('rejects reusable-answer ciphertext that does not authenticate with the restored Vault key', async () => {
    const recoveryKey = await createVault('invalid reusable answer backup master password');
    const questionKey = 'question-' + 'b'.repeat(20);
    const timestamp = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO application_answer_library (question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(questionKey, 'not-an-encrypted-vault-envelope', timestamp, timestamp, timestamp);
    const backup = await exportVaultBackup(recoveryKey);
    const payload = decryptVaultBackupPayload(backup, recoveryKey);
    const reusableAnswers = payload.reusableAnswers as Array<Record<string, unknown>>;
    reusableAnswers[0]!.ciphertext = 'not-an-encrypted-vault-envelope';
    const invalidBackup = encryptVaultBackupPayload(backup, payload, recoveryKey);

    await lockVault();
    getDatabase().sqlite.exec('DELETE FROM application_answer_library; DELETE FROM vault_config;');
    expect(() => restoreVaultBackup(invalidBackup, recoveryKey))
      .toThrow('Backup contains invalid encrypted reusable answers.');
    expect(getVaultStatus().configured).toBe(false);
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM application_answer_library').get())
      .toEqual({ count: 0 });
  });

  it('rejects a tampered backup and does not initialize a vault', async () => {
    const recoveryKey = await createVault('yet another strong master password');
    const backup = await exportVaultBackup(recoveryKey);
    await lockVault();
    getDatabase().sqlite.exec('DELETE FROM vault_config;');
    const tampered = { ...backup, encrypted: String(backup.encrypted) + 'x' };

    expect(() => restoreVaultBackup(tampered, recoveryKey)).toThrow(Error);
    expect(getVaultStatus().configured).toBe(false);
  });
});
