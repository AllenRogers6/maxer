import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { getDatabase } from './db/index.js';

const execFileAsync = promisify(execFile);
const PROVIDERS = ['keepassxc', 'bitwarden', '1password', 'protonpass'] as const;
export type CredentialProvider = typeof PROVIDERS[number];
const SUPPORTED_HOSTS = new Set(['boards.greenhouse.io', 'job-boards.greenhouse.io', 'jobs.lever.co']);

export interface ProviderStatus {
  id: CredentialProvider;
  name: string;
  installed: boolean;
  unlocked: boolean;
  message: string;
}

export interface ProviderItem {
  id: string;
  title: string;
  username: string | null;
  url: string | null;
  vaultName: string | null;
}

export interface ProviderLink {
  accountId: string;
  accountName: string;
  platformName: string;
  provider: CredentialProvider;
  itemRef: string;
  itemTitle: string;
  vaultName: string | null;
  itemUrl: string;
  linkedAt: string;
  updatedAt: string;
}

export interface ExternalCredential {
  username: string | null;
  password: string;
  url: string | null;
}

const NAMES: Record<CredentialProvider, string> = {
  keepassxc: 'KeePassXC',
  bitwarden: 'Bitwarden',
  '1password': '1Password',
  protonpass: 'Proton Pass'
};

function auditProviderEvent(eventType: string, accountId: string): void {
  getDatabase().sqlite.prepare(
    'INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(randomUUID(), eventType, 'credential_provider_link', accountId, new Date().toISOString());
}

function requireProvider(value: string): CredentialProvider {
  if (!(PROVIDERS as readonly string[]).includes(value)) throw new Error('Unsupported password manager.');
  return value as CredentialProvider;
}

function providerEnvironment(command: string): NodeJS.ProcessEnv {
  const allowed = [
    'PATH', 'PATHEXT', 'HOME', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH',
    'APPDATA', 'LOCALAPPDATA', 'SYSTEMROOT', 'COMSPEC', 'TMP', 'TEMP',
    'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_RUNTIME_DIR', 'DBUS_SESSION_BUS_ADDRESS',
    'DISPLAY', 'WAYLAND_DISPLAY', 'LANG', 'LC_ALL'
  ];
  const env: NodeJS.ProcessEnv = {};
  for (const name of allowed) if (process.env[name]) env[name] = process.env[name];
  if (command === 'bw') {
    for (const name of ['BW_SESSION', 'BITWARDENCLI_APPDATA_DIR']) if (process.env[name]) env[name] = process.env[name];
  }
  if (command === 'op') {
    if (process.env.OP_ACCOUNT) env.OP_ACCOUNT = process.env.OP_ACCOUNT;
    for (const [name, value] of Object.entries(process.env)) {
      if (name.startsWith('OP_SESSION_') && value) env[name] = value;
    }
  }
  return env;
}

async function run(command: string, args: string[]): Promise<string> {
  try {
    const result = await execFileAsync(command, args, {
      timeout: 10_000,
      maxBuffer: 2 * 1024 * 1024,
      windowsHide: true,
      env: providerEnvironment(command)
    });
    return result.stdout;
  } catch {
    throw new Error('The password manager is unavailable, locked, or not authorized for Maxer.');
  }
}

function parseJson(value: string): unknown {
  try { return JSON.parse(value) as unknown; } catch { throw new Error('The password manager returned an unsupported response.'); }
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function getNestedString(value: unknown, names: string[]): string | null {
  const target = new Set(names.map((name) => name.toLowerCase()));
  const visit = (current: unknown, depth: number): string | null => {
    if (depth > 7 || !current || typeof current !== 'object') return null;
    if (Array.isArray(current)) {
      for (const item of current.slice(0, 500)) {
        const found = visit(item, depth + 1);
        if (found) return found;
      }
      return null;
    }
    for (const [key, entry] of Object.entries(current as Record<string, unknown>)) {
      if (target.has(key.toLowerCase()) && typeof entry === 'string' && entry.trim()) return entry;
    }
    for (const entry of Object.values(current as Record<string, unknown>)) {
      const found = visit(entry, depth + 1);
      if (found) return found;
    }
    return null;
  };
  return visit(value, 0);
}

function onePasswordField(item: unknown, label: string): string | null {
  const object = asObject(item);
  const fields = Array.isArray(object.fields) ? object.fields : [];
  for (const field of fields) {
    const value = asObject(field);
    if (String(value.label ?? value.name ?? '').toLowerCase() === label.toLowerCase() ||
        String(value.id ?? '').toLowerCase() === label.toLowerCase()) {
      if (typeof value.value === 'string' && value.value) return value.value;
    }
  }
  return null;
}

function labelledField(value: unknown, label: string): string | null {
  const target = label.toLowerCase();
  const visit = (current: unknown, depth: number): string | null => {
    if (depth > 7 || !current || typeof current !== 'object') return null;
    if (Array.isArray(current)) {
      for (const field of current.slice(0, 500)) {
        const row = asObject(field);
        const name = String(row.name ?? row.label ?? row.title ?? row.key ?? '').toLowerCase();
        if (name === target && typeof row.value === 'string' && row.value) return row.value;
        const nested = visit(field, depth + 1);
        if (nested) return nested;
      }
      return null;
    }
    for (const field of Object.values(current as Record<string, unknown>)) {
      const nested = visit(field, depth + 1);
      if (nested) return nested;
    }
    return null;
  };
  return visit(value, 0);
}

function normalizeUrl(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || !SUPPORTED_HOSTS.has(url.hostname.toLowerCase())) return null;
    return url.origin;
  } catch { return null; }
}

