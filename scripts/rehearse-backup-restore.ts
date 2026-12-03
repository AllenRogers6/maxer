import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import Database from 'better-sqlite3';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createOwner } from '../src/lib/server/auth.js';
import { addManualJob, addSource, createApplication, updateApplication } from '../src/lib/server/jobs.js';
import { getDatabase } from '../src/lib/server/db/index.js';
import { configureDatabaseEncryption, hasPlaintextSqliteHeader } from '../src/lib/server/db/database-crypto.js';
import { updateSearchSchedule } from '../src/lib/server/scheduler.js';
import { createVault, lockVault } from '../src/lib/server/vault.js';
import { saveApplicationAnswerDraft } from '../src/lib/server/application-automation.js';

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

  await createVault('backup-rehearsal-vault-password');
  const applicationAnswerFixtures = [
    {
      questionKey: 'question-aaaaaaaaaaaaaaaaaaaa',
      answer: 'Reviewed employer-specific answer that must survive an encrypted database restore.',
      reviewed: true
    },
    {
      questionKey: 'question-bbbbbbbbbbbbbbbbbbbb',
      answer: 'Unreviewed employer-specific answer that must survive an encrypted database restore.',
      reviewed: false
    }
  ] as const;
  for (const fixture of applicationAnswerFixtures) {
    saveApplicationAnswerDraft(application.id, fixture.questionKey, fixture.answer, fixture.reviewed, false);
  }
  type ApplicationAnswerDraftRow = {
    id: string;
    application_id: string;
    question_key: string;
    ciphertext: string;
    reviewed_at: string | null;
    created_at: string;
    updated_at: string;
  };
  const expectedApplicationAnswerDrafts = sourceDatabase.prepare(
    'SELECT id, application_id, question_key, ciphertext, reviewed_at, created_at, updated_at FROM application_answer_drafts WHERE application_id = ? ORDER BY question_key'
  ).all(application.id) as ApplicationAnswerDraftRow[];
  assert.equal(expectedApplicationAnswerDrafts.length, applicationAnswerFixtures.length);
  const reviewedApplicationAnswerDraft = expectedApplicationAnswerDrafts.find(
    (draft) => draft.question_key === applicationAnswerFixtures[0].questionKey
  );
  const unreviewedApplicationAnswerDraft = expectedApplicationAnswerDrafts.find(
    (draft) => draft.question_key === applicationAnswerFixtures[1].questionKey
  );
  assert.ok(reviewedApplicationAnswerDraft, 'The reviewed application answer draft must exist before backup.');
  assert.ok(unreviewedApplicationAnswerDraft, 'The unreviewed application answer draft must exist before backup.');
  assert.ok(reviewedApplicationAnswerDraft.reviewed_at);
  assert.equal(unreviewedApplicationAnswerDraft.reviewed_at, null);
  assert.equal((sourceDatabase.prepare('SELECT COUNT(*) AS count FROM application_answer_library').get() as { count: number }).count, 0,
    'Application-only drafts must not be copied into the global reusable-answer library.');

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
  run(['scripts/verify-backup.mjs', backupPath], sourceDirectory);

  const invalidBackupPath = join(root, 'invalid-backup.sqlite');
  writeFileSync(invalidBackupPath, 'not an encrypted Maxer database');
  const invalidVerification = spawnSync(process.execPath, ['scripts/verify-backup.mjs', invalidBackupPath], {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: sourceDirectory, MAXER_DATABASE_KEY: databaseKey },
    encoding: 'utf8'
  });
  assert.equal(invalidVerification.error, undefined, invalidVerification.error?.message);
  assert.notEqual(invalidVerification.status, 0, 'Backup verification must reject an invalid selected file.');
  assert.equal(readFileSync(invalidBackupPath, 'utf8'), 'not an encrypted Maxer database',
    'Verification must not modify the selected backup file.');
  const backupStatusPath = join(sourceDirectory, 'last-successful-backup.json');
  assert.equal(existsSync(backupStatusPath), true, 'A successful backup must record its local status.');
  const backupStatus = JSON.parse(readFileSync(backupStatusPath, 'utf8')) as {
    version: number;
    lastSuccessfulAt: string;
    backupPath: string;
    fileName: string;
    sizeBytes: number;
    includesKeySidecar: boolean;
  };
  assert.equal(backupStatus.version, 1);
  assert.equal(Number.isNaN(Date.parse(backupStatus.lastSuccessfulAt)), false);
  assert.equal(backupStatus.backupPath, backupPath);
  assert.equal(backupStatus.fileName, backupPath.split(/[\\/]/).at(-1));
  assert.equal(backupStatus.sizeBytes, statSync(backupPath).size);
  assert.equal(typeof backupStatus.includesKeySidecar, 'boolean');
  if (backupStatus.includesKeySidecar) {
    assert.equal(existsSync(backupPath + '.key.enc'), true, 'Encrypted database backups must retain their wrapped-key sidecar.');
  }
  assert.equal(statSync(backupStatusPath).mode & 0o077, 0, 'Backup status metadata must not be group/world accessible.');
  assert.equal(statSync(backupPath).mode & 0o777, 0o600);
  assert.equal(hasPlaintextSqliteHeader(backupPath), false, 'The database backup must be SQLCipher-encrypted.');
  const encryptedBackup = readFileSync(backupPath);
  try {
    for (const fixture of applicationAnswerFixtures) {
      assert.equal(encryptedBackup.includes(Buffer.from(fixture.answer, 'utf8')), false,
        'Application screening answers must not appear as plaintext in the database backup.');
    }
  } finally {
    encryptedBackup.fill(0);
  }

  saveApplicationAnswerDraft(
    application.id,
    applicationAnswerFixtures[0].questionKey,
    'This later answer edit must not appear in the earlier backup.',
    false,
    false
  );
  const changedSourceDraft = sourceDatabase.prepare(
    'SELECT ciphertext FROM application_answer_drafts WHERE application_id = ? AND question_key = ?'
  ).get(application.id, applicationAnswerFixtures[0].questionKey) as { ciphertext: string };
  assert.notEqual(changedSourceDraft.ciphertext, reviewedApplicationAnswerDraft.ciphertext,
    'The source answer draft must change after the backup snapshot.');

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

  const restoredApplicationAnswerDrafts = restoredDatabase.prepare(
    'SELECT id, application_id, question_key, ciphertext, reviewed_at, created_at, updated_at FROM application_answer_drafts WHERE application_id = ? ORDER BY question_key'
  ).all(application.id) as ApplicationAnswerDraftRow[];
  assert.deepEqual(restoredApplicationAnswerDrafts, expectedApplicationAnswerDrafts,
    'The full encrypted database backup must preserve application-specific answer draft rows and ciphertext.');
  assert.equal((restoredDatabase.prepare('SELECT COUNT(*) AS count FROM application_answer_library').get() as { count: number }).count, 0,
    'Application-only answer drafts must remain separate from the global reusable-answer library.');
  assert.deepEqual(restoredDatabase.pragma('foreign_key_check'), [],
    'Restored application answer drafts must retain valid application references.');

  const restoredVaultVerification = [
    "import assert from 'node:assert/strict';",
    "import { getDatabase } from './src/lib/server/db/index.js';",
    "import { unlockVault, lockVault } from './src/lib/server/vault.js';",
    "import { listApplicationAnswerDrafts } from './src/lib/server/application-automation.js';",
    'const database = getDatabase().sqlite;',
    'try {',
    "  assert.equal(await unlockVault('backup-rehearsal-vault-password'), true, 'The restored Vault must unlock with its original master password.');",
    '  const drafts = listApplicationAnswerDrafts(' + JSON.stringify(application.id) + ');',
    '  const answers = new Map(drafts.map((draft) => [draft.questionKey, draft.answer]));',
    ...applicationAnswerFixtures.map((fixture) =>
      '  assert.equal(answers.get(' + JSON.stringify(fixture.questionKey) + '), ' + JSON.stringify(fixture.answer) + ');'
    ),
    '} finally {',
    '  await lockVault();',
    '  database.close();',
    '}'
  ].join('\n');
  const restoredVaultResult = spawnSync(process.execPath, [
    '--import', 'tsx', '--input-type=module', '--eval', restoredVaultVerification
  ], {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: restoreDirectory, MAXER_DATABASE_KEY: databaseKey },
    encoding: 'utf8'
  });
  assert.equal(restoredVaultResult.error, undefined, restoredVaultResult.error?.message);
  assert.equal(restoredVaultResult.status, 0, restoredVaultResult.stdout + restoredVaultResult.stderr,
    'The restored database must independently unlock the Vault and decrypt its application-specific answers.');

  const overwrite = spawnSync(process.execPath, ['scripts/restore.mjs', backupPath], {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: restoreDirectory, MAXER_DATABASE_KEY: databaseKey },
    encoding: 'utf8'
  });
  assert.notEqual(overwrite.status, 0, 'Restore must refuse to overwrite an existing database.');

  process.stdout.write('SQLite backup/restore rehearsal passed: integrity, owner, jobs, applications, encrypted application-answer drafts, source configuration, schedule, snapshot isolation, permissions, and overwrite protection.\n');
} finally {
  await lockVault();
  restoredDatabase?.close();
  sourceDatabase?.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (previousDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = previousDatabaseKey;
  rmSync(root, { recursive: true, force: true });
}
