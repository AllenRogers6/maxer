import {
  createCipheriv,
  createHash,
  createDecipheriv,
  hkdfSync,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual
} from 'node:crypto';
import { z } from 'zod';
import { getDatabase } from './db/index.js';
import { getVaultIdleTimeoutMs } from './security-settings.js';

const KDF = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 } as const;
const MAX_REUSABLE_APPLICATION_ANSWER_BYTES = 40 * 1024;
type VaultKdfParameters = { N: number; r: number; p: number; maxmem: number };
const REAUTH_TIMEOUT_MS = 60 * 1000;
const MAX_UNLOCK_ATTEMPTS = 5;
const UNLOCK_WINDOW_MS = 15 * 60 * 1000;
const WRAP_AAD = Buffer.from('maxer-vault-data-key-v1');
const BACKUP_AAD = Buffer.from('maxer-vault-backup-v1');


const backupPayloadV1Schema = z.object({
  format: z.literal('maxer-vault-backup-payload'),
  version: z.literal(1),
  config: z.object({
    id: z.literal(1),
    version: z.literal(1),
    master_salt: z.string().max(64),
    master_wrapped_key: z.string().max(4096),
    recovery_salt: z.string().max(64),
    recovery_wrapped_key: z.string().max(4096),
    created_at: z.string().max(64),
    updated_at: z.string().max(64),
    kdf_algorithm: z.literal('scrypt').optional(),
    kdf_version: z.number().int().min(1).max(1).optional(),
    scrypt_n: z.number().int().optional(),
    scrypt_r: z.number().int().optional(),
    scrypt_p: z.number().int().optional(),
    scrypt_maxmem: z.number().int().optional()
  }).strict(),
  accounts: z.array(z.object({
    id: z.string().min(1).max(64),
    platform_id: z.string().min(1).max(64),
    display_name: z.string().min(1).max(120),
    login_identifier: z.string().max(320).nullable().optional(),
    status: z.enum(['not_connected', 'connected', 'needs_attention', 'disabled']).optional(),
    notes: z.string().max(1000).nullable().optional(),
    created_at: z.string().max(64),
    updated_at: z.string().max(64)
  }).strict()).max(1000),
  credentials: z.array(z.object({
    id: z.string().min(1).max(64),
    account_id: z.string().min(1).max(64),
    ciphertext: z.string().min(1).max(100000),
    created_at: z.string().max(64),
    updated_at: z.string().max(64)
  }).strict()).max(1000),
  browserProfiles: z.array(z.object({
    account_id: z.string().min(1).max(64),
    driver: z.enum(['playwright', 'nodriver']),
    ciphertext: z.string().min(1).max(75 * 1024 * 1024),
    snapshot_bytes: z.number().int().min(0).max(50 * 1024 * 1024),
    last_used_at: z.string().max(64).nullable(),
    created_at: z.string().max(64),
    updated_at: z.string().max(64)
  }).strict()).max(1000).optional()
}).strict();

const reusableApplicationAnswerSchema = z.object({
  question_key: z.string().regex(/^question-[a-f0-9]{20}$/),
  ciphertext: z.string().min(1).max(60_000),
  reviewed_at: z.string().max(64),
  created_at: z.string().max(64),
  updated_at: z.string().max(64)
}).strict();

const backupPayloadSchema = z.discriminatedUnion('version', [
  backupPayloadV1Schema,
  backupPayloadV1Schema.extend({
    version: z.literal(2),
    reusableAnswers: z.array(reusableApplicationAnswerSchema).max(1000)
  }).strict()
]);
type CipherEnvelope = { v: 1; n: string; t: string; c: string };
type VaultConfig = {
  id: number;
  version: number;
  master_salt: string;
  master_wrapped_key: string;
  recovery_salt: string;
  recovery_wrapped_key: string;
  created_at: string;
  updated_at: string;
  kdf_algorithm: string;
  kdf_version: number;
  scrypt_n: number;
  scrypt_r: number;
  scrypt_p: number;
  scrypt_maxmem: number;
};

let dataKey: Buffer | null = null;
let unlockedConfigUpdatedAt: string | null = null;
let lastActivity = 0;
let recentAuthUntil = 0;
let autoLockTimer: NodeJS.Timeout | undefined;
const vaultLockHandlers = new Set<() => Promise<void> | void>();

function getVaultKdfParameters(config?: Partial<VaultConfig>): VaultKdfParameters {
  const algorithm = config?.kdf_algorithm ?? 'scrypt';
  const version = config?.kdf_version ?? 1;
  const parameters = {
    N: config?.scrypt_n ?? KDF.N,
    r: config?.scrypt_r ?? KDF.r,
    p: config?.scrypt_p ?? KDF.p,
    maxmem: config?.scrypt_maxmem ?? KDF.maxmem
  };
  if (algorithm !== 'scrypt' || version !== 1 ||
      !Number.isInteger(parameters.N) || parameters.N < 16384 || parameters.N > 524288 ||
      (parameters.N & (parameters.N - 1)) !== 0 ||
      !Number.isInteger(parameters.r) || parameters.r < 1 || parameters.r > 32 ||
      !Number.isInteger(parameters.p) || parameters.p < 1 || parameters.p > 8 ||
      !Number.isInteger(parameters.maxmem) || parameters.maxmem < 32 * 1024 * 1024 || parameters.maxmem > 1024 * 1024 * 1024) {
    throw new Error('The vault key-derivation parameters are invalid or unsupported.');
  }
  return parameters;
}

function deriveScrypt(password: string, salt: Buffer, parameters: VaultKdfParameters = KDF): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 32, parameters, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

