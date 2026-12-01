import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir, platform } from 'node:os';

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'binary');
const TEST_DATABASE_KEY = createHash('sha256').update('maxer:test-only:database-key:v1').digest();
let secretEncryptionKey: Buffer | null = null;

function getEncryptionDataDirectory(): string {
  const configured = process.env.MAXER_DATA_DIR?.trim();
  if (configured) return resolve(configured);
  if (platform() === 'win32') return resolve(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Maxer');
  if (platform() === 'darwin') return resolve(homedir(), 'Library', 'Application Support', 'Maxer');
  return resolve(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'maxer');
}

function encryptionExplicitlyDisabled(): boolean {
  try {
    const value = JSON.parse(readFileSync(join(getEncryptionDataDirectory(), 'database-encryption.json'), 'utf8')) as { enabled?: unknown };
    return value.enabled === false;
  } catch { return false; }
}

export function getDatabaseEncryptionKey(): Buffer | null {
  if (encryptionExplicitlyDisabled()) { secretEncryptionKey = null; delete process.env.MAXER_DATABASE_KEY; return null; }
  const value = process.env.MAXER_DATABASE_KEY?.trim();
  if (!value) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Production requires MAXER_DATABASE_KEY from Electron OS-backed storage or a deployment secret manager.');
    }
    if (process.env.NODE_ENV === 'test') {
      secretEncryptionKey = Buffer.from(TEST_DATABASE_KEY);
      return Buffer.from(TEST_DATABASE_KEY);
    }
    secretEncryptionKey = null;
    return null;
  }
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('MAXER_DATABASE_KEY must be a 256-bit hexadecimal key.');
  }
  const key = Buffer.from(value, 'hex');
  secretEncryptionKey = Buffer.from(key);
  if (process.env.NODE_ENV === 'production') delete process.env.MAXER_DATABASE_KEY;
  return key;
}

export function encryptDatabaseSecret(value: string): string {
  if (!secretEncryptionKey || secretEncryptionKey.byteLength !== 32) {
    throw new Error('Connect an OS-backed database encryption key before saving an external AI API key. Plaintext API-key storage is disabled.');
  }
  if (typeof value !== 'string' || !value.length || value.length > 512) {
    throw new Error('The external AI API key must contain 1 to 512 characters.');
  }
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', secretEncryptionKey, nonce);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const payload = Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]);
  return 'v1:' + payload.toString('base64');
}

export function decryptDatabaseSecret(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!secretEncryptionKey || secretEncryptionKey.byteLength !== 32) {
    throw new Error('The encrypted external AI API key cannot be opened because the database encryption key is unavailable.');
  }
  if (!value.startsWith('v1:')) throw new Error('The stored external AI API key uses an unsupported encryption format.');
  const payload = Buffer.from(value.slice(3), 'base64');
  if (payload.byteLength < 29 || payload.byteLength > 1024 || payload.toString('base64') !== value.slice(3)) {
    throw new Error('The stored external AI API key is malformed.');
  }
  const nonce = payload.subarray(0, 12);
  const tag = payload.subarray(12, 28);
  const ciphertext = payload.subarray(28);
  try {
    const decipher = createDecipheriv('aes-256-gcm', secretEncryptionKey, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('The stored external AI API key failed its integrity check.');
  }
}

export function configureDatabaseEncryption(database: {
  pragma(source: string, options?: { simple?: boolean }): unknown;
  key(key: Buffer): unknown;
  prepare(source: string): { get(): unknown };
}, key: Buffer): void {
  if (!Buffer.isBuffer(key) || key.byteLength !== 32) {
    throw new Error('The database encryption key must be exactly 256 bits.');
  }
  database.pragma("cipher = 'sqlcipher'");
  database.pragma('legacy = 4');
  database.key(key);
  database.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
}

export function hasPlaintextSqliteHeader(path: string): boolean {
  if (!existsSync(path)) return false;
  const fd = openSync(path, 'r');
  try {
    const header = Buffer.alloc(SQLITE_HEADER.length);
    const bytesRead = readSync(fd, header, 0, header.length, 0);
    return bytesRead === SQLITE_HEADER.length && header.equals(SQLITE_HEADER);
  } finally {
    closeSync(fd);
  }
}

export function encryptPlaintextDatabase(
  path: string,
  Database: new (path: string) => {
    pragma(source: string, options?: { simple?: boolean }): unknown;
    rekey(key: Buffer): unknown;
    close(): void;
    prepare(source: string): { get(): unknown };
  },
  key: Buffer
): void {
  if (!hasPlaintextSqliteHeader(path)) return;
  const database = new Database(path);
  try {
    database.pragma("cipher = 'sqlcipher'");
    database.pragma('legacy = 4');
    database.rekey(key);
    database.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
    const integrity = database.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error('Encrypted database integrity verification failed.');
  } finally {
    database.close();
  }
}

export function withDatabaseBootstrapLock<T>(directory: string, operation: () => T): T {
  const lockPath = join(directory, '.database-bootstrap.lock');
  const waitCell = new Int32Array(new SharedArrayBuffer(4));
  const deadline = Date.now() + 60_000;
  let lockFd: number | undefined;

  while (lockFd === undefined) {
    try {
      lockFd = openSync(lockPath, 'wx', 0o600);
      writeFileSync(lockFd, JSON.stringify({ pid: process.pid, createdAt: Date.now() }));
    } catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error) || error.code !== 'EEXIST') throw error;
      let stale = false;
      try {
        const info = statSync(lockPath);
        const owner = JSON.parse(readFileSync(lockPath, 'utf8')) as { pid?: unknown };
        if (Number.isSafeInteger(owner.pid) && Number(owner.pid) > 0) {
          try { process.kill(Number(owner.pid), 0); }
          catch (probeError) {
            stale = Boolean(probeError && typeof probeError === 'object' &&
              'code' in probeError && probeError.code === 'ESRCH');
          }
        } else {
          stale = Date.now() - info.mtimeMs > 60_000;
        }
        if (stale) unlinkSync(lockPath);
      } catch (readError) {
        if (readError && typeof readError === 'object' && 'code' in readError &&
            readError.code === 'ENOENT') continue;
        if (readError instanceof SyntaxError && Date.now() - statSync(lockPath).mtimeMs > 60_000) {
          unlinkSync(lockPath);
          continue;
        }
      }
      if (Date.now() >= deadline) throw new Error('Timed out waiting for the database encryption/migration lock.');
      Atomics.wait(waitCell, 0, 0, 100);
    }
  }

  try {
    return operation();
  } finally {
    closeSync(lockFd);
    unlinkSync(lockPath);
  }
}
