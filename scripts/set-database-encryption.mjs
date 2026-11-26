import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { chmodSync, closeSync, existsSync, mkdirSync, openSync, readSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const configured = process.env.MAXER_DATA_DIR?.trim();
const directory = configured ? resolve(configured) : process.platform === 'win32'
  ? resolve(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Maxer')
  : process.platform === 'darwin' ? resolve(homedir(), 'Library', 'Application Support', 'Maxer')
  : resolve(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'maxer');
const databasePath = join(directory, 'maxer.sqlite');
const modePath = join(directory, 'database-encryption.json');
const action = process.argv[2];
if (!['enable', 'disable'].includes(action ?? '') || process.argv.length !== 3) {
  throw new Error('Usage: set-database-encryption.mjs enable|disable');
}
mkdirSync(directory, { recursive: true, mode: 0o700 });
try { chmodSync(directory, 0o700); } catch {}

function saveMode(enabled) {
  const temporary = modePath + '.' + randomUUID() + '.tmp';
  const descriptor = openSync(temporary, 'wx', 0o600);
  try { writeFileSync(descriptor, JSON.stringify({ enabled, updatedAt: new Date().toISOString() }) + '\n', 'utf8'); }
  finally { closeSync(descriptor); }
  renameSync(temporary, modePath);
  try { chmodSync(modePath, 0o600); } catch {}
}

function hasPlaintextHeader(path) {
  const fd = openSync(path, 'r');
  try {
    const header = Buffer.alloc(16);
    return readSync(fd, header, 0, 16, 0) === 16 && header.toString('binary') === 'SQLite format 3\0';
  } finally { closeSync(fd); }
}

if (action === 'enable') {
  saveMode(true);
  process.stdout.write('Database encryption will be enabled at next startup.\n');
  process.exit(0);
}

if (!existsSync(databasePath)) {
  saveMode(false);
  process.stdout.write('Encryption disabled for the next database creation.\n');
  process.exit(0);
}

if (hasPlaintextHeader(databasePath)) {
  saveMode(false);
  process.stdout.write('Database is already plaintext; encryption preference disabled.\n');
  process.exit(0);
}

const keyValue = process.env.MAXER_DATABASE_KEY?.trim() ?? '';
if (!/^[a-f0-9]{64}$/i.test(keyValue)) {
  throw new Error('The OS-protected database key is unavailable. No database changes were made.');
}
const key = Buffer.from(keyValue, 'hex');
const database = new Database(databasePath);
try {
  database.pragma("cipher = 'sqlcipher'");
  database.pragma('legacy = 4');
  database.key(key);
  database.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
  if (database.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('Database integrity verification failed; encryption was not changed.');
  const checkpoint = database.pragma('wal_checkpoint(TRUNCATE)');
  if (Array.isArray(checkpoint) && checkpoint.some((row) => row.busy !== 0)) throw new Error('The database is busy. Close other Maxer processes and retry.');
  database.pragma('journal_mode = DELETE');

  const backupDirectory = join(directory, 'encryption-backups');
  mkdirSync(backupDirectory, { recursive: true, mode: 0o700 });
  try { chmodSync(backupDirectory, 0o700); } catch {}
  const temporary = join(backupDirectory, '.encrypted-recovery-' + randomUUID() + '.tmp');
  const backup = join(backupDirectory, 'before-decryption-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.sqlite');
  database.exec("VACUUM INTO '" + temporary.replace(/'/g, "''") + "'");
  try { chmodSync(temporary, 0o600); } catch {}
  const recovery = new Database(temporary);
  try {
    recovery.pragma("cipher = 'sqlcipher'");
    recovery.pragma('legacy = 4');
    recovery.rekey(key);
    recovery.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
    if (recovery.pragma('integrity_check', { simple: true }) !== 'ok') throw new Error('The recovery copy failed encrypted integrity verification.');
  } finally { recovery.close(); }
  renameSync(temporary, backup);
  try { chmodSync(backup, 0o600); } catch {}

  try {
    database.rekey(Buffer.alloc(0));
    if (!hasPlaintextHeader(databasePath) || database.pragma('integrity_check', { simple: true }) !== 'ok') {
      throw new Error('Database decryption could not be verified.');
    }
    saveMode(false);
    process.stdout.write('Database encryption disabled. An encrypted recovery copy was retained at ' + backup + '\n');
  } catch (error) {
    try { database.rekey(key); } catch {}
    throw error;
  }
} finally {
  database.close();
}
