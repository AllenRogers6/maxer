import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import {
  DEFAULT_APPLICATION_PERMISSION_DEFAULTS,
  saveApplicationPermissionDefaults
} from '#lib/server/application-automation.js';
import { GET as listAdapters, POST as createAdapter } from './+server.js';
import { PATCH as updateAdapter } from './[id]/+server.js';
import { GET as getDefaults, PUT as putDefaults } from './defaults/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, params: Record<string, string> = {}, body?: unknown, ownerId: number | null = 1): never {
  return {
    locals: { ownerId },
    params,
    request: new Request('http://127.0.0.1' + path, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-adapters-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.exec('DELETE FROM application_adapters; DELETE FROM audit_events;');
  saveApplicationPermissionDefaults([...DEFAULT_APPLICATION_PERMISSION_DEFAULTS]);
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application adapter API state transitions', () => {
  it('creates and updates an exact-host adapter and persists permission defaults', async () => {
    const initialDefaults = await getDefaults(event('GET', '/api/application-adapters/defaults'));
    expect(initialDefaults.status).toBe(200);
    const defaults = await initialDefaults.json() as { capabilities: string[] };
    expect(defaults.capabilities.length).toBeGreaterThan(0);

    const savedDefaults = await putDefaults(event('PUT', '/api/application-adapters/defaults', {}, {
      capabilities: ['open', 'submit']
    }));
    expect(savedDefaults.status).toBe(200);
    expect(await savedDefaults.json()).toEqual({ ok: true, capabilities: ['open', 'submit'] });
    expect(await (await getDefaults(event('GET', '/api/application-adapters/defaults'))).json())
      .toEqual({ capabilities: ['open', 'submit'] });

    const duplicateDefaults = await putDefaults(event('PUT', '/api/application-adapters/defaults', {}, {
      capabilities: ['open', 'open']
    }));
    expect(duplicateDefaults.status).toBe(400);

    const created = await createAdapter(event('POST', '/api/application-adapters', {}, {
      platformId: 'greenhouse',
      employerName: 'Northstar Support',
      host: 'boards.greenhouse.io',
      capabilities: ['open'],
      inheritPermissionDefaults: false,
      permissionConfirmed: false
    }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { adapter: { id: string; employerName: string; host: string; allowedCapabilities: string[] } };
    expect(createdBody.adapter).toMatchObject({
      employerName: 'Northstar Support',
      host: 'boards.greenhouse.io',
      allowedCapabilities: ['open']
    });

    const renamed = await updateAdapter(event('PATCH', '/api/application-adapters/' + createdBody.adapter.id, {
      id: createdBody.adapter.id
    }, {
      platformId: 'greenhouse',
      employerName: 'Northstar Support',
      host: 'boards.greenhouse.io',
      capabilities: ['open', 'autofill'],
      inheritPermissionDefaults: false,
      permissionConfirmed: false
    }));
    expect(renamed.status).toBe(409);

    const updated = await updateAdapter(event('PATCH', '/api/application-adapters/' + createdBody.adapter.id, {
      id: createdBody.adapter.id
    }, {
      platformId: 'greenhouse',
      employerName: 'Northstar Support',
      host: 'boards.greenhouse.io',
      capabilities: ['open', 'autofill'],
      inheritPermissionDefaults: false,
      permissionConfirmed: false
    }));
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      ok: true,
      adapter: {
        id: createdBody.adapter.id,
        employerName: 'Northstar Support',
        allowedCapabilities: ['open', 'autofill']
      }
    });

    const listed = await listAdapters(event('GET', '/api/application-adapters'));
    expect(await listed.json()).toMatchObject({
      adapters: [{ id: createdBody.adapter.id, employerName: 'Northstar Support Updated' }]
    });
  });

  it('enforces owner authentication and rejects invalid platform, host, and identifiers', async () => {
    expect((await listAdapters(event('GET', '/api/application-adapters', {}, undefined, null))).status).toBe(401);
    expect((await createAdapter(event('POST', '/api/application-adapters', {}, {}, null))).status).toBe(401);
    expect((await updateAdapter(event('PATCH', '/api/application-adapters/invalid', { id: 'invalid' }, {}, null))).status).toBe(401);
    expect((await getDefaults(event('GET', '/api/application-adapters/defaults', {}, undefined, null))).status).toBe(401);
    expect((await putDefaults(event('PUT', '/api/application-adapters/defaults', {}, {}, null))).status).toBe(401);

    const invalid = await createAdapter(event('POST', '/api/application-adapters', {}, {
      platformId: 'unsupported',
      employerName: 'Invalid Host',
      host: 'example.com',
      capabilities: ['open'],
      permissionConfirmed: false
    }));
    expect(invalid.status).toBe(400);

    const hostMismatch = await createAdapter(event('POST', '/api/application-adapters', {}, {
      platformId: 'greenhouse',
      employerName: 'Invalid Host',
      host: 'example.com',
      capabilities: ['open'],
      permissionConfirmed: false
    }));
    expect(hostMismatch.status).toBe(409);

    expect((await updateAdapter(event('PATCH', '/api/application-adapters/invalid', { id: 'invalid' }, {
      platformId: 'greenhouse',
      employerName: 'Valid Host',
      host: 'boards.greenhouse.io',
      capabilities: ['open'],
      permissionConfirmed: false
    }))).status).toBe(400);
  });
});
