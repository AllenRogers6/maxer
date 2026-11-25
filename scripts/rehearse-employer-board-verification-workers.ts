import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { getDatabase } from '../src/lib/server/db/index.js';
import { getDatabaseEncryptionKey } from '../src/lib/server/db/database-crypto.js';

const directory = mkdtempSync(join(tmpdir(), 'maxer-board-verification-workers-'));
const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalDatabaseKey = process.env.MAXER_DATABASE_KEY;
const databaseKey = getDatabaseEncryptionKey();
let database: Database.Database | undefined;

function startVerifier(): Promise<{ fetched: number; checked: number; failed: number }> {
  const child = spawn(process.execPath, [
    '--import', 'tsx',
    '--input-type=module',
    '-e',
    "const { refreshEmployerBoardDirectory } = await import('./src/lib/server/employer-board-refresh.ts'); " +
    "let fetched = 0; " +
    "const result = await refreshEmployerBoardDirectory(1, async () => { fetched++; await new Promise(r => setTimeout(r, 1500)); return []; }); " +
    "process.stdout.write(JSON.stringify({ fetched, checked: result.checked, failed: result.failed }));"
  ], {
    cwd: process.cwd(),
    env: { ...process.env, MAXER_DATA_DIR: directory, ...(databaseKey ? { MAXER_DATABASE_KEY: databaseKey.toString('hex') } : {}) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (value: string) => { stdout += value; });
    child.stderr.setEncoding('utf8').on('data', (value: string) => { stderr += value; });
    child.once('error', reject);
    child.once('exit', (code) => {
      if (code !== 0) {
        reject(new Error('Verification worker exited with code ' + code + ': ' + stderr));
        return;
      }
      try { resolve(JSON.parse(stdout)); }
      catch { reject(new Error('Verification worker returned invalid output: ' + stdout + ' ' + stderr)); }
    });
  });
}

try {
  process.env.MAXER_DATA_DIR = directory;
  database = getDatabase().sqlite;
  const [first, second] = await Promise.all([startVerifier(), startVerifier()]);
  assert.equal(first.fetched + second.fetched, 1);
  assert.equal(first.checked + second.checked, 1);
  assert.equal(first.failed + second.failed, 0);
  const leases = database.prepare('SELECT COUNT(*) AS count FROM employer_board_verification_leases').get() as { count: number };
  assert.equal(leases.count, 0);
  const verifications = database.prepare('SELECT COUNT(*) AS count FROM employer_board_verifications').get() as { count: number };
  assert.equal(verifications.count, 1);
  process.stdout.write('Employer directory process-lease rehearsal passed: two independent processes attempted the same first verification and only one performed the provider request.\n');
} finally {
  database?.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalDatabaseKey === undefined) delete process.env.MAXER_DATABASE_KEY;
  else process.env.MAXER_DATABASE_KEY = originalDatabaseKey;
  rmSync(directory, { recursive: true, force: true });
}
