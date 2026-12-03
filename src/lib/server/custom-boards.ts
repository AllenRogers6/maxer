import { randomUUID } from 'node:crypto';
import { detectApplicationPlatform, normalizePublicHttpsUrl } from '../application-platforms.js';
import { getDatabase } from './db/index.js';

export interface CustomBoard {
  id: string; displayName: string; url: string; platformId: string; platformName: string;
  enabled: boolean; createdAt: string; updatedAt: string;
}
type StoredBoard = Omit<CustomBoard, 'platformName' | 'enabled'> & { enabled: number };
function mapBoard(row: StoredBoard): CustomBoard {
  return { ...row, enabled: row.enabled === 1, platformName: detectApplicationPlatform(row.url).label };
}

export function listCustomBoards(): CustomBoard[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT id, display_name AS displayName, board_url AS url, platform_id AS platformId, enabled, created_at AS createdAt, updated_at AS updatedAt FROM custom_boards ORDER BY display_name COLLATE NOCASE'
  ).all() as StoredBoard[];
  return rows.map(mapBoard);
}

export function addCustomBoard(input: { displayName: string; url: string }): CustomBoard {
  const displayName = input.displayName.trim();
  const url = normalizePublicHttpsUrl(input.url);
  if (!displayName || displayName.length > 120) throw new Error('Enter a board name between 1 and 120 characters.');
  if (!url) throw new Error('Enter a public HTTPS board URL. Local, private, and non-HTTPS destinations are not allowed.');
  const id = randomUUID();
  const now = new Date().toISOString();
  const platform = detectApplicationPlatform(url);
  try {
    getDatabase().sqlite.prepare(
      'INSERT INTO custom_boards (id, display_name, board_url, platform_id, enabled, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?)'
    ).run(id, displayName, url, platform.id, now, now);
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new Error('This board URL is already saved.', { cause: error });
    throw error;
  }
  return { id, displayName, url, platformId: platform.id, platformName: platform.label, enabled: true, createdAt: now, updatedAt: now };
}

export function updateCustomBoard(id: string, input: { enabled?: boolean | undefined; displayName?: string | undefined; url?: string | undefined }): boolean {
  const client = getDatabase().sqlite;
  const current = client.prepare('SELECT display_name AS displayName, board_url AS url FROM custom_boards WHERE id = ?')
    .get(id) as { displayName: string; url: string } | undefined;
  if (!current) return false;
  const displayName = input.displayName === undefined ? current.displayName : input.displayName.trim();
  const url = input.url === undefined ? current.url : normalizePublicHttpsUrl(input.url);
  if (!displayName || displayName.length > 120) throw new Error('Enter a board name between 1 and 120 characters.');
  if (!url) throw new Error('Enter a public HTTPS board URL. Local, private, and non-HTTPS destinations are not allowed.');
  const platform = detectApplicationPlatform(url);
  try {
    return client.prepare(
      'UPDATE custom_boards SET display_name = ?, board_url = ?, platform_id = ?, enabled = COALESCE(?, enabled), updated_at = ? WHERE id = ?'
    ).run(displayName, url, platform.id, input.enabled === undefined ? null : input.enabled ? 1 : 0, new Date().toISOString(), id).changes > 0;
  } catch (error) {
    if (error instanceof Error && /UNIQUE constraint failed/i.test(error.message)) throw new Error('This board URL is already saved.', { cause: error });
    throw error;
  }
}

export function removeCustomBoard(id: string): boolean {
  return getDatabase().sqlite.prepare('DELETE FROM custom_boards WHERE id = ?').run(id).changes > 0;
}
