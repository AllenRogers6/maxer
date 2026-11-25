import { Buffer } from 'node:buffer';

export function readDatabaseKey() {
  const value = process.env.MAXER_DATABASE_KEY?.trim();
  if (!value) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('Production database maintenance requires MAXER_DATABASE_KEY from the OS keychain or deployment secret manager.');
    }
    return null;
  }
  if (!/^[a-f0-9]{64}$/i.test(value)) throw new Error('MAXER_DATABASE_KEY must be a 256-bit hexadecimal key.');
  return Buffer.from(value, 'hex');
}

export function configureDatabase(database, key) {
  if (!key) return;
  if (!Buffer.isBuffer(key) || key.byteLength !== 32) throw new Error('The database encryption key must be exactly 256 bits.');
  database.pragma("cipher = 'sqlcipher'");
  database.pragma('legacy = 4');
  database.key(key);
  database.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
}

export function encryptPlaintextDatabase(path, Database, key, hasPlaintextHeader) {
  if (!key || !hasPlaintextHeader(path)) return;
  const database = new Database(path);
  try {
    database.pragma("cipher = 'sqlcipher'");
    database.pragma('legacy = 4');
    database.rekey(key);
    database.prepare('SELECT name FROM sqlite_master LIMIT 1').get();
    const integrity = database.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error('Database backup failed SQLCipher integrity verification.');
  } finally {
    database.close();
  }
}
