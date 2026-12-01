import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import test from 'node:test';
import { assertApiPath, isLocalMaxerUrl, routePathMatches, runMaxerCli } from './maxer-cli-core.mjs';

function streams(input = '') {
  let output = '';
  let error = '';
  return {
    input: Readable.from([input]),
    output: new Writable({ write(chunk, _encoding, callback) { output += chunk.toString(); callback(); } }),
    error: new Writable({ write(chunk, _encoding, callback) { error += chunk.toString(); callback(); } }),
    read: () => ({ output, error })
  };
}

function context(directory, io, overrides = {}) {
  return {
    appRoot: directory,
    dataDirectory: directory,
    origin: 'http://127.0.0.1:4173',
    version: '0.1.0',
    safeStorage: {
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (value) => Buffer.from('encrypted:' + value),
      decryptStringAsync: async (value) => ({ result: value.toString('utf8').replace(/^encrypted:/, '') })
    },
    fetchImpl: async () => new Response(JSON.stringify({ ok: true }), {
      status: 200, headers: { 'content-type': 'application/json', 'set-cookie': 'maxer_session=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; Path=/; HttpOnly' }
    }),
    ...io,
    ...overrides
  };
}

test('only loopback HTTP URLs are accepted', () => {
  assert.equal(isLocalMaxerUrl('http://127.0.0.1:4173'), true);
  assert.equal(isLocalMaxerUrl('http://localhost:5173/'), true);
  assert.equal(isLocalMaxerUrl('https://[::1]:4173'), true);
  assert.equal(isLocalMaxerUrl('https://example.com'), false);
  assert.equal(isLocalMaxerUrl('file:///tmp/maxer'), false);
  assert.equal(isLocalMaxerUrl('http://user:pass@127.0.0.1:4173'), false);
});

test('API paths must stay under the local API namespace', () => {
  assert.equal(assertApiPath('/api/jobs?limit=10'), '/api/jobs?limit=10');
  assert.throws(() => assertApiPath('https://example.com/api/jobs'));
  assert.throws(() => assertApiPath('//example.com/api/jobs'));
  assert.throws(() => assertApiPath('/api/../auth/login'));
  assert.throws(() => assertApiPath('/settings'));
});

test('dynamic route patterns match one path segment only', () => {
  assert.equal(routePathMatches('/api/jobs/{id}', '/api/jobs/123'), true);
  assert.equal(routePathMatches('/api/jobs/{id}', '/api/jobs/123/answers'), false);
  assert.equal(routePathMatches('/api/jobs', '/api/jobs/123'), false);
  assert.equal(routePathMatches('/api/files/{...path}', '/api/files/a/b/c.pdf'), true);
  assert.equal(routePathMatches('/api/files/{...path}', '/api/files'), false);
});

