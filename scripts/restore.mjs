import Database from 'better-sqlite3';
import { chmodSync, copyFileSync, lstatSync, linkSync, mkdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { configureDatabase, readDatabaseKey } from './database-key.mjs';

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

function validateDatabase(path, key) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    configureDatabase(database, key);
    const integrity = database.pragma('integrity_check');
    if (integrity.length !== 1 || Object.values(integrity[0] ?? {})[0] !== 'ok') {
      throw new Error('SQLite integrity_check failed.');
    }
    const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    for (const name of ['schema_migrations', 'owners', 'preferences']) {
      if (!tables.has(name)) throw new Error('Backup is missing required table: ' + name);
    }
  } finally {
    database.close();
  }
}

function main() {
  const requested = process.argv[2];
  if (!requested) throw new Error('Usage: npm run db:restore -- /path/to/maxer-backup.sqlite');

  const key = readDatabaseKey();
  if (!key) throw new Error('Restore requires the matching 256-bit MAXER_DATABASE_KEY. A desktop OS-wrapped key sidecar is not portable and must be restored through the same OS account.');
  const backupPath = resolve(requested);
  const directory = dataDirectory();
  const databasePath = resolve(directory, 'maxer.sqlite');
  const wrappedKeyBackup = backupPath + '.key.enc';
  const wrappedKeyPath = join(directory, 'database-key.enc');
  assertRegularFile(backupPath, 'Database backup');
  validateDatabase(backupPath, key);

  for (const path of [databasePath, databasePath + '-wal', databasePath + '-shm', databasePath + '-journal']) {
    if (exists(path)) throw new Error('Restore refused because ' + path + ' already exists. Use a new MAXER_DATA_DIR.');
  }
  if (exists(wrappedKeyPath)) throw new Error('Restore refused because a database key file already exists in the target data directory.');
  if (exists(wrappedKeyBackup)) assertRegularFile(wrappedKeyBackup, 'OS-wrapped database key sidecar');

  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const temporary = join(directory, '.maxer.sqlite.restore.' + randomUUID() + '.tmp');
  const temporaryKey = join(directory, '.database-key.restore.' + randomUUID() + '.tmp');
  let databaseCreated = false;
  let keyCreated = false;
  try {
    copyFileSync(backupPath, temporary);
    validateDatabase(temporary, key);
    chmodSync(temporary, 0o600);
    linkSync(temporary, databasePath);
    unlinkSync(temporary);
    databaseCreated = true;

    if (exists(wrappedKeyBackup)) {
      copyFileSync(wrappedKeyBackup, temporaryKey);
      chmodSync(temporaryKey, 0o600);
      linkSync(temporaryKey, wrappedKeyPath);
      unlinkSync(temporaryKey);
      keyCreated = true;
    }
    process.stdout.write('Restored and verified encrypted Maxer database: ' + databasePath + '\n');
  } catch (error) {
    if (databaseCreated) unlinkSync(databasePath);
    if (keyCreated) unlinkSync(wrappedKeyPath);
    throw error;
  } finally {
    if (exists(temporary)) unlinkSync(temporary);
    if (exists(temporaryKey)) unlinkSync(temporaryKey);
  }
}

try {
  main();
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : 'Database restore failed.') + '\n');
  process.exitCode = 1;
}
