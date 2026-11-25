import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createOwner } from '../src/lib/server/auth.js';
import { addManualJob, addSource, createApplication, updateApplication } from '../src/lib/server/jobs.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import { configureDatabaseEncryption, hasPlaintextSqliteHeader } from '../src/lib/server/db/database-crypto.js';
import { updateSearchSchedule } from '../src/lib/server/scheduler.js';

const root = mkdtempSync(join(tmpdir(), 'maxer-backup-restore-'));
const sourceDirectory = join(root, 'source');
const restoreDirectory = join(root, 'restored');
const backupPath = join(root, 'maxer-backup.sqlite');
const previousDataDirectory = process.env.MAXER_DATA_DIR;
const previousDatabaseKey = process.env.MAXER_DATABASE_KEY;
const databaseKey = randomBytes(32).toString('hex');
let sourceDatabase: Database.Database | undefined;
let restoredDatabase: Database.Database | undefined;

function run(args: string[], dataDirectory: string): void {
  const result = spawnSync(process.execPath, args, {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: dataDirectory, MAXER_DATABASE_KEY: databaseKey },
    encoding: 'utf8'
  });
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
}

try {
  process.env.MAXER_DATABASE_KEY = databaseKey;
  process.env.MAXER_DATA_DIR = sourceDirectory;
  sourceDatabase = getDatabase().sqlite;
  await createOwner('rehearsal-only-password');

  const job = addManualJob({
    title: 'Backup Rehearsal Associate',
    employerName: 'Maxer Backup Test',
    locationText: 'Minneapolis, MN',
    url: 'https://example.com/jobs/backup-rehearsal'
  });
  const application = createApplication(job.id);
  assert.equal(updateApplication(application.id, {
    status: 'applied',
    followUpAt: '2026-11-12T15:00:00.000Z',
    notes: 'Original note captured in the backup snapshot.'
  }), true);
  addSource({ kind: 'greenhouse', displayName: 'Backup Rehearsal Source', identifier: 'backup-rehearsal-source' });
  updateSearchSchedule(true, 1440);

  const unencryptedBackupPath = join(root, 'must-not-create-plaintext.sqlite');
  const unkeyedBackup = spawnSync(process.execPath, ['scripts/backup.mjs', unencryptedBackupPath], {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: sourceDirectory, MAXER_DATABASE_KEY: '' },
    encoding: 'utf8'
  });
  assert.notEqual(unkeyedBackup.status, 0, 'Backup must refuse to run without a database key.');
  assert.match(unkeyedBackup.stderr, /refusing to create a plaintext database backup/i);
  assert.equal(existsSync(unencryptedBackupPath), false);

  run(['scripts/backup.mjs', backupPath], sourceDirectory);
  assert.equal(statSync(backupPath).mode & 0o777, 0o600);
  assert.equal(hasPlaintextSqliteHeader(backupPath), false, 'The database backup must be SQLCipher-encrypted.');

  assert.equal(updateApplication(application.id, {
    notes: 'This later edit must not appear in the earlier backup.'
  }), true);

  run(['scripts/restore.mjs', backupPath], restoreDirectory);
  restoredDatabase = new Database(resolve(restoreDirectory, 'maxer.sqlite'), { readonly: true, fileMustExist: true });
  configureDatabaseEncryption(restoredDatabase, Buffer.from(databaseKey, 'hex'));

  const integrity = restoredDatabase.pragma('integrity_check') as Array<Record<string, unknown>>;
  assert.equal(Object.values(integrity[0] ?? {})[0], 'ok');
  assert.equal((restoredDatabase.prepare('SELECT COUNT(*) AS count FROM owners').get() as { count: number }).count, 1);
  assert.equal((restoredDatabase.prepare('SELECT COUNT(*) AS count FROM job_postings').get() as { count: number }).count, 1);
  assert.equal((restoredDatabase.prepare('SELECT COUNT(*) AS count FROM applications').get() as { count: number }).count, 1);
  const restoredSourceCount = (restoredDatabase.prepare('SELECT COUNT(*) AS count FROM source_configurations').get() as { count: number }).count;
  assert.equal(restoredSourceCount, 3);
  assert.equal((restoredDatabase.prepare('SELECT COUNT(*) AS count FROM source_configurations WHERE identifier = ?').get('backup-rehearsal-source') as { count: number }).count, 1);
  assert.equal((restoredDatabase.prepare('SELECT COUNT(*) AS count FROM source_access_policies').get() as { count: number }).count, restoredSourceCount);
  assert.equal((restoredDatabase.prepare('SELECT COUNT(DISTINCT policy_id) AS count FROM source_access_capabilities').get() as { count: number }).count, restoredSourceCount);
  assert.equal((restoredDatabase.prepare('SELECT COUNT(*) AS count FROM source_access_capabilities').get() as { count: number }).count, restoredSourceCount * 4);
  assert.equal((restoredDatabase.prepare('SELECT enabled, interval_minutes FROM scheduled_tasks WHERE id = ?').get('scheduled-search') as { enabled: number }).enabled, 1);

  const restoredApplication = restoredDatabase.prepare('SELECT status, follow_up_at, notes FROM applications WHERE id = ?').get(application.id);
  assert.deepEqual(restoredApplication, {
    status: 'applied',
    follow_up_at: '2026-11-12T15:00:00.000Z',
    notes: 'Original note captured in the backup snapshot.'
  });
  assert.equal((sourceDatabase.prepare('SELECT notes FROM applications WHERE id = ?').get(application.id) as { notes: string }).notes,
    'This later edit must not appear in the earlier backup.');

  const overwrite = spawnSync(process.execPath, ['scripts/restore.mjs', backupPath], {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: restoreDirectory, MAXER_DATABASE_KEY: databaseKey },
    encoding: 'utf8'
  });
  assert.notEqual(overwrite.status, 0, 'Restore must refuse to overwrite an existing database.');

  process.stdout.write('SQLite backup/restore rehearsal passed: integrity, owner, jobs, applications, source configuration, schedule, snapshot isolation, permissions, and overwrite protection.\n');
} finally {
  restoredDatabase?.close();
  sourceDatabase?.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (previousDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = previousDatabaseKey;
  rmSync(root, { recursive: true, force: true });
}