test('help is available without a running local server', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-help-'));
  const io = streams();
  try {
    const code = await runMaxerCli(['help'], context(directory, io));
    assert.equal(code, 0);
    assert.match(io.read().output, /api METHOD \/api\/path/);
    assert.match(io.read().output, /backup restore/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('API route discovery prints the generated endpoint catalog', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-routes-'));
  const scripts = join(directory, 'scripts');
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, 'maxer-cli-routes.json'), JSON.stringify({
    routes: [{ path: '/api/jobs', methods: ['GET', 'POST'] }, { path: '/api/jobs/{id}', methods: ['DELETE'] }]
  }));
  const io = streams();
  try {
    const code = await runMaxerCli(['api', 'routes', 'jobs'], context(directory, io));
    assert.equal(code, 0);
    assert.match(io.read().output, /GET, POST/);
    assert.match(io.read().output, /\/api\/jobs\/\{id\}/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('resource commands are derived from all top-level API route groups', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-resource-'));
  const scripts = join(directory, 'scripts');
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, 'maxer-cli-routes.json'), JSON.stringify({
    routes: [
      { path: '/api/jobs', methods: ['GET', 'POST'] },
      { path: '/api/application-sessions', methods: ['GET', 'POST'] },
      { path: '/api/application-sessions/{id}', methods: ['GET', 'DELETE'] }
    ]
  }));
  const io = streams();
  const token = 'a'.repeat(43);
  writeFileSync(join(directory, 'cli-session.enc'), Buffer.from('encrypted:' + token).toString('base64'));
  const requests = [];
  const ctx = context(directory, io, {
    fetchImpl: async (url, init) => {
      requests.push({ url: String(url), init });
      return new Response('{"sessions":[]}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  try {
    const code = await runMaxerCli(['application-sessions', 'list'], ctx);
    assert.equal(code, 0);
    assert.equal(requests[0].url, 'http://127.0.0.1:4173/api/application-sessions');
    const completionIo = streams();
    await runMaxerCli(['completion', 'bash'], context(directory, completionIo));
    assert.match(completionIo.read().output, /application-sessions/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('API calls send the owner session and local same-origin header', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-api-'));
  const io = streams();
  const session = Buffer.from('encrypted:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa').toString('base64');
  writeFileSync(join(directory, 'cli-session.enc'), session);
  const requests = [];
  const ctx = context(directory, io, {
    fetchImpl: async (url, init) => {
      requests.push({ url: String(url), init });
      return new Response(JSON.stringify({ jobs: [] }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  try {
    const code = await runMaxerCli(['api', 'GET', '/api/jobs', '--json'], ctx);
    assert.equal(code, 0);
    assert.equal(requests[0].init.headers.get('cookie'), 'maxer_session=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    assert.equal(requests[0].init.headers.get('origin'), null);
    assert.match(io.read().output, /jobs/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('authentication status never prints or exports the private profile', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-auth-status-'));
  const session = 'a'.repeat(43);
  writeFileSync(join(directory, 'cli-session.enc'), Buffer.from('encrypted:' + session).toString('base64'));
  const io = streams();
  const outputPath = join(directory, 'profile-should-not-be-written.json');
  const ctx = context(directory, io, {
    fetchImpl: async () => new Response(JSON.stringify({
      profile: { fullName: 'Private Profile Name', email: 'private@example.test' },
      persisted: true
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  });
  try {
    const code = await runMaxerCli(['auth', 'status', '--output', outputPath], ctx);
    assert.equal(code, 0);
    assert.match(io.read().output, /authenticated/);
    assert.doesNotMatch(io.read().output, /Private Profile Name|private@example\.test/);
    assert.equal(existsSync(outputPath), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('safe HTTP methods reject request bodies before making a network request', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-safe-method-'));
  const io = streams();
  let called = false;
  const ctx = context(directory, io, {
    fetchImpl: async () => { called = true; return new Response('{}'); }
  });
  try {
    const code = await runMaxerCli(['api', 'GET', '/api/jobs', '--data', '{}'], ctx);
    assert.equal(code, 1);
    assert.equal(called, false);
    assert.match(io.read().error, /cannot include a body/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('DELETE requests require explicit confirmation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-delete-'));
  const io = streams();
  let called = false;
  const ctx = context(directory, io, { fetchImpl: async () => { called = true; return new Response('{}'); } });
  try {
    const code = await runMaxerCli(['api', 'DELETE', '/api/jobs/123'], ctx);
    assert.equal(code, 1);
    assert.equal(called, false);
    assert.match(io.read().error, /pass --yes/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('sensitive submission endpoints require explicit confirmation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-submit-'));
  const io = streams();
  let called = false;
  const ctx = context(directory, io, { fetchImpl: async () => { called = true; return new Response('{}'); } });
  try {
    const code = await runMaxerCli(['api', 'POST', '/api/applications/123/submit', '--data', '{}'], ctx);
    assert.equal(code, 1);
    assert.equal(called, false);
    assert.match(io.read().error, /pass --yes/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('database encryption status is readable and changes are guarded', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-encryption-'));
  const statusIo = streams();
  try {
    const status = await runMaxerCli(['database', 'encryption', 'status', '--json'], context(directory, statusIo));
    assert.equal(status, 0);
    assert.deepEqual(JSON.parse(statusIo.read().output), { enabled: true, configured: false, updatedAt: null });

    let changed = false;
    const blockedIo = streams();
    const blocked = await runMaxerCli(['database', 'encryption', 'enable'], context(directory, blockedIo, {
      configureDatabaseEncryption: async () => { changed = true; }
    }));
    assert.equal(blocked, 1);
    assert.equal(changed, false);
    assert.match(blockedIo.read().error, /requires --yes/);

    const activeIo = streams();
    const active = await runMaxerCli(['database', 'encryption', 'disable', '--yes'], context(directory, activeIo, {
      runtimeActive: true,
      configureDatabaseEncryption: async () => { changed = true; }
    }));
    assert.equal(active, 1);
    assert.equal(changed, false);
    assert.match(activeIo.read().error, /stop its server/);

    const allowedIo = streams();
    const allowed = await runMaxerCli(['database', 'encryption', 'enable', '--yes'], context(directory, allowedIo, {
      configureDatabaseEncryption: async (enabled) => { changed = enabled; }
    }));
    assert.equal(allowed, 0);
    assert.equal(changed, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('database restore requires an explicit non-interactive confirmation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-restore-'));
  const blockedIo = streams();
  let restored = false;
  const ctx = context(directory, blockedIo, {
    runMaintenance: async (command, target) => { restored = command === 'restore' && target.endsWith('backup.sqlite'); }
  });
  try {
    const blocked = await runMaxerCli(['backup', 'restore', 'backup.sqlite'], ctx);
    assert.equal(blocked, 1);
    assert.equal(restored, false);
    assert.match(blockedIo.read().error, /Use --yes/);
    const allowedIo = streams();
    const allowed = await runMaxerCli(['backup', 'restore', 'backup.sqlite', '--yes'], context(directory, allowedIo, {
      runMaintenance: async (command, target) => { restored = command === 'restore' && target.endsWith('backup.sqlite'); }
    }));
    assert.equal(allowed, 0);
    assert.equal(restored, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('profile updates require confirmation and set the API review assertion', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'maxer-cli-profile-'));
  const session = Buffer.from('encrypted:' + 'a'.repeat(43)).toString('base64');
  writeFileSync(join(directory, 'cli-session.enc'), session);
  const blockedIo = streams();
  let requestBody;
  const ctx = context(directory, blockedIo, {
    fetchImpl: async (_url, init) => {
      requestBody = init.body;
      return new Response('{"saved":true}', { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  try {
    const blocked = await runMaxerCli(['api', 'PUT', '/api/profile', '--data', '{"fullName":"Example"}'], ctx);
    assert.equal(blocked, 1);
    assert.match(blockedIo.read().error, /--confirm/);
    const allowedIo = streams();
    const allowed = await runMaxerCli(['api', 'PUT', '/api/profile', '--data', '{"fullName":"Example"}', '--confirm'], context(directory, allowedIo, {
      fetchImpl: async (_url, init) => {
        requestBody = init.body;
        return new Response('{"saved":true}', { status: 200, headers: { 'content-type': 'application/json' } });
      }
    }));
    assert.equal(allowed, 0);
    assert.deepEqual(JSON.parse(requestBody), { fullName: 'Example', reviewed: true });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
