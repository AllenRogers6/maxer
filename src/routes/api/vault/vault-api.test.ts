import { describe, expect, it } from 'vitest';
import { GET as getVault, POST as createVault } from './+server.js';
import { POST as backupVault } from './backup/+server.js';
import { POST as saveCredential } from './credentials/+server.js';
import { DELETE as deleteCredential, PATCH as updateCredential } from './credentials/[id]/+server.js';
import { POST as revealCredential } from './credentials/[id]/reveal/+server.js';
import { POST as lockVault } from './lock/+server.js';
import { POST as changeMasterPassword } from './master-password/+server.js';
import { POST as recoverVault } from './recovery/+server.js';
import { POST as reauthenticateVault } from './reauth/+server.js';
import { POST as rotateVaultKey } from './rotate-key/+server.js';
import { POST as unlockVault } from './unlock/+server.js';

const credentialId = '00000000-0000-4000-8000-000000000001';

function event(method: string, path: string): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId: null },
    params: { id: credentialId },
    request: new Request(url, {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' || method === 'DELETE' ? {} : { body: '{' })
    })
  } as never;
}

const protectedOperations: Array<{
  name: string;
  invoke: () => Response | Promise<Response>;
}> = [
  { name: 'GET /api/vault', invoke: () => getVault(event('GET', '/api/vault')) },
  { name: 'POST /api/vault', invoke: () => createVault(event('POST', '/api/vault')) },
  { name: 'POST /api/vault/backup', invoke: () => backupVault(event('POST', '/api/vault/backup')) },
  { name: 'POST /api/vault/credentials', invoke: () => saveCredential(event('POST', '/api/vault/credentials')) },
  { name: 'PATCH /api/vault/credentials/:id', invoke: () => updateCredential(event('PATCH', '/api/vault/credentials/' + credentialId)) },
  { name: 'DELETE /api/vault/credentials/:id', invoke: () => deleteCredential(event('DELETE', '/api/vault/credentials/' + credentialId)) },
  { name: 'POST /api/vault/credentials/:id/reveal', invoke: () => revealCredential(event('POST', '/api/vault/credentials/' + credentialId + '/reveal')) },
  { name: 'POST /api/vault/lock', invoke: () => lockVault(event('POST', '/api/vault/lock')) },
  { name: 'POST /api/vault/master-password', invoke: () => changeMasterPassword(event('POST', '/api/vault/master-password')) },
  { name: 'POST /api/vault/recovery', invoke: () => recoverVault(event('POST', '/api/vault/recovery')) },
  { name: 'POST /api/vault/reauth', invoke: () => reauthenticateVault(event('POST', '/api/vault/reauth')) },
  { name: 'POST /api/vault/rotate-key', invoke: () => rotateVaultKey(event('POST', '/api/vault/rotate-key')) },
  { name: 'POST /api/vault/unlock', invoke: () => unlockVault(event('POST', '/api/vault/unlock')) }
];

describe('credential vault API authorization boundary', () => {
  for (const operation of protectedOperations) {
    it(operation.name + ' rejects unauthenticated requests before parsing input or touching the vault', async () => {
      const response = await operation.invoke();
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Authentication required.' });
    });
  }
});
