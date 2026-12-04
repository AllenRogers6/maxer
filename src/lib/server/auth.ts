import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { getSessionIdleTimeoutMs } from './security-settings.js';

const PASSWORD_PARAMS = { N: 131072, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const SESSION_SECONDS = 12 * 60 * 60;
const COOKIE_NAME = 'maxer_session';

function deriveKey(password: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, PASSWORD_PARAMS, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

export function sessionCookieName(): string {
  return COOKIE_NAME;
}

export function ownerExists(): boolean {
  return Boolean(getDatabase().sqlite.prepare('SELECT 1 FROM owners WHERE id = 1').get());
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await deriveKey(password, salt, 64);
  return ['scrypt', PASSWORD_PARAMS.N, PASSWORD_PARAMS.r, PASSWORD_PARAMS.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt' || parts[1] !== String(PASSWORD_PARAMS.N) || parts[2] !== String(PASSWORD_PARAMS.r) || parts[3] !== String(PASSWORD_PARAMS.p)) return false;

  const salt = Buffer.from(parts[4] ?? '', 'base64url');
  const expected = Buffer.from(parts[5] ?? '', 'base64url');
  if (salt.length !== 16 || expected.length !== 64) return false;

  const actual = await deriveKey(password, salt, expected.length);
  return timingSafeEqual(actual, expected);
}

export async function updateOwnerPassword(password: string): Promise<void> {
  const passwordHash = await hashPassword(password);
  const client = getDatabase().sqlite;
  client.transaction(() => {
    const update = client.prepare('UPDATE owners SET password_hash = ? WHERE id = 1').run(passwordHash);
    if (update.changes !== 1) throw new Error('The temporary profile owner could not be updated.');
    client.prepare('DELETE FROM login_attempts WHERE id = 1').run();
  })();
}

export async function createOwner(password: string): Promise<void> {
  const passwordHash = await hashPassword(password);
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();

  try {
    client.transaction(() => {
      client.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run(passwordHash, now);
      client.prepare('INSERT INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
    })();
  } catch (error) {
    if (error instanceof Error && (error.message.includes('UNIQUE') || error.message.includes('PRIMARY KEY'))) {
      throw new Error('Owner account has already been initialized.', { cause: error });
    }
    throw error;
  }
}

export async function authenticate(password: string): Promise<boolean> {
  const client = getDatabase().sqlite;
  const now = Date.now();
  const row = client.prepare('SELECT window_started_at, attempts FROM login_attempts WHERE id = 1').get() as { window_started_at: string; attempts: number } | undefined;
  const activeWindow = row && now - Date.parse(row.window_started_at) < 15 * 60 * 1000;

  if (activeWindow && row.attempts >= 5) throw new Error('Too many attempts. Wait 15 minutes before trying again.');

  const owner = client.prepare('SELECT password_hash FROM owners WHERE id = 1').get() as { password_hash: string } | undefined;
  if (!owner || !(await verifyPassword(password, owner.password_hash))) {
    const started = activeWindow ? row.window_started_at : new Date(now).toISOString();
    const attempts = activeWindow ? row.attempts + 1 : 1;
    client.prepare('INSERT INTO login_attempts (id, window_started_at, attempts) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET window_started_at = excluded.window_started_at, attempts = excluded.attempts').run(started, attempts);
    return false;
  }

  client.prepare('DELETE FROM login_attempts WHERE id = 1').run();
  return true;
}

export function createSession(): string {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const now = new Date();
  getDatabase().sqlite.prepare('INSERT INTO sessions (token_hash, owner_id, created_at, expires_at, last_seen_at) VALUES (?, 1, ?, ?, ?)')
    .run(tokenHash, now.toISOString(), new Date(now.getTime() + SESSION_SECONDS * 1000).toISOString(), now.toISOString());
  return token;
}

export function getSessionOwner(token: string | undefined): number | null {
  if (!token || token.length > 128) return null;

  const hash = createHash('sha256').update(token).digest('hex');
  const now = new Date().toISOString();
  const row = getDatabase().sqlite.prepare('SELECT owner_id, expires_at, last_seen_at FROM sessions WHERE token_hash = ?').get(hash) as { owner_id: number; expires_at: string; last_seen_at: string } | undefined;
  if (!row) return null;

  const idleTimeoutMs = getSessionIdleTimeoutMs();
  if (row.expires_at <= now || (idleTimeoutMs > 0 && Date.now() - Date.parse(row.last_seen_at) > idleTimeoutMs)) {
    getDatabase().sqlite.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }

  getDatabase().sqlite.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(now, hash);
  return row.owner_id;
}

export function revokeSession(token: string | undefined): void {
  if (!token || token.length > 128) return;
  const hash = createHash('sha256').update(token).digest('hex');
  getDatabase().sqlite.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
}

export function sessionCookieOptions() {
  return { path: '/', httpOnly: true, sameSite: 'strict' as const, secure: process.env.COOKIE_SECURE === 'true', maxAge: SESSION_SECONDS };
}
