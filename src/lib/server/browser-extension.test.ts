import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Maxer browser extension', () => {
  it('uses a valid Manifest V3 definition', () => {
    const manifest = JSON.parse(readFileSync(join(process.cwd(), 'browser-extension/manifest.json'), 'utf8')) as {
      manifest_version: number;
      permissions: string[];
    };
    expect(manifest.manifest_version).toBe(3);
    expect(manifest.permissions).toContain('activeTab');
    expect(manifest.permissions).toContain('scripting');
  });

  it('passes the Node JavaScript parser', () => {
    expect(() => execFileSync(process.execPath, [
      '--check',
      join(process.cwd(), 'browser-extension/popup.js')
    ], { stdio: 'pipe' })).not.toThrow();
  });
});
