import Database from 'better-sqlite3';
import {
  chmodSync, copyFileSync, existsSync, lstatSync, linkSync, mkdirSync,
  openSync, closeSync, renameSync, unlinkSync, writeFileSync
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, basename } from 'node:path';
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

function writeModeFile(path) {
  const temporary = path + '.' + randomUUID() + '.tmp';
  const descriptor = openSync(temporary, 'wx', 0o600);
  try {
    writeFileSync(descriptor, JSON.stringify({ enabled: true, updatedAt: new Date().toISOString() }) + '\n', 'utf8');
  } finally {
    closeSync(descriptor);
  }
  renameSync(temporary, path);
  try { chmodSync(path, 0o600); } catch {}
}

function main() {
  const requested = process.argv[2];
  const replace = process.argv[3] === '--replace';
  if (!requested || process.argv.length !== (replace ? 4 : 3)) {
    throw new Error('Usage: restore.mjs BACKUP.sqlite [--replace]');
  }

  const key = readDatabaseKey();
  if (!key) throw new Error('Restore requires the matching 256-bit MAXER_DATABASE_KEY. Use the backup key sidecar from the same OS keychain or provide the matching deployment secret.');
  const backupPath = resolve(requested);
  const directory = dataDirectory();
  const databasePath = join(directory, 'maxer.sqlite');
  const wrappedKeyBackup = backupPath + '.key.enc';
  const wrappedKeyPath = join(directory, 'database-key.enc');
  const encryptionModePath = join(directory, 'database-encryption.json');

  if (backupPath === databasePath || backupPath === wrappedKeyPath) {
    throw new Error('The backup source cannot be the active database or key file.');
  }
  assertRegularFile(backupPath, 'Database backup');
  validateDatabase(backupPath, key);
  if (exists(wrappedKeyBackup)) assertRegularFile(wrappedKeyBackup, 'OS-wrapped database key sidecar');

  const activePaths = [
    databasePath,
    databasePath + '-wal',
    databasePath + '-shm',
    databasePath + '-journal',
    wrappedKeyPath,
    encryptionModePath
  ];
  const existingPaths = activePaths.filter(exists);
  if (existingPaths.length && !replace) {
    throw new Error('Restore refused because workspace files already exist. Close Maxer and use the CLI replacement mode.');
  }
  for (const path of existingPaths) assertRegularFile(path, 'Existing workspace file');

  mkdirSync(directory, { recursive: true, mode: 0o700 });
  chmodSync(directory, 0o700);

  let recoveryDirectory = null;
  const archived = [];
  const created = [];
  const temporary = join(directory, '.maxer.sqlite.restore.' + randomUUID() + '.tmp');
  const temporaryKey = join(directory, '.database-key.restore.' + randomUUID() + '.tmp');
  try {
    if (existingPaths.length) {
      const recoveryRoot = join(directory, 'restore-recovery');
      mkdirSync(recoveryRoot, { recursive: true, mode: 0o700 });
      chmodSync(recoveryRoot, 0o700);
      recoveryDirectory = join(recoveryRoot, new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID());
      mkdirSync(recoveryDirectory, { mode: 0o700 });
      for (const path of existingPaths) {
        const destination = join(recoveryDirectory, basename(path));
        renameSync(path, destination);
        archived.push({ original: path, recovery: destination });
      }
    }

    copyFileSync(backupPath, temporary);
    validateDatabase(temporary, key);
    chmodSync(temporary, 0o600);
    linkSync(temporary, databasePath);
    unlinkSync(temporary);
    created.push(databasePath);

    if (exists(wrappedKeyBackup)) {
      copyFileSync(wrappedKeyBackup, temporaryKey);
      chmodSync(temporaryKey, 0o600);
      linkSync(temporaryKey, wrappedKeyPath);
      unlinkSync(temporaryKey);
      created.push(wrappedKeyPath);
    } else {
      const previousKey = archived.find((entry) => entry.original === wrappedKeyPath)?.recovery;
      if (previousKey && exists(previousKey)) {
        copyFileSync(previousKey, temporaryKey);
        chmodSync(temporaryKey, 0o600);
        linkSync(temporaryKey, wrappedKeyPath);
        unlinkSync(temporaryKey);
        created.push(wrappedKeyPath);
      }
    }

    writeModeFile(encryptionModePath);
    created.push(encryptionModePath);
    process.stdout.write(
      'Restored and verified encrypted Maxer database: ' + databasePath +
      (recoveryDirectory ? '\nPrevious workspace retained at: ' + recoveryDirectory : '') + '\n'
    );
  } catch (error) {
    for (const path of created.reverse()) {
      try { unlinkSync(path); } catch {}
    }
    for (const entry of archived.reverse()) {
      try { renameSync(entry.recovery, entry.original); } catch {}
    }
    throw error;
  } finally {
    for (const path of [temporary, temporaryKey]) {
      if (exists(path)) unlinkSync(path);
    }
  }
}

try {
  main();
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : 'Database restore failed.') + '\n');
  process.exitCode = 1;
}
