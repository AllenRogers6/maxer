import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { configureDatabase } from './database-key.mjs';

const script = fileURLToPath(new URL('./workspace-transfer.mjs', import.meta.url));
const passphrase = 'transfer passphrase with enough entropy';
const targetKey = 'a'.repeat(64);
const sourceKey = 'd'.repeat(64);

function run(command, directory, extraEnv = {}) {
  return spawnSync(process.execPath, [script, command[0], command[1]], {
    encoding: 'utf8',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MAXER_DATA_DIR: directory,
      MAXER_WORKSPACE_TRANSFER_PASSPHRASE: passphrase,
      ...extraEnv
    }
  });
}

test('portable workspace transfer rekeys the database and encrypts workspace files', () => {
  const root = mkdtempSync(join(tmpdir(), 'maxer-portable-workspace-'));
  const source = join(root, 'source');
  const destination = join(root, 'destination');
  const bundle = join(root, 'portable-transfer');
  const wrongDestination = join(root, 'wrong-passphrase');
  mkdirSync(source, { recursive: true });
  mkdirSync(join(source, 'resumes'), { recursive: true });
  mkdirSync(join(source, 'plugins', 'plugin-a'), { recursive: true });
  writeFileSync(join(source, 'resumes', 'resume.pdf'), Buffer.from('%PDF test resume with private content'));
  writeFileSync(join(source, 'plugins', 'plugin-a', 'manifest.json'), JSON.stringify({ name: 'Private local plugin' }));
  writeFileSync(join(source, 'desktop-settings.json'), JSON.stringify({ autoUpdatesEnabled: true }));
  const database = new Database(join(source, 'maxer.sqlite'));
  database.exec(`
    CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
    CREATE TABLE owners (id INTEGER PRIMARY KEY, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE preferences (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, owner_id INTEGER, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
    CREATE TABLE login_attempts (identifier TEXT PRIMARY KEY, attempts INTEGER NOT NULL);
    CREATE TABLE sample_workspace_data (id TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  database.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run('0001_initial.sql', new Date().toISOString());
  database.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run('private-password-hash', new Date().toISOString());
  database.prepare('INSERT INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(new Date().toISOString(), new Date().toISOString());
  database.prepare('INSERT INTO sessions (token_hash, owner_id, created_at, expires_at) VALUES (?, 1, ?, ?)').run('source-session-token-hash', new Date().toISOString(), new Date(Date.now() + 3600000).toISOString());
  database.prepare('INSERT INTO login_attempts (identifier, attempts) VALUES (?, ?)').run('source-login-attempt', 3);
  database.prepare('INSERT INTO sample_workspace_data (id, value) VALUES (?, ?)').run('1', 'private-workspace-record');
  database.pragma("cipher = 'sqlcipher'");
  database.pragma('legacy = 4');
  database.rekey(Buffer.from(sourceKey, 'hex'));
  assert.equal(database.pragma('integrity_check', { simple: true }), 'ok');
  database.close();

  try {
    assert.notEqual(readFileSync(join(source, 'maxer.sqlite')).subarray(0, 16).toString('hex'), '53514c69746520666f726d6174203300');
    const exported = run(['export', bundle], source, { MAXER_DATABASE_KEY: sourceKey });
    assert.equal(exported.status, 0, exported.stderr || exported.stdout);
    const publicManifest = JSON.parse(readFileSync(join(bundle, 'manifest.json'), 'utf8'));
    assert.equal(publicManifest.format, 'maxer-portable-workspace');
    assert.equal(publicManifest.fileCount, 3);
    assert.equal(readFileSync(join(bundle, 'index.bin'), 'utf8').includes('resume.pdf'), false);
    assert.equal(readFileSync(join(bundle, 'database.bin')).includes(Buffer.from('private-workspace-record')), false);

    mkdirSync(destination);
    writeFileSync(join(destination, 'database-key.enc'), 'destination OS key envelope');
    const imported = run(['import', bundle], destination, { MAXER_DATABASE_KEY: targetKey });
    assert.equal(imported.status, 0, imported.stderr || imported.stdout);
    assert.equal(readFileSync(join(destination, 'resumes', 'resume.pdf')).toString(), '%PDF test resume with private content');
    assert.equal(JSON.parse(readFileSync(join(destination, 'plugins', 'plugin-a', 'manifest.json'), 'utf8')).name, 'Private local plugin');
    assert.deepEqual(JSON.parse(readFileSync(join(destination, 'desktop-settings.json'), 'utf8')), { autoUpdatesEnabled: true });

    const restored = new Database(join(destination, 'maxer.sqlite'));
    try {
      configureDatabase(restored, Buffer.from(targetKey, 'hex'));
      assert.equal(restored.prepare('SELECT value FROM sample_workspace_data WHERE id = ?').get('1').value, 'private-workspace-record');
      assert.equal(restored.prepare('SELECT COUNT(*) AS count FROM sessions').get().count, 0);
      assert.equal(restored.prepare('SELECT COUNT(*) AS count FROM login_attempts').get().count, 0);
      assert.equal(restored.pragma('integrity_check', { simple: true }), 'ok');
    } finally {
      restored.close();
    }

    mkdirSync(wrongDestination);
    writeFileSync(join(wrongDestination, 'database-key.enc'), 'destination OS key envelope');
    const rejected = run(['import', bundle], wrongDestination, {
      MAXER_DATABASE_KEY: 'b'.repeat(64),
      MAXER_WORKSPACE_TRANSFER_PASSPHRASE: 'incorrect transfer passphrase'
    });
    assert.notEqual(rejected.status, 0);
    assert.match(rejected.stderr, /passphrase|integrity|unable to authenticate/i);

    const tamperedBundle = join(root, 'tampered-transfer');
    const tamperedDestination = join(root, 'tampered-destination');
    cpSync(bundle, tamperedBundle, { recursive: true });
    const encryptedResumePath = join(tamperedBundle, 'files', '000000.bin');
    const encryptedResume = readFileSync(encryptedResumePath);
    encryptedResume[0] = encryptedResume[0] ^ 0xff;
    writeFileSync(encryptedResumePath, encryptedResume);
    mkdirSync(tamperedDestination);
    writeFileSync(join(tamperedDestination, 'database-key.enc'), 'destination OS key envelope');
    const tamperedImport = run(['import', tamperedBundle], tamperedDestination, {
      MAXER_DATABASE_KEY: 'f'.repeat(64)
    });
    assert.notEqual(tamperedImport.status, 0);
    assert.match(tamperedImport.stderr, /unable to authenticate|integrity/i);
    assert.equal(existsSync(join(tamperedDestination, 'maxer.sqlite')), false);
    assert.equal(existsSync(join(tamperedDestination, 'resumes')), false);

    const nonEmptyDestination = join(root, 'non-empty-destination');
    mkdirSync(nonEmptyDestination);
    writeFileSync(join(nonEmptyDestination, 'keep.txt'), 'existing data');
    const nonEmptyImport = run(['import', bundle], nonEmptyDestination, {
      MAXER_DATABASE_KEY: '1'.repeat(64)
    });
    assert.notEqual(nonEmptyImport.status, 0);
    assert.match(nonEmptyImport.stderr, /empty destination/i);
    assert.equal(readFileSync(join(nonEmptyDestination, 'keep.txt'), 'utf8'), 'existing data');

    if (process.platform !== 'win32') {
      const symlinkBundle = join(root, 'symlink-transfer');
      const externalFiles = join(root, 'external-transfer-files');
      const symlinkDestination = join(root, 'symlink-destination');
      cpSync(bundle, symlinkBundle, { recursive: true });
      renameSync(join(symlinkBundle, 'files'), externalFiles);
      symlinkSync(externalFiles, join(symlinkBundle, 'files'), 'dir');
      mkdirSync(symlinkDestination);
      writeFileSync(join(symlinkDestination, 'database-key.enc'), 'destination OS key envelope');
      const symlinkRejected = run(['import', symlinkBundle], symlinkDestination, {
        MAXER_DATABASE_KEY: 'c'.repeat(64)
      });
      assert.notEqual(symlinkRejected.status, 0);
      assert.match(symlinkRejected.stderr, /symbolic links|non-directories/i);
      assert.equal(existsSync(join(symlinkDestination, 'maxer.sqlite')), false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('portable workspace transfer rekeys an existing SQLCipher database', () => {
  const root = mkdtempSync(join(tmpdir(), 'maxer-encrypted-workspace-'));
  const source = join(root, 'source');
  const destination = join(root, 'destination');
  const bundle = join(root, 'encrypted-transfer');
  const encryptedSourceKey = 'd'.repeat(64);
  const destinationKey = 'e'.repeat(64);
  mkdirSync(source, { recursive: true });
  const database = new Database(join(source, 'maxer.sqlite'));
  database.pragma("cipher = 'sqlcipher'");
  database.pragma('legacy = 4');
  database.key(Buffer.from(encryptedSourceKey, 'hex'));
  database.exec(`
    CREATE TABLE schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL);
    CREATE TABLE owners (id INTEGER PRIMARY KEY, password_hash TEXT NOT NULL, created_at TEXT NOT NULL);
    CREATE TABLE preferences (id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE sessions (token_hash TEXT PRIMARY KEY);
    CREATE TABLE login_attempts (identifier TEXT PRIMARY KEY);
    CREATE TABLE private_records (id TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);
  database.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run('0001_initial.sql', new Date().toISOString());
  database.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run('encrypted-owner-hash', new Date().toISOString());
  database.prepare('INSERT INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(new Date().toISOString(), new Date().toISOString());
  database.prepare('INSERT INTO private_records (id, value) VALUES (?, ?)').run('secret', 'encrypted database payload');
  database.close();

  try {
    const exported = run(['export', bundle], source, { MAXER_DATABASE_KEY: encryptedSourceKey });
    assert.equal(exported.status, 0, exported.stderr || exported.stdout);
    mkdirSync(destination);
    writeFileSync(join(destination, 'database-key.enc'), 'destination OS key envelope');
    const imported = run(['import', bundle], destination, { MAXER_DATABASE_KEY: destinationKey });
    assert.equal(imported.status, 0, imported.stderr || imported.stdout);

    const restored = new Database(join(destination, 'maxer.sqlite'));
    try {
      configureDatabase(restored, Buffer.from(destinationKey, 'hex'));
      assert.equal(restored.prepare('SELECT value FROM private_records WHERE id = ?').get('secret').value, 'encrypted database payload');
      assert.equal(restored.pragma('integrity_check', { simple: true }), 'ok');
    } finally {
      restored.close();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

