import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addConnectedAccount } from '#lib/server/connected-accounts.js';
import { getDatabase } from '#lib/server/db/index.js';
import { lockVault } from '#lib/server/vault.js';
import { GET as getVault, POST as createVault } from './+server.js';
import { POST as backupVault } from './backup/+server.js';
import { POST as saveCredential } from './credentials/+server.js';
import { DELETE as deleteCredential, PATCH as updateCredential } from './credentials/[id]/+server.js';
import { POST as revealCredential } from './credentials/[id]/reveal/+server.js';
import { POST as lockVaultRoute } from './lock/+server.js';
import { POST as changeMasterPassword } from './master-password/+server.js';
import { POST as recoverVault } from './recovery/+server.js';
import { POST as reauthenticateVault } from './reauth/+server.js';
import { POST as rotateVaultKey } from './rotate-key/+server.js';
import { POST as unlockVault } from './unlock/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const credentialPath = '/api/vault/credentials/';
const initialMasterPassword = 'vault-api-test-master-password';
const replacementMasterPassword = 'vault-api-updated-master-password';
let testDirectory: string | undefined;
let credentialId = '00000000-0000-4000-8000-000000000001';
let vaultRecoveryKey = '';

function event(method: string, path: string, ownerId: number | null, body?: unknown): never {
  const url = new URL(path, 'http://127.0.0.1');
  const init: RequestInit = { method };
  if (body !== undefined) {
    init.headers = { 'content-type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  return {
    locals: { ownerId },
    params: { id: credentialId },
    request: new Request(url, init)
  } as never;
}

function authenticated(method: string, path: string, body?: unknown): never {
  return event(method, path, 1, body);
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-vault-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  database.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
});

