import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { removeVaultCredentialForAccount, requireRecentVaultAuthentication } from './vault.js';

export const CONNECTED_ACCOUNT_STATUSES = ['not_connected', 'connected', 'needs_attention', 'disabled'] as const;
export type ConnectedAccountStatus = typeof CONNECTED_ACCOUNT_STATUSES[number];

export interface SupportedAccountPlatform {
  id: string;
  displayName: string;
  category: string;
  group: string;
}

export interface ConnectedAccount {
  id: string;
  platformId: string;
  platformName: string;
  platformCategory: string;
  displayName: string;
  loginIdentifier: string | null;
  status: ConnectedAccountStatus;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectedAccountInput {
  platformId: string;
  displayName: string;
  loginIdentifier?: string | null | undefined;
  status?: ConnectedAccountStatus | undefined;
  notes?: string | null | undefined;
}

interface StoredAccount extends Omit<ConnectedAccount, 'status'> {
  status: string;
}

function normalizeRequired(value: string, label: string, maximum: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > maximum) throw new Error(`Enter a ${label} between 1 and ${maximum} characters.`);
  return normalized;
}

function normalizeOptional(value: string | null | undefined, label: string, maximum: number): string | null {
  const normalized = value?.trim() ?? '';
  if (normalized.length > maximum) throw new Error(`${label} must be ${maximum} characters or fewer.`);
  return normalized || null;
}

function requirePlatform(platformId: string): void {
  if (!getDatabase().sqlite.prepare('SELECT 1 FROM application_platforms WHERE id = ?').get(platformId)) {
    throw new Error('Choose a supported platform.');
  }
}

function selectAccounts() {
  return getDatabase().sqlite.prepare(
    'SELECT a.id, a.platform_id AS platformId, p.display_name AS platformName, p.category AS platformCategory, a.display_name AS displayName, a.login_identifier AS loginIdentifier, a.status, a.notes, a.created_at AS createdAt, a.updated_at AS updatedAt FROM connected_accounts a JOIN application_platforms p ON p.id = a.platform_id'
  );
}

function mapAccount(row: StoredAccount): ConnectedAccount {
  return { ...row, status: row.status as ConnectedAccountStatus };
}

export function listSupportedAccountPlatforms(): SupportedAccountPlatform[] {
  return getDatabase().sqlite.prepare(
    "SELECT id, display_name AS displayName, category, platform_group AS 'group' FROM application_platforms ORDER BY CASE platform_group WHEN 'common' THEN 0 ELSE 1 END, category, display_name COLLATE NOCASE"
  ).all() as SupportedAccountPlatform[];
}

export function listConnectedAccounts(): ConnectedAccount[] {
  return (selectAccounts().all() as StoredAccount[]).map(mapAccount);
}

export function getConnectedAccount(id: string): ConnectedAccount | null {
  const row = getDatabase().sqlite.prepare(
    'SELECT a.id, a.platform_id AS platformId, p.display_name AS platformName, p.category AS platformCategory, a.display_name AS displayName, a.login_identifier AS loginIdentifier, a.status, a.notes, a.created_at AS createdAt, a.updated_at AS updatedAt FROM connected_accounts a JOIN application_platforms p ON p.id = a.platform_id WHERE a.id = ?'
  ).get(id) as StoredAccount | undefined;
  return row ? mapAccount(row) : null;
}

export function addConnectedAccount(input: ConnectedAccountInput): ConnectedAccount {
  const displayName = normalizeRequired(input.displayName, 'account name', 120);
  requirePlatform(input.platformId);
  const loginIdentifier = normalizeOptional(input.loginIdentifier, 'Login email or username', 320);
  const notes = normalizeOptional(input.notes, 'Notes', 1000);
  const status = input.status ?? 'not_connected';
  if (!CONNECTED_ACCOUNT_STATUSES.includes(status)) throw new Error('Choose a valid account status.');
  const id = randomUUID();
  const now = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'INSERT INTO connected_accounts (id, platform_id, display_name, login_identifier, status, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, input.platformId, displayName, loginIdentifier, status, notes, now, now);
  const account = getConnectedAccount(id);
  if (!account) throw new Error('The account could not be loaded after saving.');
  return account;
}

export function updateConnectedAccount(id: string, input: { platformId?: string | undefined; displayName?: string | undefined; loginIdentifier?: string | null | undefined; status?: ConnectedAccountStatus | undefined; notes?: string | null | undefined }): ConnectedAccount | null {
  const client = getDatabase().sqlite;
  const current = client.prepare(
    'SELECT platform_id AS platformId, display_name AS displayName, login_identifier AS loginIdentifier, status, notes FROM connected_accounts WHERE id = ?'
  ).get(id) as { platformId: string; displayName: string; loginIdentifier: string | null; status: string; notes: string | null } | undefined;
  if (!current) return null;

  const platformId = input.platformId ?? current.platformId;
  requirePlatform(platformId);
  const displayName = input.displayName === undefined ? current.displayName : normalizeRequired(input.displayName, 'account name', 120);
  const loginIdentifier = input.loginIdentifier === undefined ? current.loginIdentifier : normalizeOptional(input.loginIdentifier, 'Login email or username', 320);
  const notes = input.notes === undefined ? current.notes : normalizeOptional(input.notes, 'Notes', 1000);
  const status = input.status ?? current.status as ConnectedAccountStatus;
  if (!CONNECTED_ACCOUNT_STATUSES.includes(status)) throw new Error('Choose a valid account status.');

  client.prepare(
    'UPDATE connected_accounts SET platform_id = ?, display_name = ?, login_identifier = ?, status = ?, notes = ?, updated_at = ? WHERE id = ?'
  ).run(platformId, displayName, loginIdentifier, status, notes, new Date().toISOString(), id);
  return getConnectedAccount(id);
}

export function removeConnectedAccount(id: string): boolean {
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM connected_accounts WHERE id = ?').get(id)) return false;
  if (client.prepare('SELECT 1 FROM browser_profiles WHERE account_id = ?').get(id)) requireRecentVaultAuthentication();
  removeVaultCredentialForAccount(id);
  return client.prepare('DELETE FROM connected_accounts WHERE id = ?').run(id).changes > 0;
}
