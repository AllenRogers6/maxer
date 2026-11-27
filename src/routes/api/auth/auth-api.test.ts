import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDatabase } from '#lib/server/db/index.js';
import {
  createSession,
  getSessionOwner,
  ownerExists,
  sessionCookieName
} from '#lib/server/auth.js';
import { GET as getAuthStatus } from './status/+server.js';
import { POST as setupOwner } from './setup/+server.js';
import { POST as login } from './login/+server.js';
import { POST as logout } from './logout/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalCookieSecure = process.env.COOKIE_SECURE;
const password = 'maxer-auth-api-test-password';
let testDirectory: string | undefined;
let initialSessionToken = '';
let activeSessionToken = '';

interface CookieCall {
  name: string;
  value?: string;
  options?: Record<string, unknown>;
}

function makeEvent(
  method: string,
  path: string,
  body?: unknown,
  initialCookies: Map<string, string> = new Map(),
  rawBody?: string
): {
  event: never;
  values: Map<string, string>;
  setCalls: CookieCall[];
  deleteCalls: CookieCall[];
} {
  const url = new URL(path, 'http://127.0.0.1');
  const values = new Map(initialCookies);
  const setCalls: CookieCall[] = [];
  const deleteCalls: CookieCall[] = [];
  const init: RequestInit = { method };

  if (body !== undefined || rawBody !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = rawBody ?? JSON.stringify(body);
  }

  const request = new Request(url, init);
  const cookies = {
    get: (name: string) => values.get(name),
    set: (name: string, value: string, options?: Record<string, unknown>) => {
      values.set(name, value);
      setCalls.push({ name, value, ...(options === undefined ? {} : { options }) });
    },
    delete: (name: string, options?: Record<string, unknown>) => {
      values.delete(name);
      deleteCalls.push({ name, ...(options === undefined ? {} : { options }) });
    }
  };

  return {
    event: { locals: { ownerId: null }, request, url, cookies } as never,
    values,
    setCalls,
    deleteCalls
  };
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-auth-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  process.env.COOKIE_SECURE = 'true';
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalCookieSecure === undefined) delete process.env.COOKIE_SECURE;
  else process.env.COOKIE_SECURE = originalCookieSecure;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('local owner authentication API', () => {
  it('reports an uninitialized workspace and rejects malformed or weak setup requests', async () => {
    expect(ownerExists()).toBe(false);
    expect(await (await getAuthStatus(makeEvent('GET', '/api/auth/status').event)).json()).toEqual({
      initialized: false,
      authenticated: false
    });

    const malformed = await setupOwner(makeEvent('POST', '/api/auth/setup', undefined, new Map(), '{').event);
    const shortPassword = await setupOwner(makeEvent('POST', '/api/auth/setup', {
      password: 'short',
      confirmPassword: 'short'
    }).event);
    const mismatch = await setupOwner(makeEvent('POST', '/api/auth/setup', {
      password,
      confirmPassword: 'a-different-long-password'
    }).event);
    const extraField = await setupOwner(makeEvent('POST', '/api/auth/setup', {
      password,
      confirmPassword: password,
      unexpected: true
    }).event);

    expect(malformed.status).toBe(400);
    expect(shortPassword.status).toBe(400);
    expect(mismatch.status).toBe(400);
    expect(extraField.status).toBe(400);
    expect(ownerExists()).toBe(false);
  });

  it('creates exactly one owner and issues a secure, HTTP-only session cookie', async () => {
    const setup = makeEvent('POST', '/api/auth/setup', {
      password,
      confirmPassword: password
    });
    const response = await setupOwner(setup.event);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(ownerExists()).toBe(true);

    const cookie = setup.setCalls.find((call) => call.name === sessionCookieName());
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.options).toMatchObject({
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: true,
      maxAge: 43200
    });
    initialSessionToken = cookie!.value!;
    expect(getSessionOwner(initialSessionToken)).toBe(1);

    const stored = getDatabase().sqlite.prepare(
      'SELECT token_hash FROM sessions WHERE owner_id = 1'
    ).get() as { token_hash: string };
    expect(stored.token_hash).toBe(createHash('sha256').update(initialSessionToken).digest('hex'));
    expect(stored.token_hash).not.toBe(initialSessionToken);
    expect(setup.deleteCalls.some((call) => call.name === 'maxer_guest')).toBe(true);

    const repeatedSetup = await setupOwner(makeEvent('POST', '/api/auth/setup', {
      password,
      confirmPassword: password
    }).event);
    expect(repeatedSetup.status).toBe(409);
  });

  it('rejects incorrect credentials and rotates the existing session after successful login', async () => {
    const invalidJson = await login(makeEvent('POST', '/api/auth/login', undefined, new Map(), '{').event);
    const missingPassword = await login(makeEvent('POST', '/api/auth/login', {}).event);
    const incorrect = await login(makeEvent('POST', '/api/auth/login', {
      password: 'definitely-the-wrong-password'
    }).event);

    expect(invalidJson.status).toBe(400);
    expect(missingPassword.status).toBe(400);
    expect(incorrect.status).toBe(401);

    const loginEvent = makeEvent('POST', '/api/auth/login', { password }, new Map([
      [sessionCookieName(), initialSessionToken]
    ]));
    const accepted = await login(loginEvent.event);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ ok: true });

    const cookie = loginEvent.setCalls.find((call) => call.name === sessionCookieName());
    expect(cookie?.value).toBeTruthy();
    activeSessionToken = cookie!.value!;
    expect(activeSessionToken).not.toBe(initialSessionToken);
    expect(getSessionOwner(initialSessionToken)).toBeNull();
    expect(getSessionOwner(activeSessionToken)).toBe(1);
    expect(getDatabase().sqlite.prepare('SELECT attempts FROM login_attempts WHERE id = 1').get()).toBeUndefined();
    expect(loginEvent.deleteCalls.some((call) => call.name === 'maxer_guest')).toBe(true);
  });

  it('enforces the login lockout before attempting password verification', async () => {
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO login_attempts (id, window_started_at, attempts) VALUES (1, ?, 5) ON CONFLICT(id) DO UPDATE SET window_started_at = excluded.window_started_at, attempts = 5'
    ).run(now);

    const response = await login(makeEvent('POST', '/api/auth/login', {
      password: 'another-wrong-password'
    }).event);
    expect(response.status).toBe(429);
    expect((await response.json()).error).toMatch(/wait 15 minutes/i);
    expect(getDatabase().sqlite.prepare('SELECT attempts FROM login_attempts WHERE id = 1').get()).toEqual({
      attempts: 5
    });

    getDatabase().sqlite.prepare('DELETE FROM login_attempts WHERE id = 1').run();
  });

  it('expires and removes stale session records', () => {
    const token = createSession();
    const tokenHash = createHash('sha256').update(token).digest('hex');
    getDatabase().sqlite.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?')
      .run('2000-01-01T00:00:00.000Z', tokenHash);

    expect(getSessionOwner(token)).toBeNull();
    expect(getDatabase().sqlite.prepare('SELECT token_hash FROM sessions WHERE token_hash = ?').get(tokenHash)).toBeUndefined();
    expect(getSessionOwner('unrecognized-session-token')).toBeNull();
    expect(getSessionOwner('x'.repeat(129))).toBeNull();
  });

  it('revokes the active session and clears both authentication cookies on logout', async () => {
    const logoutEvent = makeEvent('POST', '/api/auth/logout', undefined, new Map([
      [sessionCookieName(), activeSessionToken],
      ['maxer_guest', 'guest-token']
    ]));
    const response = await logout(logoutEvent.event);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(getSessionOwner(activeSessionToken)).toBeNull();
    expect(logoutEvent.values.has(sessionCookieName())).toBe(false);
    expect(logoutEvent.values.has('maxer_guest')).toBe(false);
    expect(logoutEvent.deleteCalls.map((call) => call.name)).toEqual([
      sessionCookieName(),
      'maxer_guest'
    ]);
    expect(logoutEvent.deleteCalls[0]?.options).toMatchObject({
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: true,
      maxAge: 0
    });
  });
});