afterAll(async () => {
  await lockVault();
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

const protectedOperations: Array<{
  name: string;
  invoke: () => Response | Promise<Response>;
}> = [
  { name: 'GET /api/vault', invoke: () => getVault(event('GET', '/api/vault', null)) },
  { name: 'POST /api/vault', invoke: () => createVault(event('POST', '/api/vault', null, {})) },
  { name: 'POST /api/vault/backup', invoke: () => backupVault(event('POST', '/api/vault/backup', null, {})) },
  { name: 'POST /api/vault/credentials', invoke: () => saveCredential(event('POST', '/api/vault/credentials', null, {})) },
  { name: 'PATCH /api/vault/credentials/:id', invoke: () => updateCredential(event('PATCH', credentialPath + credentialId, null, {})) },
  { name: 'DELETE /api/vault/credentials/:id', invoke: () => deleteCredential(event('DELETE', credentialPath + credentialId, null)) },
  { name: 'POST /api/vault/credentials/:id/reveal', invoke: () => revealCredential(event('POST', credentialPath + credentialId + '/reveal', null, {})) },
  { name: 'POST /api/vault/lock', invoke: () => lockVaultRoute(event('POST', '/api/vault/lock', null)) },
  { name: 'POST /api/vault/master-password', invoke: () => changeMasterPassword(event('POST', '/api/vault/master-password', null, {})) },
  { name: 'POST /api/vault/recovery', invoke: () => recoverVault(event('POST', '/api/vault/recovery', null, {})) },
  { name: 'POST /api/vault/reauth', invoke: () => reauthenticateVault(event('POST', '/api/vault/reauth', null, {})) },
  { name: 'POST /api/vault/rotate-key', invoke: () => rotateVaultKey(event('POST', '/api/vault/rotate-key', null, {})) },
  { name: 'POST /api/vault/unlock', invoke: () => unlockVault(event('POST', '/api/vault/unlock', null, {})) }
];

describe('credential vault API authorization boundary', () => {
  for (const operation of protectedOperations) {
    it(operation.name + ' rejects unauthenticated requests before parsing input or touching the vault', async () => {
      const response = await operation.invoke();
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Authentication required.' });
    });
  }

  it('creates a vault and rejects invalid creation data', async () => {
    const invalid = await createVault(authenticated('POST', '/api/vault', {
      masterPassword: 'short'
    }));
    expect(invalid.status).toBe(400);

    const response = await createVault(authenticated('POST', '/api/vault', {
      masterPassword: initialMasterPassword
    }));
    expect(response.status).toBe(201);
    const body = await response.json() as { recoveryKey: string; status: { configured: boolean; unlocked: boolean } };
    expect(body.recoveryKey).toMatch(/^[A-Za-z0-9_-]{43}$/);
    vaultRecoveryKey = body.recoveryKey;
    expect(body.status).toMatchObject({ configured: true, unlocked: true });
  });

  it('stores credentials without exposing secrets in the vault status response', async () => {
    const account = addConnectedAccount({ platformId: 'indeed', displayName: 'Vault API test account' });
    const secret = 'vault-api-private-password-123';
    const response = await saveCredential(authenticated('POST', '/api/vault/credentials', {
      accountId: account.id,
      username: 'vault-api@example.test',
      password: secret
    }));
    expect(response.status).toBe(200);
    const body = await response.json() as { credential: { id: string; accountId: string } };
    credentialId = body.credential.id;
    expect(body.credential.accountId).toBe(account.id);

    const status = await getVault(authenticated('GET', '/api/vault'));
    expect(status.status).toBe(200);
    const statusText = await status.text();
    expect(statusText).toContain(credentialId);
    expect(statusText).not.toContain(secret);
    expect(statusText).not.toContain('vault-api@example.test');
  });

  it('reveals and updates a credential only through the protected reveal and update operations', async () => {
    const revealed = await revealCredential(authenticated('POST', credentialPath + credentialId + '/reveal', {}));
    expect(revealed.status).toBe(200);
    expect(await revealed.json()).toMatchObject({
      ok: true,
      username: 'vault-api@example.test',
      password: 'vault-api-private-password-123'
    });

    const updated = await updateCredential(authenticated('PATCH', credentialPath + credentialId, {
      username: 'updated-vault-api@example.test',
      password: 'vault-api-replacement-secret-456'
    }));
    expect(updated.status).toBe(200);

    const updatedReveal = await revealCredential(authenticated('POST', credentialPath + credentialId + '/reveal', {}));
    expect(await updatedReveal.json()).toMatchObject({
      username: 'updated-vault-api@example.test',
      password: 'vault-api-replacement-secret-456'
    });

    const invalidUpdate = await updateCredential(authenticated('PATCH', credentialPath + credentialId, {
      unexpected: true
    }));
    expect(invalidUpdate.status).toBe(400);
  });

  it('exports an encrypted backup without serializing credential secrets', async () => {
    const response = await backupVault(authenticated('POST', '/api/vault/backup', {
      mode: 'export',
      recoveryKey: vaultRecoveryKey
    }));
    expect(response.status).toBe(200);

    const body = await response.json() as { backup: { format: string } };
    expect(body.backup.format).toBe('maxer-encrypted-vault-backup');
    const serialized = JSON.stringify(body.backup);
    expect(serialized).not.toContain('vault-api-private-password-123');
    expect(serialized).not.toContain('vault-api-replacement-secret-456');
    expect(serialized).not.toContain('updated-vault-api@example.test');
  });

  it('locks, rejects reveals, unlocks, reauthenticates, changes the password, rotates the data key, and recovers', async () => {
    const locked = await lockVaultRoute(authenticated('POST', '/api/vault/lock'));
    expect(locked.status).toBe(200);

    const lockedReveal = await revealCredential(authenticated('POST', credentialPath + credentialId + '/reveal', {}));
    expect(lockedReveal.status).toBe(403);

    const incorrectUnlock = await unlockVault(authenticated('POST', '/api/vault/unlock', {
      masterPassword: 'incorrect-vault-api-master-password'
    }));
    expect(incorrectUnlock.status).toBe(401);

    const unlocked = await unlockVault(authenticated('POST', '/api/vault/unlock', {
      masterPassword: initialMasterPassword
    }));
    expect(unlocked.status).toBe(200);

    const reauthenticated = await reauthenticateVault(authenticated('POST', '/api/vault/reauth', {
      masterPassword: initialMasterPassword
    }));
    expect(reauthenticated.status).toBe(200);

    const changedPassword = await changeMasterPassword(authenticated('POST', '/api/vault/master-password', {
      masterPassword: replacementMasterPassword
    }));
    expect(changedPassword.status).toBe(200);

    await lockVaultRoute(authenticated('POST', '/api/vault/lock'));
    const oldPasswordUnlock = await unlockVault(authenticated('POST', '/api/vault/unlock', {
      masterPassword: initialMasterPassword
    }));
    expect(oldPasswordUnlock.status).toBe(401);

    const newPasswordUnlock = await unlockVault(authenticated('POST', '/api/vault/unlock', {
      masterPassword: replacementMasterPassword
    }));
    expect(newPasswordUnlock.status).toBe(200);

    const keyRotationAuth = await reauthenticateVault(authenticated('POST', '/api/vault/reauth', {
      masterPassword: replacementMasterPassword
    }));
    expect(keyRotationAuth.status).toBe(200);

    const rotated = await rotateVaultKey(authenticated('POST', '/api/vault/rotate-key', {
      masterPassword: replacementMasterPassword,
      recoveryKey: vaultRecoveryKey
    }));
    expect(rotated.status).toBe(200);

    await lockVaultRoute(authenticated('POST', '/api/vault/lock'));
    const recovered = await recoverVault(authenticated('POST', '/api/vault/recovery', {
      recoveryKey: vaultRecoveryKey
    }));
    expect(recovered.status).toBe(200);

    const revealedAfterRecovery = await revealCredential(authenticated('POST', credentialPath + credentialId + '/reveal', {}));
    expect(revealedAfterRecovery.status).toBe(200);
    expect(await revealedAfterRecovery.json()).toMatchObject({
      username: 'updated-vault-api@example.test',
      password: 'vault-api-replacement-secret-456'
    });
  }, 20_000);
});
