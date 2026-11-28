import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { createPluginPackage, type PluginPackageManifest } from '#lib/server/plugin-packages.js';
import { POST as inspectPackage } from './inspect/+server.js';
import { POST as installPackage } from './install/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const manifest: PluginPackageManifest = {
  manifestVersion: 1,
  name: 'Hermetic Package Fixture',
  version: '1.0.0',
  description: 'Exercises the package inspection and installation boundary.',
  entryPoint: 'plugin.js',
  permissions: ['jobs.read'],
  rules: {
    matchTerms: ['support'],
    excludeTerms: [],
    scoreAdjustment: 2,
    badge: 'Support match',
    categorySlugs: []
  }
};
const sourceCode = "Maxer.registerPage({ id: 'package-fixture', title: 'Package fixture', render() {} });";

function packageBytes(source = sourceCode): Buffer {
  return createPluginPackage({
    manifest,
    sourceCode: source,
    assets: new Map([['assets/icon.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"></svg>')]])
  });
}

function upload(ownerId: number | null, bytes: Buffer, filename = 'fixture.maxer-plugin', install = false, token = '', permissions = ['jobs.read']): never {
  const form = new FormData();
  const fileBytes = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(fileBytes).set(bytes);
  form.set('package', new File([fileBytes], filename, { type: 'application/zip' }));
  if (install) {
    form.set('inspectionToken', token);
    form.set('permissions', JSON.stringify(permissions));
  }
  return {
    locals: { ownerId },
    request: new Request('http://127.0.0.1/api/plugins/' + (install ? 'install' : 'inspect'), {
      method: 'POST',
      body: form
    })
  } as never;
}

async function inspect(bytes: Buffer, ownerId = 1) {
  const response = await inspectPackage(upload(ownerId, bytes));
  expect(response.status).toBe(200);
  return await response.json() as {
    inspectionToken: string;
    sha256: string;
    manifest: PluginPackageManifest;
    assetNames: string[];
    compatibility: { compatible: boolean };
  };
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-plugin-package-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('plugin package inspection and installation API', () => {
  it('requires owner authentication and enforces package type and size limits', async () => {
    const bytes = packageBytes();
    expect((await inspectPackage(upload(null, bytes))).status).toBe(401);
    expect((await installPackage(upload(null, bytes, 'fixture.maxer-plugin', true))).status).toBe(401);
    expect((await inspectPackage(upload(1, bytes, 'fixture.zip'))).status).toBe(415);
    expect((await inspectPackage(upload(1, Buffer.alloc(21)))).status).toBe(413);
    expect((await inspectPackage(upload(1, Buffer.alloc(4 * 1024 * 1024 + 1)))).status).toBe(413);
  });

  it('rejects truncated, malformed, and non-ZIP archives without writing package files', async () => {
    const malformed = Buffer.concat([
      Buffer.from('PK\\x03\\x04', 'binary'),
      Buffer.alloc(64, 0x41)
    ]);
    const response = await inspectPackage(upload(1, malformed));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: expect.stringMatching(/ZIP|package/i) });
  });

  it('binds inspection tickets to the exact package bytes and the inspecting owner', async () => {
    const original = packageBytes();
    const ticket = await inspect(original, 1);

    const changed = packageBytes(sourceCode + '\\n// changed after inspection');
    const changedBytes = await installPackage(upload(1, changed, 'fixture.maxer-plugin', true, ticket.inspectionToken));
    expect(changedBytes.status).toBe(409);

    const otherOwnerTicket = await inspect(original, 1);
    const wrongOwner = await installPackage(upload(2, original, 'fixture.maxer-plugin', true, otherOwnerTicket.inspectionToken));
    expect(wrongOwner.status).toBe(409);
  });

  it('requires a fresh inspection, grants only requested permissions, and consumes tickets once', async () => {
    const bytes = packageBytes();
    expect((await installPackage(upload(1, bytes, 'fixture.maxer-plugin', true, ''))).status).toBe(409);

    const deniedTicket = await inspect(bytes, 1);
    const overGrant = await installPackage(upload(1, bytes, 'fixture.maxer-plugin', true,
      deniedTicket.inspectionToken, ['jobs.read', 'storage']));
    expect(overGrant.status).toBe(400);

    const validTicket = await inspect(bytes, 1);
    const installed = await installPackage(upload(1, bytes, 'fixture.maxer-plugin', true, validTicket.inspectionToken));
    expect(installed.status).toBe(201);
    const result = await installed.json() as { ok: boolean; id: string };
    expect(result).toMatchObject({ ok: true });
    expect(result.id).toMatch(/^[0-9a-f-]{36}$/i);

    const replay = await installPackage(upload(1, bytes, 'fixture.maxer-plugin', true, validTicket.inspectionToken));
    expect(replay.status).toBe(409);
  });

  it('inspects compatible manifests and reports declared assets without granting permissions', async () => {
    const bytes = packageBytes();
    const countBefore = (getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM user_plugins').get() as { count: number }).count;
    const inspected = await inspect(bytes, 1);
    expect(inspected.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(inspected.manifest).toMatchObject({
      name: manifest.name,
      version: manifest.version,
      permissions: ['jobs.read']
    });
    expect(inspected.assetNames).toEqual(['assets/icon.svg']);
    expect(inspected.compatibility.compatible).toBe(true);
    const countAfter = (getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM user_plugins').get() as { count: number }).count;
    expect(countAfter).toBe(countBefore);
  });
});
