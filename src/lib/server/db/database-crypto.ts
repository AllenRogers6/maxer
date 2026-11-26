import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { homedir, platform } from 'node:os';

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'binary');
const TEST_DATABASE_KEY = createHash('sha256').update('maxer:test-only:database-key:v1').digest();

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
  if (encryptionExplicitlyDisabled()) { delete process.env.MAXER_DATABASE_KEY; return null; }
  const value = process.env.MAXER_DATABASE_KEY?.trim();
  if (!value) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Production requires MAXER_DATABASE_KEY from Electron OS-backed storage or a deployment secret manager.');
    }
    return process.env.NODE_ENV === 'test' ? Buffer.from(TEST_DATABASE_KEY) : null;
  }
  if (!/^[a-f0-9]{64}$/i.test(value)) {
    throw new Error('MAXER_DATABASE_KEY must be a 256-bit hexadecimal key.');
  }
  const key = Buffer.from(value, 'hex');
  if (process.env.NODE_ENV === 'production') delete process.env.MAXER_DATABASE_KEY;
  return key;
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
