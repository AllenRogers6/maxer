import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';

export const BROWSER_EXTENSION_PERMISSIONS = [
  'jobs:read',
  'jobs:write',
  'profile:read',
  'tailoring:write',
  'applications:write'
] as const;

export type BrowserExtensionPermission = typeof BROWSER_EXTENSION_PERMISSIONS[number];

export interface BrowserExtensionConnection {
  id: string;
  name: string;
  permissions: BrowserExtensionPermission[];
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
}

export interface BrowserExtensionAuth {
  connectionId: string;
  ownerId: number;
  name: string;
  permissions: BrowserExtensionPermission[];
}

function parsePermissions(value: string): BrowserExtensionPermission[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((item): item is BrowserExtensionPermission =>
      typeof item === 'string' && (BROWSER_EXTENSION_PERMISSIONS as readonly string[]).includes(item)
    ))];
  } catch {
    return [];
  }
}

function toConnection(row: {
  id: string; name: string; permissions_json: string; created_at: string;
  last_used_at: string | null; revoked_at: string | null;
}): BrowserExtensionConnection {
  return {
    id: row.id,
    name: row.name,
    permissions: parsePermissions(row.permissions_json),
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
    revokedAt: row.revoked_at
  };
}

export function listBrowserExtensionConnections(ownerId: number): BrowserExtensionConnection[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT id, name, permissions_json, created_at, last_used_at, revoked_at FROM browser_extension_connections WHERE owner_id = ? ORDER BY created_at DESC'
  ).all(ownerId) as Array<{
    id: string; name: string; permissions_json: string; created_at: string;
    last_used_at: string | null; revoked_at: string | null;
  }>;
  return rows.map(toConnection);
}

export function createBrowserExtensionConnection(
  ownerId: number,
  name: string,
  permissions: BrowserExtensionPermission[]
): { connection: BrowserExtensionConnection; token: string } {
  const normalizedName = name.trim().slice(0, 80);
  if (!normalizedName) throw new Error('Enter a name for this extension connection.');
  if (!Number.isInteger(ownerId) || ownerId < 1) throw new Error('An authenticated owner is required.');
  if (!Array.isArray(permissions) || permissions.some((item) =>
    !(BROWSER_EXTENSION_PERMISSIONS as readonly string[]).includes(item)
  )) throw new Error('Choose only supported extension permissions.');
  const uniquePermissions = [...new Set(permissions)];
  if (uniquePermissions.length !== permissions.length) throw new Error('Extension permissions must be unique.');
  if (!uniquePermissions.length) throw new Error('Choose at least one extension permission.');

  const client = getDatabase().sqlite;
  const activeCount = Number((client.prepare(
    'SELECT COUNT(*) AS count FROM browser_extension_connections WHERE owner_id = ? AND revoked_at IS NULL'
  ).get(ownerId) as { count: number }).count);
  if (activeCount >= 10) throw new Error('Revoke an unused extension connection before creating another.');

  const id = randomUUID();
  const token = 'maxer_ext_' + randomBytes(32).toString('base64url');
  const timestamp = new Date().toISOString();
  const tokenHash = createHash('sha256').update(token).digest('hex');
  client.transaction(() => {
    client.prepare(
      'INSERT INTO browser_extension_connections (id, owner_id, name, token_hash, permissions_json, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(id, ownerId, normalizedName, tokenHash, JSON.stringify(uniquePermissions), timestamp);
    client.prepare(
      'INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(randomUUID(), 'browser_extension.connection_created', 'browser_extension_connection', id, timestamp);
  })();

  return {
    connection: {
      id, name: normalizedName, permissions: uniquePermissions,
      createdAt: timestamp, lastUsedAt: null, revokedAt: null
    },
    token
  };
}

export function revokeBrowserExtensionConnection(ownerId: number, id: string): boolean {
  const timestamp = new Date().toISOString();
  const client = getDatabase().sqlite;
  const result = client.prepare(
    'UPDATE browser_extension_connections SET revoked_at = ? WHERE id = ? AND owner_id = ? AND revoked_at IS NULL'
  ).run(timestamp, id, ownerId);
  if (result.changes) {
    client.prepare(
      'INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)'
    ).run(randomUUID(), 'browser_extension.connection_revoked', 'browser_extension_connection', id, timestamp);
  }
  return result.changes > 0;
}

export function authenticateBrowserExtension(request: Request): BrowserExtensionAuth | null {
  const header = request.headers.get('authorization');
  if (!header?.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!/^maxer_ext_[A-Za-z0-9_-]{43}$/.test(token)) return null;

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const row = getDatabase().sqlite.prepare(
    'SELECT id, owner_id, name, permissions_json FROM browser_extension_connections WHERE token_hash = ? AND revoked_at IS NULL'
  ).get(tokenHash) as {
    id: string; owner_id: number; name: string; permissions_json: string;
  } | undefined;
  if (!row) return null;

  const now = new Date().toISOString();
  getDatabase().sqlite.prepare('UPDATE browser_extension_connections SET last_used_at = ? WHERE id = ?').run(now, row.id);
  return {
    connectionId: row.id,
    ownerId: row.owner_id,
    name: row.name,
    permissions: parsePermissions(row.permissions_json)
  };
}
