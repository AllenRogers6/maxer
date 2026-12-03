import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';

export interface MailboxIntegrationStatus {
  protocol: 'IMAP' | 'POP3';
  email: string | null;
  provider: string;
  configured: boolean;
  authMode: 'oauth2' | 'password' | 'missing';
}

export interface CalendarFeedStatus {
  enabled: boolean;
  createdAt: string | null;
  lastAccessedAt: string | null;
}

function envValue(name: string): string | null {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

export function getMailboxIntegrationStatus(): MailboxIntegrationStatus[] {
  return (['IMAP', 'POP3'] as const).map((protocol) => {
    const prefix = 'MAXER_EMAIL_' + protocol;
    const email = envValue(prefix + '_USER');
    const host = envValue(prefix + '_HOST');
    const hasOAuth = Boolean(envValue(prefix + '_ACCESS_TOKEN') ||
      (envValue(prefix + '_OAUTH_REFRESH_TOKEN') && envValue(prefix + '_OAUTH_CLIENT_ID')));
    const hasPassword = Boolean(process.env[prefix + '_PASSWORD']?.length);
    const authMode = hasOAuth ? 'oauth2' : hasPassword ? 'password' : 'missing';
    const configured = Boolean(email && host && authMode !== 'missing');
    const lowerHost = host?.toLowerCase() ?? '';
    const provider = lowerHost.includes('gmail') || lowerHost.includes('google') ? 'Google'
      : lowerHost.includes('outlook') || lowerHost.includes('office365') ? 'Microsoft'
      : host ? 'Custom mailbox' : 'Not configured';
    return { protocol, email, provider, configured, authMode };
  });
}

export function getCalendarFeedStatus(ownerId: number): CalendarFeedStatus {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new Error('Authentication required.');
  const row = getDatabase().sqlite.prepare(
    'SELECT created_at AS createdAt, last_accessed_at AS lastAccessedAt FROM calendar_feed_tokens WHERE owner_id = ?'
  ).get(ownerId) as { createdAt: string; lastAccessedAt: string | null } | undefined;
  return row
    ? { enabled: true, createdAt: row.createdAt, lastAccessedAt: row.lastAccessedAt }
    : { enabled: false, createdAt: null, lastAccessedAt: null };
}

export function rotateCalendarFeedToken(ownerId: number): { token: string; path: string; createdAt: string } {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new Error('Authentication required.');
  const token = randomBytes(32).toString('base64url');
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  getDatabase().sqlite.prepare(`INSERT INTO calendar_feed_tokens (id, owner_id, token_hash, created_at, last_accessed_at)
    VALUES (?, ?, ?, ?, NULL)
    ON CONFLICT(owner_id) DO UPDATE SET id = excluded.id, token_hash = excluded.token_hash,
    created_at = excluded.created_at, last_accessed_at = NULL`).run(id, ownerId, tokenHash, createdAt);
  return { token, path: '/api/calendar/feed/' + token, createdAt };
}

export function revokeCalendarFeedToken(ownerId: number): boolean {
  if (!Number.isSafeInteger(ownerId) || ownerId < 1) throw new Error('Authentication required.');
  return getDatabase().sqlite.prepare('DELETE FROM calendar_feed_tokens WHERE owner_id = ?').run(ownerId).changes > 0;
}

export function resolveCalendarFeedOwner(token: string): number | null {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT owner_id AS ownerId FROM calendar_feed_tokens WHERE token_hash = ?')
    .get(tokenHash) as { ownerId: number } | undefined;
  if (!row) return null;
  client.prepare('UPDATE calendar_feed_tokens SET last_accessed_at = ? WHERE token_hash = ?')
    .run(new Date().toISOString(), tokenHash);
  return row.ownerId;
}
