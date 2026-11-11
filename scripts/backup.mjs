import Database from 'better-sqlite3';
import { chmodSync, existsSync, lstatSync, linkSync, statSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';

process.umask(0o077);

function dataDirectory() {
  const configured = process.env.MAXER_DATA_DIR?.trim();
  return configured ? resolve(configured) : resolve(homedir(), '.local', 'share', 'maxer');
}

function assertFile(path, label) {
  const info = lstatSync(path);
  if (!info.isFile() || info.isSymbolicLink()) throw new Error(label + ' must be a regular file.');
}

function validateDatabase(path) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    const result = database.pragma('quick_check');
    if (result.length !== 1 || Object.values(result[0] ?? {})[0] !== 'ok') throw new Error('SQLite integrity check failed.');
    const tables = new Set(database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    for (const name of ['schema_migrations', 'owners', 'preferences']) {
      if (!tables.has(name)) throw new Error('Database is missing required table: ' + name);
    }
  } finally {
    database.close();
  }
}

async function main() {
  const requested = process.argv[2];
  if (!requested) throw new Error('Usage: npm run db:backup -- /path/to/maxer-backup.sqlite');

  const directory = dataDirectory();
  const sourcePath = resolve(directory, 'maxer.sqlite');
  const destination = resolve(requested);
  const relativeDestination = relative(directory, destination);
  if (relativeDestination === '' || (relativeDestination !== '..' && !relativeDestination.startsWith('..' + sep) && !isAbsolute(relativeDestination))) {
    throw new Error('Store backups outside the live Maxer data directory.');
  }
  if (!existsSync(sourcePath)) throw new Error('Maxer database was not found at ' + sourcePath + '.');
  assertFile(sourcePath, 'Maxer database');
  if (existsSync(destination)) throw new Error('Backup destination already exists; use a new filename.');
  if (!statSync(dirname(destination)).isDirectory()) throw new Error('Backup destination parent directory does not exist.');

  validateDatabase(sourcePath);
  const temporary = join(dirname(destination), '.' + basename(destination) + '.' + randomUUID() + '.tmp');
  const source = new Database(sourcePath, { readonly: true, fileMustExist: true });
  try {
    await source.backup(temporary);
    validateDatabase(temporary);
    chmodSync(temporary, 0o600);
    linkSync(temporary, destination);
    unlinkSync(temporary);
    process.stdout.write('Verified Maxer database backup created: ' + destination + '\n');
  } finally {
    source.close();
    if (existsSync(temporary)) unlinkSync(temporary);
  }
}

main().catch((error) => {
  process.stderr.write((error instanceof Error ? error.message : 'Database backup failed.') + '\n');
  process.exitCode = 1;
});
