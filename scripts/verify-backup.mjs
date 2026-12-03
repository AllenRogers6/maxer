import Database from 'better-sqlite3';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { configureDatabase, readDatabaseKey } from './database-key.mjs';
import { assertRegularFile } from './backup-restore-utils.mjs';

process.umask(0o077);

function validateRestoredDatabase(path, key) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    configureDatabase(database, key);
    const integrity = database.pragma('integrity_check');
    if (integrity.length !== 1 || Object.values(integrity[0] ?? {})[0] !== 'ok') {
      throw new Error('SQLite integrity_check failed after the isolated restore.');
    }
    const foreignKeyIssues = database.pragma('foreign_key_check');
    if (foreignKeyIssues.length > 0) {
      throw new Error('SQLite foreign_key_check found ' + foreignKeyIssues.length + ' violation(s).');
    }
    const tables = new Set(
      database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name)
    );
    for (const name of ['schema_migrations', 'owners', 'preferences']) {
      if (!tables.has(name)) throw new Error('Restored backup is missing required table: ' + name);
    }
  } finally {
    database.close();
  }
}

function main() {
  const requested = process.argv[2];
  if (!requested || process.argv.length !== 3) {
    throw new Error('Usage: npm run db:verify -- /path/to/maxer-backup.sqlite');
  }

  const key = readDatabaseKey();
  if (!key) throw new Error('Backup verification requires the matching 256-bit MAXER_DATABASE_KEY.');
  const backupPath = resolve(requested);
  let temporaryDirectory;
  try {
    assertRegularFile(backupPath, 'Selected database backup');
    temporaryDirectory = mkdtempSync(join(tmpdir(), 'maxer-backup-verify-'));
    chmodSync(temporaryDirectory, 0o700);

    const restoreScript = join(dirname(fileURLToPath(import.meta.url)), 'restore.mjs');
    const restore = spawnSync(process.execPath, [restoreScript, backupPath], {
      cwd: process.cwd(),
      env: { ...process.env, MAXER_DATA_DIR: temporaryDirectory },
      encoding: 'utf8',
      maxBuffer: 1024 * 1024
    });
    if (restore.error) throw restore.error;
    if (restore.status !== 0) {
      const detail = [restore.stderr, restore.stdout].filter(Boolean).join('\n').trim();
      throw new Error('The selected backup could not be restored in isolation.' + (detail ? '\n' + detail : ''));
    }

    validateRestoredDatabase(join(temporaryDirectory, 'maxer.sqlite'), key);
    process.stdout.write(
      'Backup verification passed: the encrypted database restored to a disposable directory and passed integrity, foreign-key, and required-table checks.\n'
    );
  } finally {
    key.fill(0);
    if (temporaryDirectory) rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

try {
  main();
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : 'Backup verification failed.') + '\n');
  process.exitCode = 1;
}
