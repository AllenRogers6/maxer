import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { recordDiagnostic, recordException } from './diagnostics.js';
import { decryptVaultArtifact, encryptVaultArtifact, isVaultUnlocked, requireRecentVaultAuthentication } from './vault.js';

const MAX_PROFILE_SNAPSHOT_BYTES = 50 * 1024 * 1024;

export interface BrowserProfile {
  accountId: string;
  accountName: string;
  platformName: string;
  driver: 'playwright' | 'nodriver';
  snapshotBytes: number;
  lastUsedAt: string | null;
  updatedAt: string;
}

function profileAad(accountId: string): string {
  return 'browser-profile-v1:' + accountId;
}

export function listBrowserProfiles(): BrowserProfile[] {
  return getDatabase().sqlite.prepare(
    'SELECT bp.account_id AS accountId, ca.display_name AS accountName, ap.display_name AS platformName, bp.driver, bp.snapshot_bytes AS snapshotBytes, bp.last_used_at AS lastUsedAt, bp.updated_at AS updatedAt FROM browser_profiles bp JOIN connected_accounts ca ON ca.id = bp.account_id JOIN application_platforms ap ON ap.id = ca.platform_id ORDER BY ca.display_name COLLATE NOCASE'
  ).all() as BrowserProfile[];
}

export function getBrowserProfileDriver(accountId: string): 'playwright' | 'nodriver' | null {
  const row = getDatabase().sqlite.prepare('SELECT driver FROM browser_profiles WHERE account_id = ?').get(accountId) as { driver: string } | undefined;
  if (!row) return null;
  if (row.driver !== 'playwright' && row.driver !== 'nodriver') throw new Error('Stored browser profile metadata is invalid.');
  return row.driver;
}

export function loadBrowserProfileSnapshot(accountId: string, driver: 'playwright' | 'nodriver'): Buffer | null {
  if (!isVaultUnlocked()) throw new Error('Unlock the credential vault before using a persistent browser profile.');
  const row = getDatabase().sqlite.prepare('SELECT driver, ciphertext, snapshot_bytes FROM browser_profiles WHERE account_id = ?').get(accountId) as {
    driver: string; ciphertext: string; snapshot_bytes: number
  } | undefined;
  if (!row || !row.ciphertext) return null;
  if (row.driver !== driver) throw new Error('This profile was created with another browser driver. Export or delete it before switching drivers.');
  const bytes = decryptVaultArtifact(profileAad(accountId), row.ciphertext);
  if (bytes.length !== row.snapshot_bytes || bytes.length > MAX_PROFILE_SNAPSHOT_BYTES) {
    bytes.fill(0);
    throw new Error('The encrypted browser profile failed integrity or size validation.');
  }
  getDatabase().sqlite.prepare('UPDATE browser_profiles SET last_used_at = ? WHERE account_id = ?').run(new Date().toISOString(), accountId);
  return bytes;
}

export function saveBrowserProfileSnapshot(accountId: string, driver: 'playwright' | 'nodriver', bytes: Buffer): void {
  if (!isVaultUnlocked()) throw new Error('Unlock the credential vault before saving a persistent browser profile.');
  if (!Buffer.isBuffer(bytes) || bytes.length > MAX_PROFILE_SNAPSHOT_BYTES) throw new Error('Browser profile snapshot exceeds the 50 MiB limit.');
  const client = getDatabase().sqlite;
  if (!client.prepare('SELECT 1 FROM connected_accounts WHERE id = ?').get(accountId)) throw new Error('The selected destination account no longer exists.');
  const ciphertext = encryptVaultArtifact(profileAad(accountId), bytes);
  const now = new Date().toISOString();
  client.prepare(
    'INSERT INTO browser_profiles (account_id, driver, ciphertext, snapshot_bytes, last_used_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(account_id) DO UPDATE SET driver = excluded.driver, ciphertext = excluded.ciphertext, snapshot_bytes = excluded.snapshot_bytes, last_used_at = excluded.last_used_at, updated_at = excluded.updated_at'
  ).run(accountId, driver, ciphertext, bytes.length, now, now, now);
  client.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), 'browser_profile_saved', 'connected_account', accountId, now);
}

export function deleteBrowserProfile(accountId: string): boolean {
  requireRecentVaultAuthentication();
  const result = getDatabase().sqlite.prepare('DELETE FROM browser_profiles WHERE account_id = ?').run(accountId);
  if (result.changes) {
    const now = new Date().toISOString();
    getDatabase().sqlite.prepare('INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)').run(randomUUID(), 'browser_profile_deleted', 'connected_account', accountId, now);
  }
  return result.changes > 0;
}

export function clearBrowserProfileForAccount(accountId: string): void {
  getDatabase().sqlite.prepare('DELETE FROM browser_profiles WHERE account_id = ?').run(accountId);
}


function runTar(args: string[], input?: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn('tar', args, { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const chunks: Buffer[] = [];
    let size = 0;
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_PROFILE_SNAPSHOT_BYTES) {
        recordDiagnostic({
          scope: 'browser',
          level: 'warn',
          event: 'browser.profile.archive_size_limit',
          message: 'A browser profile archive exceeded the configured size limit.',
          details: { maximumBytes: MAX_PROFILE_SNAPSHOT_BYTES }
        });
        child.kill('SIGKILL');
        reject(new Error('Browser profile archive exceeds the 50 MiB limit.'));
        return;
      }
      chunks.push(Buffer.from(chunk));
    });
    child.once('error', (error) => {
      recordException(error, {
        scope: 'browser',
        event: 'browser.profile.archive_process_error',
        details: { operation: args.includes('-xzf') ? 'restore' : 'save' }
      });
      reject(new Error('The local tar utility is required for Nodriver browser profiles.'));
    });
    child.once('close', (code, signal) => {
      if (code !== 0) {
        recordDiagnostic({
          scope: 'browser',
          level: 'error',
          event: 'browser.profile.archive_failed',
          message: 'The browser profile archive operation failed.',
          details: { exitCode: code, signal: signal ?? 'none', operation: args.includes('-xzf') ? 'restore' : 'save' }
        });
        reject(new Error('The browser profile archive operation failed.'));
      } else {
        resolve(Buffer.concat(chunks, size));
      }
    });
    if (input) child.stdin.end(input);
    else child.stdin.end();
  });
}

export async function restoreNodriverBrowserProfile(accountId: string, privateDirectory: string): Promise<void> {
  const archive = loadBrowserProfileSnapshot(accountId, 'nodriver');
  if (!archive) return;
  const destination = join(privateDirectory, 'profile');
  try {
    mkdirSync(destination, { recursive: true, mode: 0o700 });
    await runTar(['-xzf', '-', '-C', privateDirectory, '--no-same-owner', '--no-same-permissions'], archive);
    const resolved = realpathSync(destination);
    if (!resolved.startsWith(realpathSync(privateDirectory) + '/')) throw new Error('Browser profile extraction escaped its private directory.');
    chmodSync(destination, 0o700);
  } finally {
    archive.fill(0);
  }
}

export async function saveNodriverBrowserProfile(
  accountId: string,
  privateDirectory: string,
  cleanupProfile = true
): Promise<void> {
  const profile = join(privateDirectory, 'profile');
  let archive: Buffer | undefined;
  try {
    archive = await runTar(['-czf', '-', '-C', privateDirectory, 'profile']);
    saveBrowserProfileSnapshot(accountId, 'nodriver', archive);
  } finally {
    archive?.fill(0);
    if (cleanupProfile) rmSync(profile, { recursive: true, force: true });
  }
}
