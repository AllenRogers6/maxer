import Database from 'better-sqlite3';
import { chmodSync, closeSync, copyFileSync, existsSync, lstatSync, linkSync, openSync, readSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { configureDatabase, encryptPlaintextDatabase, readDatabaseKey } from './database-key.mjs';

process.umask(0o077);

function dataDirectory() {
  const configured = process.env.MAXER_DATA_DIR?.trim();
  if (configured) return resolve(configured);
  if (process.platform === 'win32') {
    return resolve(process.env.LOCALAPPDATA || resolve(homedir(), 'AppData', 'Local'), 'Maxer');
  }
  if (process.platform === 'darwin') {
    return resolve(homedir(), 'Library', 'Application Support', 'Maxer');
  }
  return resolve(process.env.XDG_DATA_HOME || resolve(homedir(), '.local', 'share'), 'maxer');
}

function exists(path) {
  try { lstatSync(path); return true; }
  catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function assertRegularFile(path, label) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(label + ' must be a regular file.');
}

const SQLITE_HEADER = Buffer.from([0x53, 0x51, 0x4c, 0x69, 0x74, 0x65, 0x20, 0x66, 0x6f, 0x72, 0x6d, 0x61, 0x74, 0x20, 0x33, 0x00]);

function hasPlaintextSqliteHeader(path) {
  const fd = openSync(path, 'r');
  try {
    const header = Buffer.alloc(SQLITE_HEADER.length);
    const bytesRead = readSync(fd, header, 0, header.length, 0);
    return bytesRead === SQLITE_HEADER.length && header.equals(SQLITE_HEADER);
  } finally {
    closeSync(fd);
  }
}

function validateDatabase(path, key) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    configureDatabase(database, key);
    const integrity = database.pragma('quick_check');
    if (integrity.length !== 1 || Object.values(integrity[0] ?? {})[0] !== 'ok') {
      throw new Error('SQLite quick_check failed.');
    }
    const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    for (const name of ['schema_migrations', 'owners', 'preferences']) {
      if (!tables.has(name)) throw new Error('Backup is missing required table: ' + name);
    }
  } finally {
    database.close();
  }
}

async function main() {
  const requested = process.argv[2];
  if (!requested) throw new Error('Usage: npm run db:backup -- /path/to/maxer-backup.sqlite');

  const key = readDatabaseKey();
  if (!key) throw new Error('Encrypted backups require MAXER_DATABASE_KEY; refusing to create a plaintext database backup.');
  const directory = dataDirectory();
  const sourcePath = resolve(directory, 'maxer.sqlite');
  const destination = resolve(requested);
  const relativeDestination = relative(directory, destination);
  if (relativeDestination === '' || (relativeDestination !== '..' &&
      !relativeDestination.startsWith('..' + sep) && !isAbsolute(relativeDestination))) {
    throw new Error('Store backups outside the live Maxer data directory.');
  }
  if (!exists(sourcePath)) throw new Error('Maxer database was not found at ' + sourcePath + '.');
  assertRegularFile(sourcePath, 'Maxer database');
  if (exists(destination) || exists(destination + '.key.enc')) throw new Error('Backup destination already exists; use a new filename.');
  if (!statSync(dirname(destination)).isDirectory()) throw new Error('Backup destination parent directory does not exist.');

  validateDatabase(sourcePath, key);
  const temporary = join(dirname(destination), '.' + basename(destination) + '.' + randomUUID() + '.tmp');
  const wrappedKeyPath = join(directory, 'database-key.enc');
  const keyCopy = destination + '.key.enc';
  const temporaryKeyCopy = keyCopy + '.' + randomUUID() + '.tmp';
  let databaseCreated = false;
  let keyCopyCreated = false;
  const source = new Database(sourcePath, { fileMustExist: true });
  try {
    configureDatabase(source, key);
    source.pragma('foreign_keys = ON');
    source.pragma('busy_timeout = 5000');
    // VACUUM INTO creates a consistent point-in-time snapshot, including
    // virtual tables and their indexes. The random temporary file is created
    // under the process umask (0600), then encrypted before it is published.
    const escapedTemporary = temporary.replaceAll("'", "''");
    source.exec("VACUUM INTO '" + escapedTemporary + "'");
    chmodSync(temporary, 0o600);
    encryptPlaintextDatabase(temporary, Database, key, hasPlaintextSqliteHeader);
    validateDatabase(temporary, key);
    linkSync(temporary, destination);
    unlinkSync(temporary);
    databaseCreated = true;

    if (exists(wrappedKeyPath)) {
      assertRegularFile(wrappedKeyPath, 'OS-wrapped database key');
      if (exists(keyCopy)) throw new Error('Database key backup destination already exists.');
      copyFileSync(wrappedKeyPath, temporaryKeyCopy);
      chmodSync(temporaryKeyCopy, 0o600);
      linkSync(temporaryKeyCopy, keyCopy);
      unlinkSync(temporaryKeyCopy);
      keyCopyCreated = true;
    }
    process.stdout.write('Verified encrypted Maxer database backup created: ' + destination +
      (keyCopyCreated ? ' (includes the same-device OS-wrapped key sidecar)' : '') + '\n');
  } catch (error) {
    if (databaseCreated) unlinkSync(destination);
    if (keyCopyCreated) unlinkSync(keyCopy);
    throw error;
  } finally {
    source.close();
    if (exists(temporary)) unlinkSync(temporary);
    if (exists(temporaryKeyCopy)) unlinkSync(temporaryKeyCopy);
  }
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : 'Database backup failed.') + '\n');
  process.exitCode = 1;
});
