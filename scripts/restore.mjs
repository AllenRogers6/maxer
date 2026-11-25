import Database from 'better-sqlite3';
import { chmodSync, copyFileSync, lstatSync, linkSync, mkdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

function dataDirectory() {
  const configured = process.env.MAXER_DATA_DIR?.trim();
  return configured ? resolve(configured) : resolve(homedir(), '.local', 'share', 'maxer');
}

function exists(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function validateDatabase(path) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const result = database.pragma('integrity_check');
    if (result.length !== 1 || Object.values(result[0] ?? {})[0] !== 'ok') throw new Error('SQLite integrity check failed.');
    const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    for (const name of ['schema_migrations', 'owners', 'preferences']) {
      if (!tables.has(name)) throw new Error('Database is missing required table: ' + name);
    }
  } finally {
    database.close();
  }
}

function main() {
  const requested = process.argv[2];
  if (!requested) throw new Error('Usage: npm run db:restore -- /path/to/maxer-backup.sqlite');

  const backupPath = resolve(requested);
  const directory = dataDirectory();
  const databasePath = resolve(directory, 'maxer.sqlite');
  if (!exists(backupPath)) throw new Error('Backup file was not found at ' + backupPath + '.');
  const backupInfo = lstatSync(backupPath);
  if (!backupInfo.isFile() || backupInfo.isSymbolicLink()) throw new Error('Backup must be a regular file.');
  validateDatabase(backupPath);

  for (const path of [databasePath, databasePath + '-wal', databasePath + '-shm', databasePath + '-journal']) {
    if (exists(path)) throw new Error('Restore refused because ' + path + ' already exists. Use a new MAXER_DATA_DIR.');
  }

  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);
  const temporary = join(directory, '.maxer.sqlite.restore.' + randomUUID() + '.tmp');
  try {
    copyFileSync(backupPath, temporary);
    validateDatabase(temporary);
    chmodSync(temporary, 0o600);
    linkSync(temporary, databasePath);
    unlinkSync(temporary);
    process.stdout.write('Restored and verified Maxer database: ' + databasePath + '\n');
  } finally {
    if (exists(temporary)) unlinkSync(temporary);
  }
}

try {
  main();
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : 'Database restore failed.') + '\n');
  process.exitCode = 1;
}
