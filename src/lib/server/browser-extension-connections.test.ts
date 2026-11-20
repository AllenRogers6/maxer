import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  authenticateBrowserExtension,
  createBrowserExtensionConnection,
  listBrowserExtensionConnections,
  revokeBrowserExtensionConnection
} from './browser-extension-connections.js';
import { isAllowedBrowserExtensionOrigin } from './request-origin.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-browser-extension-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;
  client.prepare('INSERT OR IGNORE INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run('test-password-hash', new Date().toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('browser extension connections', () => {
  it('issues a scoped token, stores only its hash, and authenticates it', () => {
    const created = createBrowserExtensionConnection(1, 'Chrome on desktop', ['jobs:read', 'profile:read']);
    expect(created.token).toMatch(/^maxer_ext_[A-Za-z0-9_-]{43}$/);
    expect(created.connection).toMatchObject({
      name: 'Chrome on desktop',
      permissions: ['jobs:read', 'profile:read'],
      revokedAt: null,
      lastUsedAt: null
    });

    const row = getDatabase().sqlite.prepare(
      'SELECT token_hash, permissions_json FROM browser_extension_connections WHERE id = ?'
    ).get(created.connection.id) as { token_hash: string; permissions_json: string };
    expect(row.token_hash).toBe(createHash('sha256').update(created.token).digest('hex'));
    expect(row.token_hash).not.toBe(created.token);

    const authenticated = authenticateBrowserExtension(new Request('http://localhost/api/extension/status', {
      headers: { authorization: 'Bearer ' + created.token }
    }));
    expect(authenticated).toMatchObject({
      connectionId: created.connection.id,
      ownerId: 1,
      name: 'Chrome on desktop',
      permissions: ['jobs:read', 'profile:read']
    });
    expect(listBrowserExtensionConnections(1)[0]?.lastUsedAt).toEqual(expect.any(String));
  });

  it('rejects duplicate or unsupported permissions', () => {
    expect(() => createBrowserExtensionConnection(1, 'Duplicate', ['jobs:read', 'jobs:read'])).toThrow(/unique/i);
    expect(() => createBrowserExtensionConnection(1, 'Unsupported', ['jobs:read', 'admin:all'] as never)).toThrow(/supported/i);
    expect(() => createBrowserExtensionConnection(1, 'Empty', [])).toThrow(/at least one/i);
  });

  it('revokes a connection immediately and does not expose it across owners', () => {
    const created = createBrowserExtensionConnection(1, 'Revocable connection', ['jobs:write']);
    expect(revokeBrowserExtensionConnection(2, created.connection.id)).toBe(false);
    expect(revokeBrowserExtensionConnection(1, created.connection.id)).toBe(true);
    expect(authenticateBrowserExtension(new Request('http://localhost/api/extension/status', {
      headers: { authorization: 'Bearer ' + created.token }
    }))).toBeNull();
    expect(listBrowserExtensionConnections(1).find(item => item.id === created.connection.id)?.revokedAt).toEqual(expect.any(String));
  });

  it('accepts only exact Chromium extension origins', () => {
    expect(isAllowedBrowserExtensionOrigin('chrome-extension://abcdefghijklmnopabcdefghijklmnop')).toBe(true);
    expect(isAllowedBrowserExtensionOrigin('chrome-extension://abcdefghijklmnopabcdefghijklmnop/')).toBe(false);
    expect(isAllowedBrowserExtensionOrigin('moz-extension://abcdefghijklmnopabcdefghijklmnop')).toBe(false);
    expect(isAllowedBrowserExtensionOrigin('https://example.com')).toBe(false);
    expect(isAllowedBrowserExtensionOrigin(null)).toBe(false);
  });
});
