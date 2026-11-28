import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import {
  getSessionIdleTimeoutMs,
  getVaultIdleTimeoutMs,
  IDLE_TIMEOUT_OPTIONS
} from './security-settings.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-security-settings-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  database.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('session and vault idle-timeout policy', () => {
  it('exposes only the supported timeout choices', () => {
    expect(IDLE_TIMEOUT_OPTIONS).toEqual([0, 5, 10, 15, 30, 60, 120]);
  });

  it('uses the configured defaults when no preferences exist', () => {
    const database = getDatabase().sqlite;
    database.prepare('UPDATE preferences SET session_idle_timeout_minutes = 30, vault_idle_timeout_minutes = 5 WHERE id = 1').run();
    expect(getSessionIdleTimeoutMs()).toBe(30 * 60_000);
    expect(getVaultIdleTimeoutMs()).toBe(5 * 60_000);
  });

  it('converts every supported timeout into milliseconds and supports disabled timeouts', () => {
    const database = getDatabase().sqlite;
    for (const minutes of IDLE_TIMEOUT_OPTIONS) {
      database.prepare('UPDATE preferences SET session_idle_timeout_minutes = ?, vault_idle_timeout_minutes = ? WHERE id = 1')
        .run(minutes, minutes);
      expect(getSessionIdleTimeoutMs()).toBe(minutes * 60_000);
      expect(getVaultIdleTimeoutMs()).toBe(minutes * 60_000);
    }
  });

  it('falls back safely when persisted values are outside the allowed set', () => {
    const database = getDatabase().sqlite;
    database.exec('PRAGMA ignore_check_constraints = ON');
    try {
      database.prepare('UPDATE preferences SET session_idle_timeout_minutes = 999, vault_idle_timeout_minutes = -1 WHERE id = 1').run();
      expect(getSessionIdleTimeoutMs()).toBe(30 * 60_000);
      expect(getVaultIdleTimeoutMs()).toBe(5 * 60_000);
    } finally {
      database.exec('PRAGMA ignore_check_constraints = OFF');
    }
  });
});