function itemFromUnknown(provider: CredentialProvider, value: unknown): ProviderItem | null {
  const row = asObject(value);
  if (provider === 'bitwarden' && row.type !== 1) return null;
  const title = String(row.name ?? row.title ?? row.label ?? '').trim();
  const id = String(row.id ?? row.uuid ?? row.item_id ?? '').trim();
  if (!title || !id || title.length > 256 || id.length > 256) return null;
  let url: unknown = row.url ?? row.website;
  if (provider === 'bitwarden') {
    const login = asObject(row.login);
    const uris = Array.isArray(login.uris) ? login.uris : [];
    url = asObject(uris[0]).uri ?? url;
  } else if (provider === '1password') {
    url = onePasswordField(row, 'website') ?? onePasswordField(row, 'url') ?? url;
    const urls = Array.isArray(row.urls) ? row.urls : [];
    url = asObject(urls[0]).href ?? asObject(urls[0]).url ?? url;
  } else if (provider === 'protonpass') {
    const urls = Array.isArray(row.urls) ? row.urls : [];
    url = asObject(urls[0]).url ?? urls[0] ?? url;
  }
  return {
    id,
    title,
    username: getNestedString(provider === 'bitwarden' ? row.login : row, ['username', 'userName', 'email']),
    url: normalizeUrl(url),
    vaultName: String(asObject(row.vault).name ?? row.vaultName ?? row.vault_name ?? '') || null
  };
}

function jsonRows(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  const object = asObject(value);
  for (const key of ['items', 'data', 'results']) if (Array.isArray(object[key])) return object[key] as unknown[];
  return [];
}

