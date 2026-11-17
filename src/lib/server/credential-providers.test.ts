import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addConnectedAccount } from './connected-accounts.js';
import { getDatabase } from './db/index.js';
import {
  getCredentialProviderLink,
  listCredentialProviderLinks,
  parseSecretToolResults,
  removeCredentialProviderLink,
  saveCredentialProviderLink
} from './credential-providers.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-provider-links-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('external password-manager links', () => {
  it('parses KeePassXC Secret Service search metadata without returning secret values', () => {
    const items = parseSecretToolResults([
      '[/org/freedesktop/secrets/collection/login/4]',
      'label = Work Greenhouse',
      'attribute = Title = Work Greenhouse',
      'attribute = Username = candidate@example.com',
      'attribute = URL = https://boards.greenhouse.io',
      'secret = must-not-be-exposed'
    ].join('\n'));

    expect(items).toEqual([{
      id: Buffer.from(JSON.stringify({ Title: 'Work Greenhouse', Username: 'candidate@example.com', URL: 'https://boards.greenhouse.io' }), 'utf8').toString('base64url'),
      title: 'Work Greenhouse',
      username: 'candidate@example.com',
      url: 'https://boards.greenhouse.io',
      vaultName: null
    }]);
    expect(JSON.stringify(items)).not.toContain('must-not-be-exposed');
  });

  it('stores provider references only and requires a supported HTTPS destination', () => {
    const account = addConnectedAccount({ platformId: 'greenhouse', displayName: 'Employer login' });
    const linked = saveCredentialProviderLink({
      accountId: account.id,
      provider: 'bitwarden',
      itemRef: 'provider-item-123',
      itemTitle: 'Employer portal',
      vaultName: 'Personal',
      itemUrl: 'https://boards.greenhouse.io/jobs/123'
    });

    expect(linked).toMatchObject({
      accountId: account.id,
      provider: 'bitwarden',
      itemRef: 'provider-item-123',
      itemTitle: 'Employer portal',
      itemUrl: 'https://boards.greenhouse.io'
    });
    expect(listCredentialProviderLinks()).toHaveLength(1);
    expect(getCredentialProviderLink(account.id)?.provider).toBe('bitwarden');
    const stored = getDatabase().sqlite.prepare('SELECT * FROM credential_provider_links WHERE account_id = ?').get(account.id) as Record<string, unknown>;
    expect(JSON.stringify(stored)).not.toContain('password');
    expect(() => saveCredentialProviderLink({
      accountId: account.id,
      provider: 'protonpass',
      itemRef: 'another-item',
      itemTitle: 'Wrong site',
      itemUrl: 'https://attacker.example'
    })).toThrow(/HTTPS/i);
    expect(removeCredentialProviderLink(account.id)).toBe(true);
    expect(getCredentialProviderLink(account.id)).toBeNull();
  });
});