function deriveRecoveryKey(recoveryKey: string, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(recoveryKey, 'base64url'), salt, Buffer.from('maxer-vault-recovery-v1'), 32));
}

function deriveBackupKey(recoveryKey: string, salt: Buffer): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(recoveryKey, 'base64url'), salt, Buffer.from('maxer-vault-backup-v1'), 32));
}

function isRecoveryKey(value: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(value) && Buffer.from(value, 'base64url').length === 32;
}

function seal(key: Buffer, plaintext: Buffer, aad: Buffer): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(aad);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const envelope: CipherEnvelope = {
    v: 1,
    n: nonce.toString('base64url'),
    t: cipher.getAuthTag().toString('base64url'),
    c: ciphertext.toString('base64url')
  };
  return JSON.stringify(envelope);
}

function unseal(value: string, key: Buffer, aad: Buffer): Buffer {
  const parsed = JSON.parse(value) as Partial<CipherEnvelope>;
  if (parsed.v !== 1 || typeof parsed.n !== 'string' || typeof parsed.t !== 'string' || typeof parsed.c !== 'string') {
    throw new Error('Invalid encrypted vault data.');
  }
  const nonce = Buffer.from(parsed.n, 'base64url');
  const tag = Buffer.from(parsed.t, 'base64url');
  const ciphertext = Buffer.from(parsed.c, 'base64url');
  if (nonce.length !== 12 || tag.length !== 16 || ciphertext.length > 100 * 1024 * 1024) {
    throw new Error('Invalid encrypted vault data.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, nonce);
  decipher.setAAD(aad);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

function readConfig(): VaultConfig | undefined {
  return getDatabase().sqlite.prepare('SELECT * FROM vault_config WHERE id = 1').get() as VaultConfig | undefined;
}

function audit(eventType: string, entityId?: string): void {
  getDatabase().sqlite.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), eventType, entityId ? 'vault_credential' : 'vault', entityId ?? null, new Date().toISOString());
}

function armAutoLock(): void {
  if (autoLockTimer) clearTimeout(autoLockTimer);
  autoLockTimer = undefined;
  const timeoutMs = getVaultIdleTimeoutMs();
  if (timeoutMs === 0) return;
  autoLockTimer = setTimeout(() => { void lockVault(); }, timeoutMs);
  autoLockTimer.unref?.();
}

function clearUnlockedKey(): void {
  if (autoLockTimer) clearTimeout(autoLockTimer);
  autoLockTimer = undefined;
  dataKey?.fill(0);
  dataKey = null;
  unlockedConfigUpdatedAt = null;
  lastActivity = 0;
  recentAuthUntil = 0;
}

function nextVaultConfigTimestamp(previous?: string | null): string {
  const previousMs = previous ? Date.parse(previous) : 0;
  return new Date(Math.max(Date.now(), Number.isFinite(previousMs) ? previousMs + 1 : 0)).toISOString();
}

function setUnlockedKey(key: Buffer, expectedUpdatedAt: string): void {
  clearUnlockedKey();
  const currentUpdatedAt = readConfig()?.updated_at ?? null;
  if (!currentUpdatedAt || currentUpdatedAt !== expectedUpdatedAt) {
    throw new Error('Vault configuration changed during unlock. Unlock it again.');
  }
  dataKey = Buffer.from(key);
  unlockedConfigUpdatedAt = currentUpdatedAt;
  lastActivity = Date.now();
  recentAuthUntil = Date.now() + REAUTH_TIMEOUT_MS;
  armAutoLock();
}

function isUnlockedKeyCurrent(): boolean {
  if (!dataKey) return false;
  const current = getDatabase().sqlite.prepare('SELECT updated_at FROM vault_config WHERE id = 1').get() as { updated_at: string } | undefined;
  if (current?.updated_at === unlockedConfigUpdatedAt) return true;
  clearUnlockedKey();
  return false;
}

function activeKey(): Buffer {
  if (!dataKey) throw new Error('Vault is locked.');
  if (!isUnlockedKeyCurrent()) throw new Error('The vault was changed in another Maxer process. Unlock it again.');
  const timeoutMs = getVaultIdleTimeoutMs();
  if (timeoutMs > 0 && Date.now() - lastActivity >= timeoutMs) {
    lastActivity = Date.now();
    void lockVault();
    throw new Error('Vault is locked.');
  }
  lastActivity = Date.now();
  armAutoLock();
  return dataKey;
}

function recentKey(): Buffer {
  const key = activeKey();
  if (recentAuthUntil <= Date.now()) throw new Error('Re-authenticate to reveal, copy, export, or delete credentials.');
  return key;
}

function checkAttemptLimit(): void {
  const row = getDatabase().sqlite.prepare('SELECT window_started_at, attempts FROM vault_unlock_attempts WHERE id = 1').get() as { window_started_at: string; attempts: number } | undefined;
  if (row && Date.now() - Date.parse(row.window_started_at) < UNLOCK_WINDOW_MS && row.attempts >= MAX_UNLOCK_ATTEMPTS) {
    throw new Error('Too many vault attempts. Wait 15 minutes before trying again.');
  }
}

function recordFailedAttempt(): void {
  const client = getDatabase().sqlite;
  const now = Date.now();
  const row = client.prepare('SELECT window_started_at, attempts FROM vault_unlock_attempts WHERE id = 1').get() as { window_started_at: string; attempts: number } | undefined;
  const active = row && now - Date.parse(row.window_started_at) < UNLOCK_WINDOW_MS;
  client.prepare('INSERT INTO vault_unlock_attempts (id, window_started_at, attempts) VALUES (1, ?, 1) ON CONFLICT(id) DO UPDATE SET window_started_at = excluded.window_started_at, attempts = ?')
    .run(active ? row.window_started_at : new Date(now).toISOString(), active ? row.attempts + 1 : 1);
}

function clearFailedAttempts(): void {
  getDatabase().sqlite.prepare('DELETE FROM vault_unlock_attempts WHERE id = 1').run();
}

function verifyWrappedKey(wrapped: string, wrappingKey: Buffer): Buffer | null {
  try {
    const key = unseal(wrapped, wrappingKey, WRAP_AAD);
    return key.length === 32 ? key : (key.fill(0), null);
  } catch {
    return null;
  }
}

export function isVaultConfigured(): boolean {
  return Boolean(readConfig());
}

export function isVaultUnlocked(): boolean {
  if (dataKey && !isUnlockedKeyCurrent()) return false;
  const timeoutMs = getVaultIdleTimeoutMs();
  if (dataKey && timeoutMs > 0 && Date.now() - lastActivity >= timeoutMs) void lockVault();
  return Boolean(dataKey);
}

export function refreshVaultAutoLock(): void {
  if (!dataKey) return;
  const timeoutMs = getVaultIdleTimeoutMs();
  if (timeoutMs > 0 && Date.now() - lastActivity >= timeoutMs) {
    void lockVault();
    return;
  }
  armAutoLock();
}

export function getVaultStatus(): {
  configured: boolean;
  unlocked: boolean;
  idleTimeoutSeconds: number;
  credentials: Array<{ id: string; accountId: string; accountName: string; platformName: string; updatedAt: string }>;
} {
  const client = getDatabase().sqlite;
  const credentials = client.prepare(
    'SELECT vc.id, vc.account_id AS accountId, ca.display_name AS accountName, ap.display_name AS platformName, vc.updated_at AS updatedAt FROM vault_credentials vc JOIN connected_accounts ca ON ca.id = vc.account_id JOIN application_platforms ap ON ap.id = ca.platform_id ORDER BY ca.display_name COLLATE NOCASE'
  ).all() as Array<{ id: string; accountId: string; accountName: string; platformName: string; updatedAt: string }>;
  return { configured: isVaultConfigured(), unlocked: isVaultUnlocked(), idleTimeoutSeconds: getVaultIdleTimeoutMs() / 1000, credentials };
}

export async function createVault(masterPassword: string): Promise<string> {
  if (masterPassword.length < 12 || masterPassword.length > 1024) throw new Error('Use a master password between 12 and 1024 characters.');
  const client = getDatabase().sqlite;
  if (readConfig()) throw new Error('The vault has already been initialized.');
  const masterSalt = randomBytes(16);
  const recoverySalt = randomBytes(16);
  const key = randomBytes(32);
  const recoveryKey = randomBytes(32).toString('base64url');
  const masterWrappingKey = await deriveScrypt(masterPassword, masterSalt);
  const recoveryWrappingKey = deriveRecoveryKey(recoveryKey, recoverySalt);
  const now = new Date().toISOString();
  try {
    client.prepare('INSERT INTO vault_config (id, version, master_salt, master_wrapped_key, recovery_salt, recovery_wrapped_key, kdf_algorithm, kdf_version, scrypt_n, scrypt_r, scrypt_p, scrypt_maxmem, created_at, updated_at) VALUES (1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(masterSalt.toString('base64url'), seal(masterWrappingKey, key, WRAP_AAD), recoverySalt.toString('base64url'), seal(recoveryWrappingKey, key, WRAP_AAD), 'scrypt', 1, KDF.N, KDF.r, KDF.p, KDF.maxmem, now, now);
  } finally {
    masterWrappingKey.fill(0);
    recoveryWrappingKey.fill(0);
  }
  try { setUnlockedKey(key, now); }
  finally { key.fill(0); }
  audit('vault_initialized');
  return recoveryKey;
}

export async function unlockVault(masterPassword: string): Promise<boolean> {
  checkAttemptLimit();
  const config = readConfig();
  if (!config) throw new Error('Vault has not been initialized.');
  const wrappingKey = await deriveScrypt(masterPassword, Buffer.from(config.master_salt, 'base64url'), getVaultKdfParameters(config));
  const key = verifyWrappedKey(config.master_wrapped_key, wrappingKey);
  wrappingKey.fill(0);
  if (!key) {
    recordFailedAttempt();
    return false;
  }
  clearFailedAttempts();
  try { setUnlockedKey(key, config.updated_at); }
  finally { key.fill(0); }
  audit('vault_unlocked');
  return true;
}

export function unlockVaultWithRecovery(recoveryKey: string): boolean {
  checkAttemptLimit();
  if (!isRecoveryKey(recoveryKey)) {
    recordFailedAttempt();
    return false;
  }
  const config = readConfig();
  if (!config) throw new Error('Vault has not been initialized.');
  const wrappingKey = deriveRecoveryKey(recoveryKey, Buffer.from(config.recovery_salt, 'base64url'));
  const key = verifyWrappedKey(config.recovery_wrapped_key, wrappingKey);
  wrappingKey.fill(0);
  if (!key) {
    recordFailedAttempt();
    return false;
  }
  clearFailedAttempts();
  setUnlockedKey(key, config.updated_at);
  key.fill(0);
  audit('vault_recovered');
  return true;
}

export async function reauthenticateVault(masterPassword: string): Promise<boolean> {
  const current = activeKey();
  checkAttemptLimit();
  const config = readConfig();
  if (!config) return false;
  const wrappingKey = await deriveScrypt(masterPassword, Buffer.from(config.master_salt, 'base64url'), getVaultKdfParameters(config));
  const candidate = verifyWrappedKey(config.master_wrapped_key, wrappingKey);
  wrappingKey.fill(0);
  if (!candidate) {
    recordFailedAttempt();
    return false;
  }
  const valid = timingSafeEqual(current, candidate);
  candidate.fill(0);
  if (!valid) {
    recordFailedAttempt();
    return false;
  }
  clearFailedAttempts();
  recentAuthUntil = Date.now() + REAUTH_TIMEOUT_MS;
  audit('vault_reauthenticated');
  return true;
}

export async function changeVaultMasterPassword(masterPassword: string): Promise<void> {
  if (masterPassword.length < 12 || masterPassword.length > 1024) throw new Error('Use a master password between 12 and 1024 characters.');
  const key = recentKey();
  const config = readConfig();
  if (!config) throw new Error('Vault has not been initialized.');
  if (unlockedConfigUpdatedAt !== config.updated_at) {
    throw new Error('Vault configuration changed in another Maxer process. Unlock and retry.');
  }
  const salt = randomBytes(16);
  const updatedAt = nextVaultConfigTimestamp(config.updated_at);
  const wrappingKey = await deriveScrypt(masterPassword, salt, getVaultKdfParameters(config));
  try {
    const changed = getDatabase().sqlite.prepare('UPDATE vault_config SET master_salt = ?, master_wrapped_key = ?, updated_at = ? WHERE id = 1 AND updated_at = ?')
      .run(salt.toString('base64url'), seal(wrappingKey, key, WRAP_AAD), updatedAt, config.updated_at).changes;
    if (changed !== 1) throw new Error('Vault configuration changed in another Maxer process. Unlock and retry.');
  } finally {
    wrappingKey.fill(0);
  }
  unlockedConfigUpdatedAt = updatedAt;
  recentAuthUntil = Date.now() + REAUTH_TIMEOUT_MS;
  audit('vault_master_password_changed');
}

function credentialRow(id: string): { id: string; account_id: string; ciphertext: string } | undefined {
  return getDatabase().sqlite.prepare('SELECT id, account_id, ciphertext FROM vault_credentials WHERE id = ?').get(id) as { id: string; account_id: string; ciphertext: string } | undefined;
}

function decodeCredential(id: string, ciphertext: string, key: Buffer): { username: string | null; password: string } {
  const plaintext = unseal(ciphertext, key, Buffer.from('maxer-vault-credential-v1:' + id));
  try {
    const value = JSON.parse(plaintext.toString('utf8')) as { username?: unknown; password?: unknown };
    if (typeof value.password !== 'string' || (value.username !== undefined && value.username !== null && typeof value.username !== 'string')) {
      throw new Error('Credential data is invalid.');
    }
    return { username: typeof value.username === 'string' ? value.username : null, password: value.password };
  } finally {
    plaintext.fill(0);
  }
}

function encodeCredential(id: string, username: string | null, password: string, key: Buffer): string {
  const plaintext = Buffer.from(JSON.stringify({ username, password }), 'utf8');
  try {
    return seal(key, plaintext, Buffer.from('maxer-vault-credential-v1:' + id));
  } finally {
    plaintext.fill(0);
  }
}

export function saveVaultCredential(accountId: string, password: string, username?: string): { id: string; accountId: string; updatedAt: string } {
  const key = activeKey();
  if (!accountId || accountId.length > 64 || password.length < 1 || password.length > 2048 || (username !== undefined && username.length > 320)) {
    throw new Error('Enter a valid account, username, and password.');
  }
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM connected_accounts WHERE id = ?').get(accountId)) throw new Error('Select a saved account.');
  const existing = client.prepare('SELECT id, ciphertext FROM vault_credentials WHERE account_id = ?').get(accountId) as { id: string; ciphertext: string } | undefined;
  const id = existing?.id ?? randomUUID();
  const existingUsername = existing && username === undefined ? decodeCredential(id, existing.ciphertext, key).username : null;
  const normalizedUsername = username === undefined ? existingUsername : username.trim() || null;
  const ciphertext = encodeCredential(id, normalizedUsername, password, key);
  const now = new Date().toISOString();
  if (existing) {
    client.prepare('UPDATE vault_credentials SET ciphertext = ?, updated_at = ? WHERE id = ?').run(ciphertext, now, id);
  } else {
    client.prepare('INSERT INTO vault_credentials (id, account_id, ciphertext, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, accountId, ciphertext, now, now);
  }
  audit(existing ? 'vault_credential_updated' : 'vault_credential_added', id);
  return { id, accountId, updatedAt: now };
}

export function updateVaultCredential(id: string, password: string, username?: string): { id: string; accountId: string; updatedAt: string } {
  const key = activeKey();
  if (!id || id.length > 64 || password.length < 1 || password.length > 2048 || (username !== undefined && username.length > 320)) {
    throw new Error('Enter a valid username and password.');
  }
  const client = getDatabase().sqlite;
  const row = credentialRow(id);
  if (!row) throw new Error('Credential was not found.');
  const existingUsername = username === undefined ? decodeCredential(id, row.ciphertext, key).username : null;
  const normalizedUsername = username === undefined ? existingUsername : username.trim() || null;
  const ciphertext = encodeCredential(id, normalizedUsername, password, key);
  const now = new Date().toISOString();
  client.prepare('UPDATE vault_credentials SET ciphertext = ?, updated_at = ? WHERE id = ?').run(ciphertext, now, id);
  audit('vault_credential_updated', id);
  return { id, accountId: row.account_id, updatedAt: now };
}

export function revealVaultCredentialDetails(id: string): { username: string | null; password: string } {
  const key = recentKey();
  const row = credentialRow(id);
  if (!row) throw new Error('Credential was not found.');
  const value = decodeCredential(row.id, row.ciphertext, key);
  audit('vault_credential_revealed', id);
  return value;
}

export function revealVaultCredential(id: string): string {
  return revealVaultCredentialDetails(id).password;
}

export function removeVaultCredentialForAccount(accountId: string): void {
  const row = getDatabase().sqlite.prepare('SELECT id FROM vault_credentials WHERE account_id = ?').get(accountId) as { id: string } | undefined;
  if (!row) return;
  recentKey();
  getDatabase().sqlite.prepare('DELETE FROM vault_credentials WHERE id = ?').run(row.id);
  audit('vault_credential_deleted', row.id);
}

export function deleteVaultCredential(id: string): boolean {
  recentKey();
  const changes = getDatabase().sqlite.prepare('DELETE FROM vault_credentials WHERE id = ?').run(id).changes;
  if (changes) audit('vault_credential_deleted', id);
  return changes > 0;
}

export function registerVaultLockHandler(handler: () => Promise<void> | void): () => void {
  vaultLockHandlers.add(handler);
  return () => vaultLockHandlers.delete(handler);
}

export async function lockVault(): Promise<void> {
  const wasUnlocked = Boolean(dataKey);
  if (autoLockTimer) clearTimeout(autoLockTimer);
  autoLockTimer = undefined;
  if (wasUnlocked && vaultLockHandlers.size) {
    lastActivity = Date.now();
    await Promise.allSettled([...vaultLockHandlers].map(async (handler) => handler()));
  }
  clearUnlockedKey();
  if (wasUnlocked) audit('vault_locked');
}

export async function exportVaultBackup(recoveryKey: string): Promise<Record<string, unknown>> {
  recentKey();
  if (!isRecoveryKey(recoveryKey)) {
    checkAttemptLimit();
    recordFailedAttempt();
    throw new Error('Enter a valid recovery key.');
  }
  const client = getDatabase().sqlite;
  const config = readConfig();
  if (!config) throw new Error('Vault has not been initialized.');
  const recoveryWrappingKey = deriveRecoveryKey(recoveryKey, Buffer.from(config.recovery_salt, 'base64url'));
  const recoveredKey = verifyWrappedKey(config.recovery_wrapped_key, recoveryWrappingKey);
  recoveryWrappingKey.fill(0);
  if (!recoveredKey || !timingSafeEqual(recoveredKey, activeKey())) {
    recoveredKey?.fill(0);
    checkAttemptLimit();
    recordFailedAttempt();
    throw new Error('Recovery key is incorrect.');
  }
  clearFailedAttempts();
  recoveredKey.fill(0);
  const credentials = client.prepare('SELECT id, account_id, ciphertext, created_at, updated_at FROM vault_credentials ORDER BY created_at').all();
  const accounts = client.prepare(
    'SELECT ca.id, ca.platform_id, ca.display_name, ca.login_identifier, ca.status, ca.notes, ca.created_at, ca.updated_at FROM connected_accounts ca WHERE EXISTS (SELECT 1 FROM vault_credentials vc WHERE vc.account_id = ca.id) OR EXISTS (SELECT 1 FROM browser_profiles bp WHERE bp.account_id = ca.id) ORDER BY ca.id'
  ).all();
  const browserProfiles = client.prepare(
    'SELECT account_id, driver, ciphertext, snapshot_bytes, last_used_at, created_at, updated_at FROM browser_profiles ORDER BY created_at'
  ).all();
  const reusableAnswers = client.prepare(
    'SELECT question_key, ciphertext, reviewed_at, created_at, updated_at FROM application_answer_library ORDER BY question_key'
  ).all();
  const payload = { format: 'maxer-vault-backup-payload', version: 2, config, credentials, accounts, browserProfiles, reusableAnswers };
  const salt = randomBytes(16);
  const backupKey = deriveBackupKey(recoveryKey, salt);
  try {
    const encrypted = seal(backupKey, Buffer.from(JSON.stringify(payload), 'utf8'), BACKUP_AAD);
    audit('vault_backup_exported');
    return { format: 'maxer-encrypted-vault-backup', version: 1, kdf: 'HKDF-SHA256', salt: salt.toString('base64url'), encrypted };
  } finally {
    backupKey.fill(0);
  }
}

export function restoreVaultBackup(backup: unknown, recoveryKey: string): void {
  const client = getDatabase().sqlite;
  checkAttemptLimit();
  if (readConfig()) throw new Error('A new vault is required before restoring a backup.');
  if (!isRecoveryKey(recoveryKey)) {
    recordFailedAttempt();
    throw new Error('A valid recovery key is required.');
  }
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)) throw new Error('Invalid vault backup.');
  const outer = backup as Record<string, unknown>;
  if (outer.format !== 'maxer-encrypted-vault-backup' || outer.version !== 1 || outer.kdf !== 'HKDF-SHA256' || typeof outer.salt !== 'string' || typeof outer.encrypted !== 'string' || outer.encrypted.length > 100 * 1024 * 1024) {
    throw new Error('Invalid vault backup.');
  }
  const salt = Buffer.from(outer.salt, 'base64url');
  if (salt.length !== 16) throw new Error('Invalid vault backup.');
  const backupKey = deriveBackupKey(recoveryKey, salt);
  let plaintext: Buffer;
  try {
    plaintext = unseal(outer.encrypted, backupKey, BACKUP_AAD);
  } catch {
    backupKey.fill(0);
    recordFailedAttempt();
    throw new Error('Backup could not be decrypted. Check the recovery key and file.');
  }
  backupKey.fill(0);
  let payloadValue: unknown;
  try {
    payloadValue = JSON.parse(plaintext.toString('utf8'));
  } catch {
    plaintext.fill(0);
    throw new Error('Invalid vault backup.');
  }
  plaintext.fill(0);
  const parsedPayload = backupPayloadSchema.safeParse(payloadValue);
  if (!parsedPayload.success) throw new Error('Invalid vault backup.');
  const payload = parsedPayload.data;
  const reusableAnswers = 'reusableAnswers' in payload ? payload.reusableAnswers : [];
  const config = payload.config;
  const masterSalt = Buffer.from(config.master_salt, 'base64url');
  const recoverySalt = Buffer.from(config.recovery_salt, 'base64url');
  if (masterSalt.length !== 16 || recoverySalt.length !== 16) throw new Error('Invalid vault backup.');
  const recoveryWrappingKey = deriveRecoveryKey(recoveryKey, recoverySalt);
  const restoredDataKey = verifyWrappedKey(config.recovery_wrapped_key, recoveryWrappingKey);
  recoveryWrappingKey.fill(0);
  if (!restoredDataKey) {
    recordFailedAttempt();
    throw new Error('Backup recovery key is incorrect.');
  }
  clearFailedAttempts();
  const accountIds = new Set<string>();
  for (const account of payload.accounts) {
    if (!account || typeof account.id !== 'string' || account.id.length > 64 || typeof account.platform_id !== 'string' || typeof account.display_name !== 'string' || typeof account.created_at !== 'string' || typeof account.updated_at !== 'string') {
      restoredDataKey.fill(0);
      throw new Error('Invalid account data in backup.');
    }
    accountIds.add(account.id);
  }
  const browserProfileIds = new Set<string>();
  for (const profile of payload.browserProfiles ?? []) {
    if (!profile || !accountIds.has(profile.account_id) || browserProfileIds.has(profile.account_id) ||
        !['playwright', 'nodriver'].includes(profile.driver) || profile.snapshot_bytes < 0 ||
        profile.snapshot_bytes > 50 * 1024 * 1024 || typeof profile.ciphertext !== 'string') {
      restoredDataKey.fill(0);
      throw new Error('Invalid browser profile data in backup.');
    }
    browserProfileIds.add(profile.account_id);
    let snapshot: Buffer | undefined;
    try {
      snapshot = unseal(
        profile.ciphertext,
        restoredDataKey,
        Buffer.from('maxer-vault-artifact-v1:browser-profile-v1:' + profile.account_id)
      );
      if (snapshot.length !== profile.snapshot_bytes) throw new Error('Invalid browser profile snapshot.');
    } catch {
      restoredDataKey.fill(0);
      throw new Error('Backup contains an invalid encrypted browser profile.');
    } finally {
      snapshot?.fill(0);
    }
  }
  const credentialIds = new Set<string>();
  for (const credential of payload.credentials) {
    if (!credential || typeof credential.id !== 'string' || credential.id.length > 64 || typeof credential.account_id !== 'string' || typeof credential.ciphertext !== 'string' || credential.ciphertext.length > 100000 || !accountIds.has(credential.account_id) || credentialIds.has(credential.id)) {
      restoredDataKey.fill(0);
      throw new Error('Invalid credential data in backup.');
    }
    credentialIds.add(credential.id);
    let secret: Buffer | undefined;
    try {
      secret = unseal(credential.ciphertext, restoredDataKey, Buffer.from('maxer-vault-credential-v1:' + credential.id));
      const value = JSON.parse(secret.toString('utf8')) as { username?: unknown; password?: unknown };
      if (typeof value.password !== 'string' || (value.username !== undefined && value.username !== null && typeof value.username !== 'string')) throw new Error('Invalid credential.');
    } catch {
      restoredDataKey.fill(0);
      throw new Error('Backup contains invalid encrypted credentials.');
    } finally {
      secret?.fill(0);
    }
  }
  const reusableQuestionKeys = new Set<string>();
  for (const answer of reusableAnswers) {
    if (reusableQuestionKeys.has(answer.question_key)) {
      restoredDataKey.fill(0);
      throw new Error('Duplicate reusable answer in backup.');
    }
    reusableQuestionKeys.add(answer.question_key);
    let plaintext: Buffer | undefined;
    try {
      plaintext = unseal(
        answer.ciphertext,
        restoredDataKey,
        Buffer.from('maxer-vault-artifact-v1:reusable-application-answer-v1:' + answer.question_key)
      );
      if (plaintext.length > MAX_REUSABLE_APPLICATION_ANSWER_BYTES) throw new Error('Reusable answer exceeds its restore safety limit.');
    } catch {
      restoredDataKey.fill(0);
      throw new Error('Backup contains invalid encrypted reusable answers.');
    } finally {
      plaintext?.fill(0);
    }
  }
  for (const account of payload.accounts) {
    if (!client.prepare('SELECT 1 FROM application_platforms WHERE id = ?').get(account.platform_id)) {
      restoredDataKey.fill(0);
      throw new Error('Backup refers to an unsupported platform. Restore account metadata first.');
    }
  }
  const now = new Date().toISOString();
  const restoredUpdatedAt = nextVaultConfigTimestamp(config.updated_at ?? now);
  try {
    client.transaction(() => {
      for (const account of payload.accounts) {
        const existing = client.prepare('SELECT platform_id FROM connected_accounts WHERE id = ?').get(account.id) as { platform_id: string } | undefined;
        if (existing && existing.platform_id !== account.platform_id) throw new Error('An account ID conflicts with this workspace.');
        client.prepare('INSERT OR IGNORE INTO connected_accounts (id, platform_id, display_name, login_identifier, status, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(account.id, account.platform_id, account.display_name, account.login_identifier ?? null, account.status ?? 'not_connected', account.notes ?? null, account.created_at, account.updated_at);
      }
      client.prepare('INSERT INTO vault_config (id, version, master_salt, master_wrapped_key, recovery_salt, recovery_wrapped_key, kdf_algorithm, kdf_version, scrypt_n, scrypt_r, scrypt_p, scrypt_maxmem, created_at, updated_at) VALUES (1, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(config.master_salt, config.master_wrapped_key, config.recovery_salt, config.recovery_wrapped_key,
          config.kdf_algorithm ?? 'scrypt', config.kdf_version ?? 1, config.scrypt_n ?? KDF.N, config.scrypt_r ?? KDF.r,
          config.scrypt_p ?? KDF.p, config.scrypt_maxmem ?? KDF.maxmem, config.created_at ?? now, restoredUpdatedAt);
      for (const credential of payload.credentials) {
        client.prepare('INSERT INTO vault_credentials (id, account_id, ciphertext, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
          .run(credential.id, credential.account_id, credential.ciphertext, credential.created_at ?? now, credential.updated_at ?? now);
      }
      for (const profile of payload.browserProfiles ?? []) {
        client.prepare('INSERT INTO browser_profiles (account_id, driver, ciphertext, snapshot_bytes, last_used_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET driver = excluded.driver, ciphertext = excluded.ciphertext, snapshot_bytes = excluded.snapshot_bytes, last_used_at = excluded.last_used_at, updated_at = excluded.updated_at')
          .run(profile.account_id, profile.driver, profile.ciphertext, profile.snapshot_bytes, profile.last_used_at, profile.created_at, profile.updated_at);
      }
      for (const answer of reusableAnswers) {
        client.prepare('INSERT INTO application_answer_library (question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
          .run(answer.question_key, answer.ciphertext, answer.reviewed_at, answer.created_at, answer.updated_at);
      }
    })();
  } catch (error) {
    restoredDataKey.fill(0);
    throw error;
  }
  try { setUnlockedKey(restoredDataKey, restoredUpdatedAt); }
  finally { restoredDataKey.fill(0); }
  audit('vault_backup_restored');
}

export async function rotateVaultMasterPassword(masterPassword: string): Promise<void> {
  await changeVaultMasterPassword(masterPassword);
}

export async function rotateVaultDataKey(masterPassword: string, recoveryKey: string): Promise<void> {
  if (masterPassword.length < 12 || masterPassword.length > 1024 || !isRecoveryKey(recoveryKey)) {
    checkAttemptLimit();
    recordFailedAttempt();
    throw new Error('A valid master password and recovery key are required for data-key rotation.');
  }
  const previousKey = recentKey();
  const config = readConfig();
  if (!config) throw new Error('Vault has not been initialized.');
  checkAttemptLimit();
  const parameters = getVaultKdfParameters(config);
  const masterWrappingKey = await deriveScrypt(masterPassword, Buffer.from(config.master_salt, 'base64url'), parameters);
  const recoverySalt = Buffer.from(config.recovery_salt, 'base64url');
  const recoveryWrappingKey = deriveRecoveryKey(recoveryKey, recoverySalt);
  const masterCandidate = verifyWrappedKey(config.master_wrapped_key, masterWrappingKey);
  const recoveryCandidate = verifyWrappedKey(config.recovery_wrapped_key, recoveryWrappingKey);
  if (!masterCandidate || !recoveryCandidate ||
      !timingSafeEqual(masterCandidate, previousKey) || !timingSafeEqual(recoveryCandidate, previousKey)) {
    masterWrappingKey.fill(0);
    recoveryWrappingKey.fill(0);
    masterCandidate?.fill(0);
    recoveryCandidate?.fill(0);
    recordFailedAttempt();
    throw new Error('The master password or recovery key is incorrect.');
  }
  clearFailedAttempts();

  const nextKey = randomBytes(32);
  const nextMasterSalt = randomBytes(16);
  const nextRecoverySalt = randomBytes(16);
  let nextMasterWrappingKey: Buffer | undefined;
  let nextRecoveryWrappingKey: Buffer | undefined;
  try {
    const replacementMasterWrappingKey = await deriveScrypt(masterPassword, nextMasterSalt, parameters);
    const replacementRecoveryWrappingKey = deriveRecoveryKey(recoveryKey, nextRecoverySalt);
    nextMasterWrappingKey = replacementMasterWrappingKey;
    nextRecoveryWrappingKey = replacementRecoveryWrappingKey;
    const client = getDatabase().sqlite;
    const timestamp = nextVaultConfigTimestamp(config.updated_at);
    client.transaction(() => {
      const currentConfig = client.prepare('SELECT updated_at AS updatedAt FROM vault_config WHERE id = 1').get() as { updatedAt: string } | undefined;
      if (currentConfig?.updatedAt !== config.updated_at || unlockedConfigUpdatedAt !== config.updated_at) {
        throw new Error('Vault configuration changed in another Maxer process. Unlock and retry.');
      }
      const credentials = client.prepare('SELECT id, ciphertext FROM vault_credentials ORDER BY id').all() as Array<{ id: string; ciphertext: string }>;
      const profiles = client.prepare('SELECT account_id, ciphertext, snapshot_bytes FROM browser_profiles ORDER BY account_id').all() as Array<{ account_id: string; ciphertext: string; snapshot_bytes: number }>;
      const reusableAnswers = client.prepare('SELECT question_key, ciphertext FROM application_answer_library ORDER BY question_key').all() as Array<{ question_key: string; ciphertext: string }>;
      const applicationAnswers = client.prepare('SELECT application_id, question_key, ciphertext FROM application_answer_drafts ORDER BY application_id, question_key').all() as Array<{ application_id: string; question_key: string; ciphertext: string }>;

      const rotateCiphertext = (ciphertext: string, aad: Buffer, maximumBytes: number): string => {
        if (ciphertext.length > maximumBytes * 2 + 4096) throw new Error('Encrypted vault data exceeds its rotation safety limit.');
        const plaintext = unseal(ciphertext, previousKey, aad);
        try {
          if (plaintext.length > maximumBytes) throw new Error('Decrypted vault data exceeds its rotation safety limit.');
          return seal(nextKey, plaintext, aad);
        } finally {
          plaintext.fill(0);
        }
      };

      const rotatedCredentials = credentials.map((row) => ({
        id: row.id,
        ciphertext: rotateCiphertext(row.ciphertext, Buffer.from('maxer-vault-credential-v1:' + row.id), 100 * 1024)
      }));
      const rotatedProfiles = profiles.map((row) => ({
        accountId: row.account_id,
        ciphertext: rotateCiphertext(row.ciphertext, Buffer.from('maxer-vault-artifact-v1:browser-profile-v1:' + row.account_id), 50 * 1024 * 1024)
      }));
      const rotatedReusable = reusableAnswers.map((row) => ({
        questionKey: row.question_key,
        ciphertext: rotateCiphertext(row.ciphertext, Buffer.from('maxer-vault-artifact-v1:reusable-application-answer-v1:' + row.question_key), MAX_REUSABLE_APPLICATION_ANSWER_BYTES)
      }));
      const rotatedApplications = applicationAnswers.map((row) => ({
        applicationId: row.application_id,
        questionKey: row.question_key,
        ciphertext: rotateCiphertext(
          row.ciphertext,
          Buffer.from('maxer-vault-artifact-v1:application-answer-v1:' + row.application_id + ':' + createHash('sha256').update(row.question_key).digest('hex')),
          100 * 1024
        )
      }));

      const credentialUpdate = client.prepare('UPDATE vault_credentials SET ciphertext = ?, updated_at = ? WHERE id = ?');
      for (const row of rotatedCredentials) credentialUpdate.run(row.ciphertext, timestamp, row.id);
      const profileUpdate = client.prepare('UPDATE browser_profiles SET ciphertext = ?, updated_at = ? WHERE account_id = ?');
      for (const row of rotatedProfiles) profileUpdate.run(row.ciphertext, timestamp, row.accountId);
      const reusableUpdate = client.prepare('UPDATE application_answer_library SET ciphertext = ?, updated_at = ? WHERE question_key = ?');
      for (const row of rotatedReusable) reusableUpdate.run(row.ciphertext, timestamp, row.questionKey);
      const applicationUpdate = client.prepare('UPDATE application_answer_drafts SET ciphertext = ?, updated_at = ? WHERE application_id = ? AND question_key = ?');
      for (const row of rotatedApplications) applicationUpdate.run(row.ciphertext, timestamp, row.applicationId, row.questionKey);
      const configChanged = client.prepare('UPDATE vault_config SET master_salt = ?, master_wrapped_key = ?, recovery_salt = ?, recovery_wrapped_key = ?, updated_at = ? WHERE id = 1 AND updated_at = ?')
        .run(nextMasterSalt.toString('base64url'), seal(replacementMasterWrappingKey, nextKey, WRAP_AAD),
          nextRecoverySalt.toString('base64url'), seal(replacementRecoveryWrappingKey, nextKey, WRAP_AAD), timestamp, config.updated_at).changes;
      if (configChanged !== 1) throw new Error('Vault configuration changed in another Maxer process. Unlock and retry.');
    }).immediate();
    setUnlockedKey(nextKey, timestamp);
    recentAuthUntil = Date.now() + REAUTH_TIMEOUT_MS;
    audit('vault_data_key_rotated');
  } finally {
    masterWrappingKey.fill(0);
    recoveryWrappingKey.fill(0);
    masterCandidate?.fill(0);
    recoveryCandidate?.fill(0);
    nextMasterWrappingKey?.fill(0);
    nextRecoveryWrappingKey?.fill(0);
    nextKey.fill(0);
  }
}

export function encryptVaultArtifact(aad: string, bytes: Buffer): string {
  if (!/^[A-Za-z0-9:_-]{1,256}$/.test(aad) || !Buffer.isBuffer(bytes) || bytes.length > 50 * 1024 * 1024) {
    throw new Error('Invalid encrypted vault artifact.');
  }
  return seal(activeKey(), bytes, Buffer.from('maxer-vault-artifact-v1:' + aad));
}

export function decryptVaultArtifact(aad: string, ciphertext: string): Buffer {
  if (!/^[A-Za-z0-9:_-]{1,256}$/.test(aad) || typeof ciphertext !== 'string' || ciphertext.length > 75 * 1024 * 1024) {
    throw new Error('Invalid encrypted vault artifact.');
  }
  return unseal(ciphertext, activeKey(), Buffer.from('maxer-vault-artifact-v1:' + aad));
}

export function requireRecentVaultAuthentication(): void {
  recentKey();
}