export function parseSecretToolResults(output: string): ProviderItem[] {
  const blocks = output.split(/\n(?=\[)/).filter(Boolean);
  const items: ProviderItem[] = [];
  for (const block of blocks) {
    const values: Record<string, string> = {};
    for (const line of block.split('\n')) {
      const attribute = /^\s*attribute\s*=\s*([^=]+?)\s*=\s*(.*)\s*$/i.exec(line);
      if (attribute) {
        const [, name, value] = attribute;
        if (name !== undefined && value !== undefined) values[name.trim().toLowerCase()] = value.trim();
        continue;
      }
      const match = /^\s*(?:attribute\.)?([^=]+?)\s*=\s*(.*)\s*$/.exec(line);
      if (match) {
        const [, name, value] = match;
        if (name !== undefined && value !== undefined) values[name.trim().toLowerCase()] = value.trim();
      }
    }
    const title = values.title || values.label || '';
    if (!title) continue;
    const selector: Record<string, string> = { Title: values.title || title };
    if (values.username) selector.Username = values.username;
    if (values.url) selector.URL = values.url;
    const id = Buffer.from(JSON.stringify(selector), 'utf8').toString('base64url');
    const url = normalizeUrl(values.url ?? values.website ?? null);
    items.push({
      id,
      title,
      username: values.username || values.user || null,
      url,
      vaultName: null
    });
  }
  return items;
}

export async function getCredentialProviderStatuses(): Promise<ProviderStatus[]> {
  const definitions: Array<{ id: CredentialProvider; command: string; args: string[]; ready: (output: string) => boolean; hint: string }> = [
    { id: 'keepassxc', command: 'secret-tool', args: ['--version'], ready: () => true, hint: 'Enable KeePassXC Secret Service integration and expose the login group.' },
    { id: 'bitwarden', command: 'bw', args: ['status', '--nointeraction'], ready: (output) => asObject(parseJson(output)).status === 'unlocked', hint: 'Run bw login, then bw unlock in the environment used to start Maxer.' },
    { id: '1password', command: 'op', args: ['whoami', '--format', 'json'], ready: () => true, hint: 'Sign in to 1Password CLI or enable its desktop app integration.' },
    { id: 'protonpass', command: 'pass-cli', args: ['vault', 'list', '--output', 'json'], ready: () => true, hint: 'Run pass-cli login and unlock your Proton Pass CLI session.' }
  ];
  return Promise.all(definitions.map(async (definition) => {
    try {
      const output = await run(definition.command, definition.args);
      return {
        id: definition.id,
        name: NAMES[definition.id],
        installed: true,
        unlocked: definition.ready(output),
        message: definition.ready(output) ? 'Ready' : definition.hint
      };
    } catch {
      return {
        id: definition.id,
        name: NAMES[definition.id],
        installed: false,
        unlocked: false,
        message: definition.hint
      };
    }
  }));
}

export async function searchCredentialProviderItems(
  providerValue: string,
  query: string,
  vaultName = ''
): Promise<ProviderItem[]> {
  const provider = requireProvider(providerValue);
  const search = query.trim();
  if (search.length < 2 || search.length > 120) throw new Error('Enter at least 2 characters to search your password manager.');
  let output = '';
  if (provider === 'keepassxc') {
    output = await run('secret-tool', ['search', '--all', 'Title', search]);
    return parseSecretToolResults(output).slice(0, 50);
  }
  if (provider === 'bitwarden') {
    output = await run('bw', ['list', 'items', '--search', search, '--nointeraction']);
  } else if (provider === '1password') {
    output = await run('op', ['item', 'list', '--categories', 'Login', ...(vaultName ? ['--vault', vaultName] : []), '--format', 'json']);
  } else {
    output = await run('pass-cli', ['item', 'list', ...(vaultName ? [vaultName] : []), '--filter-type', 'login', '--output', 'json']);
  }
  const rows = jsonRows(parseJson(output));
  return rows
    .map((row) => itemFromUnknown(provider, row))
    .filter((item): item is ProviderItem => item !== null && item.title.toLowerCase().includes(search.toLowerCase()))
    .slice(0, 50);
}

export async function getExternalCredential(
  providerValue: string,
  itemRef: string,
  itemTitle: string,
  vaultName: string | null
): Promise<ExternalCredential> {
  const provider = requireProvider(providerValue);
  if (!itemRef || itemRef.length > 4096 || !itemTitle || itemTitle.length > 256) throw new Error('The linked password-manager item is invalid.');
  if (provider === 'keepassxc') {
    let selector: Record<string, string> = { Title: itemTitle };
    try {
      const decoded = asObject(JSON.parse(Buffer.from(itemRef, 'base64url').toString('utf8')) as unknown);
      if (typeof decoded.Title === 'string' && decoded.Title === itemTitle) {
        selector = Object.fromEntries(Object.entries(decoded).filter(([key, value]) =>
          ['Title', 'Username', 'URL'].includes(key) && typeof value === 'string'
        )) as Record<string, string>;
      }
    } catch { /* Legacy title-only KeePassXC references remain supported. */ }
    const args = ['lookup', ...Object.entries(selector).flatMap(([key, value]) => [key, value])];
    const password = await run('secret-tool', args);
    const username = selector.Username ?? null;
    return { username, password: password.trimEnd(), url: normalizeUrl(selector.URL ?? null) };
  }

  let raw = '';
  if (provider === 'bitwarden') {
    raw = await run('bw', ['get', 'item', itemRef, '--nointeraction']);
  } else if (provider === '1password') {
    raw = await run('op', ['item', 'get', itemRef, ...(vaultName ? ['--vault', vaultName] : []), '--reveal', '--format', 'json']);
  } else {
    raw = await run('pass-cli', ['item', 'view', '--item-id', itemRef, ...(vaultName ? ['--vault-name', vaultName] : []), '--output', 'json']);
  }

  const value = parseJson(raw);
  const password = provider === '1password'
    ? onePasswordField(value, 'password') ?? getNestedString(value, ['password'])
    : getNestedString(value, ['password']) ?? labelledField(value, 'password');
  if (!password) throw new Error('The selected password-manager item does not contain a login password.');
  const username = provider === '1password'
    ? onePasswordField(value, 'username') ?? onePasswordField(value, 'email') ?? getNestedString(value, ['username', 'email'])
    : getNestedString(value, ['username', 'email']) ?? labelledField(value, 'username') ?? labelledField(value, 'email');
  let url: string | null = null;
  const item = itemFromUnknown(provider, value);
  if (item) url = item.url;
  if (!url) {
    const firstUrl = jsonRows(value).map((row) => asObject(row).uri)
      .find((entry): entry is string => typeof entry === 'string');
    url = normalizeUrl(firstUrl);
  }
  return { username, password, url };
}

export function listCredentialProviderLinks(): ProviderLink[] {
  return getDatabase().sqlite.prepare(
    'SELECT l.account_id AS accountId, a.display_name AS accountName, p.display_name AS platformName, l.provider, l.item_ref AS itemRef, l.item_title AS itemTitle, l.vault_name AS vaultName, l.item_url AS itemUrl, l.linked_at AS linkedAt, l.updated_at AS updatedAt FROM credential_provider_links l JOIN connected_accounts a ON a.id = l.account_id JOIN application_platforms p ON p.id = a.platform_id ORDER BY a.display_name COLLATE NOCASE'
  ).all() as ProviderLink[];
}

export function getCredentialProviderLink(accountId: string): ProviderLink | null {
  const link = listCredentialProviderLinks().find((item) => item.accountId === accountId);
  return link ?? null;
}

export function saveCredentialProviderLink(input: {
  accountId: string;
  provider: string;
  itemRef: string;
  itemTitle: string;
  vaultName?: string | null;
  itemUrl: string;
}): ProviderLink {
  const provider = requireProvider(input.provider);
  if (!getDatabase().sqlite.prepare('SELECT 1 FROM connected_accounts WHERE id = ?').get(input.accountId)) throw new Error('Choose a saved Maxer account.');
  if (!input.itemRef.trim() || input.itemRef.length > 4096 || !input.itemTitle.trim() || input.itemTitle.length > 256) throw new Error('Select a valid password-manager login.');
  const url = normalizeUrl(input.itemUrl);
  if (!url) throw new Error('The login URL must use HTTPS and match a supported Greenhouse or Lever application host.');
  const now = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'INSERT INTO credential_provider_links (account_id, provider, item_ref, item_title, vault_name, item_url, linked_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET provider = excluded.provider, item_ref = excluded.item_ref, item_title = excluded.item_title, vault_name = excluded.vault_name, item_url = excluded.item_url, updated_at = excluded.updated_at'
  ).run(input.accountId, provider, input.itemRef.trim(), input.itemTitle.trim(), input.vaultName?.trim() || null, url, now, now);
  const saved = getCredentialProviderLink(input.accountId);
  if (!saved) throw new Error('The provider link could not be loaded.');
  auditProviderEvent('credential_provider_linked', input.accountId);
  return saved;
}

export function removeCredentialProviderLink(accountId: string): boolean {
  const removed = getDatabase().sqlite.prepare('DELETE FROM credential_provider_links WHERE account_id = ?').run(accountId).changes > 0;
  if (removed) auditProviderEvent('credential_provider_unlinked', accountId);
  return removed;
}

export function auditCredentialProviderHandoff(accountId: string): void {
  auditProviderEvent('credential_provider_handoff', accountId);
}

export async function getLinkedExternalCredential(accountId: string): Promise<{ link: ProviderLink; credential: ExternalCredential }> {
  const link = getCredentialProviderLink(accountId);
  if (!link) throw new Error('No external password-manager login is linked to this account.');
  const credential = await getExternalCredential(link.provider, link.itemRef, link.itemTitle, link.vaultName);
  if (!credential.password) throw new Error('The linked password-manager item has no password.');
  if (credential.url && credential.url !== link.itemUrl) throw new Error('The password-manager item URL changed. Re-link it before continuing.');
  return { link, credential: { ...credential, url: link.itemUrl } };
}
