import { afterEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { configureDatabaseEncryption, decryptDatabaseSecret, encryptDatabaseSecret, encryptPlaintextDatabase, getDatabaseEncryptionKey, hasPlaintextSqliteHeader } from './database-crypto.js';

const directories: string[] = [];

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('SQLCipher database encryption', () => {
  it('encrypts the database and preserves FTS5, WAL, and optimize behavior', () => {
    const directory = mkdtempSync(join(tmpdir(), 'maxer-sqlcipher-'));
    directories.push(directory);
    const path = join(directory, 'maxer.sqlite');
    const key = randomBytes(32);
    const database = new Database(path);
    try {
      database.exec('CREATE TABLE documents (id INTEGER PRIMARY KEY, content TEXT NOT NULL)');
      database.exec('CREATE VIRTUAL TABLE documents_fts USING fts5(content)');
      database.prepare('INSERT INTO documents (content) VALUES (?)').run('Private resume evidence');
      database.prepare('INSERT INTO documents_fts (content) VALUES (?)').run('Private resume evidence');
    } finally {
      database.close();
    }
    encryptPlaintextDatabase(path, Database, key);
    expect(hasPlaintextSqliteHeader(path)).toBe(false);
    expect(readFileSync(path).subarray(0, 16).toString('binary')).not.toBe('SQLite format 3\0');

    const reopened = new Database(path);
    try {
      configureDatabaseEncryption(reopened, key);
      reopened.pragma('journal_mode = WAL');
      reopened.pragma('foreign_keys = ON');
      reopened.pragma('busy_timeout = 5000');
      expect(reopened.prepare('SELECT content FROM documents WHERE id = 1').get())
        .toEqual({ content: 'Private resume evidence' });
      expect(reopened.prepare('SELECT rowid FROM documents_fts WHERE documents_fts MATCH ?')
        .all('evidence')).toHaveLength(1);
      reopened.pragma('wal_checkpoint(TRUNCATE)');
      reopened.pragma('optimize');
      expect(reopened.pragma('integrity_check', { simple: true })).toBe('ok');
    } finally {
      reopened.close();
    }
  });

  it('rejects an incorrect encryption key', () => {
    const directory = mkdtempSync(join(tmpdir(), 'maxer-sqlcipher-wrong-key-'));
    directories.push(directory);
    const path = join(directory, 'maxer.sqlite');
    const key = randomBytes(32);
    const database = new Database(path);
    database.pragma("cipher = 'sqlcipher'");
    database.pragma('legacy = 4');
    database.key(key);
    database.exec('CREATE TABLE secrets (value TEXT NOT NULL)');
    database.prepare('INSERT INTO secrets (value) VALUES (?)').run('never plaintext');
    database.close();

    const wrongKeyDatabase = new Database(path);
    try {
      expect(() => configureDatabaseEncryption(wrongKeyDatabase, randomBytes(32))).toThrow(Error);
    } finally {
      wrongKeyDatabase.close();
    }
  });

  it('removes the production key from the process environment after loading it', async () => {
    const previousMode = process.env.NODE_ENV;
    const previousKey = process.env.MAXER_DATABASE_KEY;
    process.env.NODE_ENV = 'production';
    process.env.MAXER_DATABASE_KEY = 'ab'.repeat(32);
    try {
      expect(getDatabaseEncryptionKey()).toEqual(Buffer.from('ab'.repeat(32), 'hex'));
      expect(process.env.MAXER_DATABASE_KEY).toBeUndefined();
    } finally {
      if (previousMode === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = previousMode;
      if (previousKey === undefined) delete process.env.MAXER_DATABASE_KEY;
      else process.env.MAXER_DATABASE_KEY = previousKey;
    }
  });

  it('encrypts external provider API keys with authenticated encryption', () => {
    getDatabaseEncryptionKey();
    const secret = 'provider-secret-test-value';
    const encrypted = encryptDatabaseSecret(secret);
    expect(encrypted).toMatch(/^v1:/);
    expect(encrypted).not.toContain(secret);
    expect(decryptDatabaseSecret(encrypted)).toBe(secret);
    const tamperedPayload = Buffer.from(encrypted.slice(3), 'base64');
    if (tamperedPayload.length === 0) throw new Error('The encrypted payload is unexpectedly empty.');
    const lastByteIndex = tamperedPayload.length - 1;
    tamperedPayload.writeUInt8(tamperedPayload.readUInt8(lastByteIndex) ^ 1, lastByteIndex);
    expect(() => decryptDatabaseSecret('v1:' + tamperedPayload.toString('base64'))).toThrow('integrity check');
  });

  it('rejects keys that are not 256 bits', () => {
    const database = new Database(':memory:');
    try {
      expect(() => configureDatabaseEncryption(database, Buffer.alloc(16))).toThrow('exactly 256 bits');
    } finally {
      database.close();
    }
  });
});
