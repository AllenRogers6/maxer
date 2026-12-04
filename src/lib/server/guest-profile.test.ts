import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  cleanupGuestProfileAfterRestart,
  hasTemporaryGuestProfile,
  isGuestProfileToken,
  writeGuestProfileMarker
} from './guest-profile.js';

const directories: string[] = [];
function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-guest-profile-'));
  directories.push(directory);
  return directory;
}

afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

describe('temporary guest profile lifecycle', () => {
  it('binds the guest marker to a random cookie token and the current OS boot', () => {
    const directory = temporaryDirectory();
    writeGuestProfileMarker(directory, 'a'.repeat(43), 1_000_000);

    expect(isGuestProfileToken(directory, 'a'.repeat(43), 1_000_000)).toBe(true);
    expect(isGuestProfileToken(directory, 'b'.repeat(43), 1_000_000)).toBe(false);
    expect(isGuestProfileToken(directory, 'a'.repeat(43), 2_000_000)).toBe(false);
    expect(hasTemporaryGuestProfile(directory, 1_000_000)).toBe(true);
    expect(hasTemporaryGuestProfile(directory, 2_000_000)).toBe(false);
  });

  it('deletes guest workspace data after a reboot but preserves OS encryption and desktop settings', () => {
    const directory = temporaryDirectory();
    writeGuestProfileMarker(directory, 'c'.repeat(43), 1_000_000);
    writeFileSync(join(directory, 'maxer.sqlite'), 'temporary workspace');
    mkdirSync(join(directory, 'resume-documents'));
    writeFileSync(join(directory, 'resume-documents', 'resume.pdf'), 'temporary document');
    for (const name of ['database-key.enc', 'database-encryption.json', 'desktop-settings.json', 'cli-config.json', '.database-bootstrap.lock']) {
      writeFileSync(join(directory, name), 'persistent');
    }

    expect(cleanupGuestProfileAfterRestart(directory, 2_000_000)).toBe(true);
    expect(existsSync(join(directory, 'maxer.sqlite'))).toBe(false);
    expect(existsSync(join(directory, 'resume-documents'))).toBe(false);
    expect(existsSync(join(directory, '.maxer-guest-profile.json'))).toBe(false);
    for (const name of ['database-key.enc', 'database-encryption.json', 'desktop-settings.json', 'cli-config.json', '.database-bootstrap.lock']) {
      expect(readFileSync(join(directory, name), 'utf8')).toBe('persistent');
    }
    expect(cleanupGuestProfileAfterRestart(directory, 2_000_000)).toBe(false);
  });

  it('does not delete a profile when boot-time estimates differ by less than ten seconds', () => {
    const directory = temporaryDirectory();
    writeGuestProfileMarker(directory, 'd'.repeat(43), 1_000_000);
    writeFileSync(join(directory, 'maxer.sqlite'), 'temporary workspace');

    expect(cleanupGuestProfileAfterRestart(directory, 1_000_001)).toBe(false);
    expect(readFileSync(join(directory, 'maxer.sqlite'), 'utf8')).toBe('temporary workspace');
  });

  it('does not delete regular workspaces without a valid guest marker', () => {
    const directory = temporaryDirectory();
    writeFileSync(join(directory, 'maxer.sqlite'), 'owner workspace');
    expect(cleanupGuestProfileAfterRestart(directory, 2_000_000)).toBe(false);
    expect(readFileSync(join(directory, 'maxer.sqlite'), 'utf8')).toBe('owner workspace');
  });
});
