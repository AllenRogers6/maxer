import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  getCalendarFeedStatus, getMailboxIntegrationStatus, resolveCalendarFeedOwner,
  revokeCalendarFeedToken, rotateCalendarFeedToken
} from './ecosystem-integrations.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-ecosystem-integrations-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase().sqlite.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)')
    .run('ecosystem-test-owner', new Date().toISOString());
});

afterEach(() => vi.unstubAllEnvs());

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('mailbox integration status', () => {
  it('reports configured Google OAuth and Microsoft password mailboxes without exposing credentials', () => {
    vi.stubEnv('MAXER_EMAIL_IMAP_HOST', 'imap.gmail.com');
    vi.stubEnv('MAXER_EMAIL_IMAP_USER', 'candidate@gmail.com');
    vi.stubEnv('MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID', 'google-client-id');
    vi.stubEnv('MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN', 'google-refresh-token');
    vi.stubEnv('MAXER_EMAIL_POP3_HOST', 'outlook.office365.com');
    vi.stubEnv('MAXER_EMAIL_POP3_USER', 'candidate@outlook.com');
    vi.stubEnv('MAXER_EMAIL_POP3_PASSWORD', 'mailbox-password');

    const status = getMailboxIntegrationStatus();
    expect(status).toEqual([
      { protocol: 'IMAP', email: 'candidate@gmail.com', provider: 'Google', configured: true, authMode: 'oauth2' },
      { protocol: 'POP3', email: 'candidate@outlook.com', provider: 'Microsoft', configured: true, authMode: 'password' }
    ]);
    expect(JSON.stringify(status)).not.toContain('refresh-token');
    expect(JSON.stringify(status)).not.toContain('mailbox-password');
  });
});

describe('private calendar subscription tokens', () => {
  it('stores only a token hash and resolves a token to its workspace owner', () => {
    expect(getCalendarFeedStatus(1)).toEqual({ enabled: false, createdAt: null, lastAccessedAt: null });
    const created = rotateCalendarFeedToken(1);
    expect(created.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(created.path).toBe('/api/calendar/feed/' + created.token);
    expect(resolveCalendarFeedOwner(created.token)).toBe(1);
    const stored = getDatabase().sqlite.prepare(
      'SELECT token_hash AS tokenHash, last_accessed_at AS lastAccessedAt FROM calendar_feed_tokens WHERE owner_id = ?'
    ).get(1) as { tokenHash: string; lastAccessedAt: string | null };
    expect(stored.tokenHash).toBe(createHash('sha256').update(created.token).digest('hex'));
    expect(stored.tokenHash).not.toBe(created.token);
    expect(stored.lastAccessedAt).toBeTruthy();
    expect(getCalendarFeedStatus(1)).toMatchObject({ enabled: true, createdAt: created.createdAt });
  });

  it('invalidates earlier URLs when rotated and when revoked', () => {
    const first = rotateCalendarFeedToken(1);
    const second = rotateCalendarFeedToken(1);
    expect(resolveCalendarFeedOwner(first.token)).toBeNull();
    expect(resolveCalendarFeedOwner(second.token)).toBe(1);
    expect(revokeCalendarFeedToken(1)).toBe(true);
    expect(resolveCalendarFeedOwner(second.token)).toBeNull();
    expect(getCalendarFeedStatus(1).enabled).toBe(false);
    expect(revokeCalendarFeedToken(1)).toBe(false);
  });

  it('rejects malformed bearer tokens and invalid owner identifiers', () => {
    expect(resolveCalendarFeedOwner('not-a-token')).toBeNull();
    expect(() => getCalendarFeedStatus(0)).toThrow(/authentication/i);
    expect(() => rotateCalendarFeedToken(0)).toThrow(/authentication/i);
    expect(() => revokeCalendarFeedToken(0)).toThrow(/authentication/i);
  });
});
