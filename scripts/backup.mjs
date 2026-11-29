import Database from 'better-sqlite3';
import { chmodSync, closeSync, copyFileSync, existsSync, lstatSync, linkSync, openSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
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
    // Create the destination first so SQLite only needs to open an existing,
    // owner-only file when attaching the encrypted backup database.
    const temporaryFd = openSync(temporary, 'wx', 0o600);
    closeSync(temporaryFd);
    const rawKey = key.toString('hex');
    // SQLCipher requires the x'…' raw-key notation to be parsed as a SQL
    // literal. Only the 64-character hex value from readDatabaseKey() is
    // interpolated; the backup path remains a bound parameter.
    source.prepare(`ATTACH DATABASE ? AS backup KEY "x'${rawKey}'"`).run(temporary);
    try {
      const objects = source.prepare(
        "SELECT type, name, sql FROM main.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 1 WHEN 'index' THEN 2 WHEN 'view' THEN 3 WHEN 'trigger' THEN 4 ELSE 5 END, name"
      ).all();
      const tableList = source.pragma('main.table_list');
      const shadowTables = new Set(tableList
        .filter((table) => table.schema === 'main' && table.type === 'shadow')
        .map((table) => table.name));
      const tables = objects.filter((object) =>
        object.type === 'table' && !/^CREATE\s+VIRTUAL\s+TABLE/i.test(object.sql) && !shadowTables.has(object.name));
      const virtualTables = objects.filter((object) =>
        object.type === 'table' && /^CREATE\s+VIRTUAL\s+TABLE/i.test(object.sql));
      const indexes = objects.filter((object) => object.type === 'index');
      const views = objects.filter((object) => object.type === 'view');
      const triggers = objects.filter((object) => object.type === 'trigger');

      const quoteIdentifier = (value) => '"' + String(value).replaceAll('"', '""') + '"';
      const qualifyObject = (object) => {
        const prefixes = {
          table: /^(CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?)/i,
          virtualTable: /^(CREATE\s+VIRTUAL\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?)/i,
          index: /^(CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?)/i,
          view: /^(CREATE\s+VIEW\s+(?:IF\s+NOT\s+EXISTS\s+)?)/i,
          trigger: /^(CREATE\s+TRIGGER\s+(?:IF\s+NOT\s+EXISTS\s+)?)/i
        };
        const kind = object.type === 'table'
          ? (/^CREATE\s+VIRTUAL\s+TABLE/i.test(object.sql) ? 'virtualTable' : 'table')
          : object.type;
        const prefix = prefixes[kind];
        if (!prefix || !prefix.test(object.sql)) {
          throw new Error('Unsupported SQLite schema definition for ' + object.type + ': ' + object.name);
        }
        return object.sql.replace(prefix, (match) => match + 'backup.');
      };

      source.exec('BEGIN');
      try {
        source.pragma('defer_foreign_keys = ON');

        for (const object of [...tables, ...virtualTables]) {
          source.exec(qualifyObject(object));
        }

        for (const table of tables) {
          const columns = source.prepare(
            'PRAGMA main.table_xinfo(' + quoteIdentifier(table.name) + ')'
          ).all().filter((column) => column.hidden === 0).map((column) => column.name);
          if (columns.length === 0) throw new Error('No copyable columns found for table: ' + table.name);
          const columnList = columns.map(quoteIdentifier).join(', ');
          const tableName = quoteIdentifier(table.name);
          source.exec(
            'INSERT INTO backup.' + tableName + ' (' + columnList + ') SELECT ' + columnList +
            ' FROM main.' + tableName
          );
        }

        for (const object of virtualTables) {
          if (/\bUSING\s+fts5\s*\(/i.test(object.sql)) {
            const tableName = quoteIdentifier(object.name);
            source.exec(
              'INSERT INTO backup.' + tableName + ' (' + tableName + ') VALUES (\'rebuild\')'
            );
          } else {
            throw new Error('Unsupported virtual table module in database backup: ' + object.name);
          }
        }

        const hasSequence = tableList.some((table) =>
          table.schema === 'main' && table.name === 'sqlite_sequence');
        if (hasSequence) {
          source.exec('DELETE FROM backup.sqlite_sequence');
          source.exec('INSERT INTO backup.sqlite_sequence(name, seq) SELECT name, seq FROM main.sqlite_sequence');
        }

        for (const object of indexes) source.exec(qualifyObject(object));
        for (const object of views) source.exec(qualifyObject(object));
        for (const object of triggers) source.exec(qualifyObject(object));

        const foreignKeyViolations = source.prepare('PRAGMA backup.foreign_key_check').all();
        if (foreignKeyViolations.length > 0) {
          throw new Error('Encrypted backup contains foreign-key violations.');
        }
        source.exec('COMMIT');
      } catch (error) {
        if (source.inTransaction) source.exec('ROLLBACK');
        throw error;
      }
    } finally {
      source.exec('DETACH DATABASE backup');
    }
    validateDatabase(temporary, key);
    chmodSync(temporary, 0o600);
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
