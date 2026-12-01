import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertRegularFile, dataDirectory, exists } from './backup-restore-utils.mjs';

function withTempDirectory(run) {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-backup-utils-'));
  try { run(directory); }
  finally { rmSync(directory, { recursive: true, force: true }); }
}

test('dataDirectory honors the explicit MAXER_DATA_DIR override', () => {
  const previous = process.env.MAXER_DATA_DIR;
  const expected = join(tmpdir(), 'maxer-explicit-data');
  try {
    process.env.MAXER_DATA_DIR = expected;
    assert.equal(dataDirectory(), expected);
  } finally {
    if (previous === undefined) delete process.env.MAXER_DATA_DIR;
    else process.env.MAXER_DATA_DIR = previous;
  }
});

test('exists distinguishes absent paths from files and directories', () => {
  withTempDirectory((directory) => {
    const file = join(directory, 'database.sqlite');
    const child = join(directory, 'child');
    writeFileSync(file, 'data');
    mkdirSync(child);
    assert.equal(exists(join(directory, 'missing')), false);
    assert.equal(exists(file), true);
    assert.equal(exists(child), true);
  });
});

test('assertRegularFile rejects directories and accepts regular files', () => {
  withTempDirectory((directory) => {
    const file = join(directory, 'backup.sqlite');
    writeFileSync(file, 'backup');
    assert.doesNotThrow(() => assertRegularFile(file, 'Backup'));
    assert.throws(() => assertRegularFile(directory, 'Backup'), /regular file/);
  });
});

test('dangling symlinks exist but are never accepted as regular files', { skip: process.platform === 'win32' }, () => {
  withTempDirectory((directory) => {
    const target = join(directory, 'missing-target');
    const link = join(directory, 'backup.sqlite');
    symlinkSync(target, link);
    assert.equal(exists(link), true);
    assert.throws(() => assertRegularFile(link, 'Backup'), /regular file/);
  });
});
