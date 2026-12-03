import Database from 'better-sqlite3';
import { chmodSync, closeSync, copyFileSync, fsyncSync, linkSync, openSync, readSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'binary');

function hasPlaintextSqliteHeader(path) {
  const descriptor = openSync(path, 'r');
  try {
    const header = Buffer.alloc(SQLITE_HEADER.length);
    const bytesRead = readSync(descriptor, header, 0, header.length, 0);
    return bytesRead === header.length && header.equals(SQLITE_HEADER);
  } finally {
    closeSync(descriptor);
  }
}
import { configureDatabase, encryptPlaintextDatabase, readDatabaseKey } from './database-key.mjs';
import { assertRegularFile, dataDirectory, exists } from './backup-restore-utils.mjs';

process.umask(0o077);


function recordSuccessfulBackup(directory, destination, includesKeySidecar) {
  const backupInfo = statSync(destination);
  const metadataPath = join(directory, 'last-successful-backup.json');
  const temporary = metadataPath + '.' + randomUUID() + '.tmp';
  const metadata = {
    version: 1,
    lastSuccessfulAt: new Date().toISOString(),
    backupPath: destination,
    fileName: basename(destination),
    sizeBytes: backupInfo.size,
    modifiedAt: backupInfo.mtime.toISOString(),
    includesKeySidecar
  };
  try {
    const descriptor = openSync(temporary, 'wx', 0o600);
    try {
      writeFileSync(descriptor, JSON.stringify(metadata) + '\n', 'utf8');
      fsyncSync(descriptor);
    } finally {
      closeSync(descriptor);
    }
    renameSync(temporary, metadataPath);
    try { chmodSync(metadataPath, 0o600); } catch { /* Windows ACLs are managed by the user account. */ }
  } catch (error) {
    if (exists(temporary)) unlinkSync(temporary);
    throw error;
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
    try {
      recordSuccessfulBackup(directory, destination, keyCopyCreated);
    } catch (error) {
      process.stderr.write('Backup succeeded, but its local status record could not be updated: ' +
        (error instanceof Error ? error.message : String(error)) + '\\n');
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
