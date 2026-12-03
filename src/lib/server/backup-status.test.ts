import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getLatestDatabaseBackupStatus } from './backup-status.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let root = '';
let dataDirectory = '';
let backupDirectory = '';
let backupPath = '';

function recordBackup(includesKeySidecar = false): void {
  const payload = Buffer.from('synthetic encrypted database backup');
  writeFileSync(backupPath, payload);
  if (includesKeySidecar) writeFileSync(backupPath + '.key.enc', 'wrapped-key');
  writeFileSync(join(dataDirectory, 'last-successful-backup.json'), JSON.stringify({
    version: 1,
    lastSuccessfulAt: '2026-12-01T12:00:00.000Z',
    backupPath,
    fileName: 'maxer-test.sqlite',
    sizeBytes: payload.byteLength,
    modifiedAt: new Date().toISOString(),
    includesKeySidecar
  }));
}

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'maxer-backup-status-'));
  dataDirectory = join(root, 'data');
  backupDirectory = join(root, 'external-backups');
  mkdirSync(dataDirectory);
  mkdirSync(backupDirectory);
  backupPath = join(backupDirectory, 'maxer-test.sqlite');
  process.env.MAXER_DATA_DIR = dataDirectory;
});

afterAll(() => {
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (root) rmSync(root, { recursive: true, force: true });
});

describe('latest database backup status', () => {
  it('reports no successful backup before one is recorded', () => {
    expect(getLatestDatabaseBackupStatus()).toMatchObject({
      state: 'inactive',
      lastSuccessfulAt: null,
      fileName: null
    });
  });

  it('reports the last successful backup while its external file remains present', () => {
    recordBackup();
    expect(getLatestDatabaseBackupStatus()).toMatchObject({
      state: 'healthy',
      lastSuccessfulAt: '2026-12-01T12:00:00.000Z',
      fileName: 'maxer-test.sqlite',
      sizeBytes: Buffer.byteLength('synthetic encrypted database backup')
    });
  });

  it('warns when the external backup is removed or its size changes', () => {
    recordBackup();
    rmSync(backupPath);
    expect(getLatestDatabaseBackupStatus()).toMatchObject({
      state: 'warning',
      fileName: 'maxer-test.sqlite'
    });

    recordBackup();
    writeFileSync(backupPath, 'truncated');
    expect(getLatestDatabaseBackupStatus()).toMatchObject({
      state: 'warning',
      fileName: 'maxer-test.sqlite'
    });
  });

  it('warns when the recorded OS-wrapped key sidecar is missing', () => {
    recordBackup(true);
    rmSync(backupPath + '.key.enc');
    expect(getLatestDatabaseBackupStatus()).toMatchObject({
      state: 'warning',
      fileName: 'maxer-test.sqlite'
    });
  });

  it('rejects malformed or non-regular local status metadata', () => {
    writeFileSync(join(dataDirectory, 'last-successful-backup.json'), '{invalid');
    expect(getLatestDatabaseBackupStatus()).toMatchObject({ state: 'warning' });
  });
});
