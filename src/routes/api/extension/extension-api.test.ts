import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { createBrowserExtensionConnection } from '#lib/server/browser-extension-connections.js';
import { POST as saveJob } from './jobs/+server.js';
import { POST as markApplied } from './jobs/[id]/applied/+server.js';
import { POST as tailorJob } from './jobs/[id]/tailor/+server.js';
import { GET as getDashboard } from './dashboard/+server.js';
import { GET as getProfile } from './profile/+server.js';
import { GET as getStatus } from './status/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const ownerId = 1;
let testDirectory: string | undefined;
let savedJobId = '';

function makeEvent(
  method: string,
  path: string,
  token?: string,
  body?: unknown,
  id = '00000000-0000-4000-8000-000000000001'
): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    params: { id },
    request: new Request(url, {
      method,
      ...(token ? { headers: { authorization: 'Bearer ' + token, ...(body === undefined ? {} : { 'content-type': 'application/json' }) } } : {}),
      ...(body === undefined ? {} : { body: JSON.stringify(body) })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-extension-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const client = getDatabase().sqlite;
  client.prepare('INSERT OR IGNORE INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)')
    .run('synthetic-extension-api-owner-hash', new Date().toISOString());
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function connection(permissions: Array<'jobs:read' | 'jobs:write' | 'profile:read' | 'tailoring:write' | 'applications:write'>) {
  return createBrowserExtensionConnection(ownerId, 'Extension API test ' + permissions.join(','), permissions);
}

describe('browser extension API permission boundaries', () => {
  it('returns only the actions granted to a read-only connection', async () => {
    const created = connection(['jobs:read']);
    const response = await getStatus(makeEvent('GET', '/api/extension/status', created.token));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      connection: { permissions: ['jobs:read'] },
      actions: {
        readJobs: true,
        saveJobs: false,
        autofill: false,
        tailor: false,
        markApplied: false
      }
    });

    const dashboard = await getDashboard(makeEvent('GET', '/api/extension/dashboard', created.token));
    expect(dashboard.status).toBe(200);
    expect(await dashboard.json()).toMatchObject({
      counts: { savedJobs: 0, applications: 0, applied: 0 },
      jobs: [],
      applications: []
    });
  });

  it('rejects read-only tokens from profile, job-write, tailoring, and application-write operations', async () => {
    const created = connection(['jobs:read']);
    const profile = await getProfile(makeEvent('GET', '/api/extension/profile', created.token));
    const save = await saveJob(makeEvent('POST', '/api/extension/jobs', created.token, {
      job: {
        url: 'https://jobs.example.test/extension-read-only',
        title: 'Read-only token must not save',
        employerName: 'Extension API test employer'
      }
    }));
    const tailor = await tailorJob(makeEvent('POST', '/api/extension/jobs/00000000-0000-4000-8000-000000000001/tailor', created.token, {}));
    const applied = await markApplied(makeEvent('POST', '/api/extension/jobs/00000000-0000-4000-8000-000000000001/applied', created.token));

    expect(profile.status).toBe(403);
    expect(save.status).toBe(403);
    expect(tailor.status).toBe(403);
    expect(applied.status).toBe(403);
    expect(getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM job_postings').get()).toEqual({ count: 0 });
  });

  it('requires profile:read even when a token is otherwise valid', async () => {
    const created = connection(['jobs:read', 'profile:read']);
    const response = await getProfile(makeEvent('GET', '/api/extension/profile', created.token));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/confirm your resume profile/i);
  });

  it('saves jobs only with jobs:write and rejects unsafe URLs', async () => {
    const write = connection(['jobs:write']);
    const unsafe = await saveJob(makeEvent('POST', '/api/extension/jobs', write.token, {
      job: {
        url: 'http://127.0.0.1:8000/private',
        title: 'Unsafe job URL',
        employerName: 'Extension API test employer'
      }
    }));
    expect(unsafe.status).toBe(400);

    const response = await saveJob(makeEvent('POST', '/api/extension/jobs', write.token, {
      job: {
        url: 'https://jobs.example.test/extension-api-role',
        title: 'Extension API integration role',
        employerName: 'Extension API test employer',
        locationText: 'Minneapolis, MN',
        descriptionText: 'A deterministic integration fixture.'
      }
    }));
    expect(response.status).toBe(201);
    const body = await response.json() as { job: { id: string; title: string } };
    savedJobId = body.job.id;
    expect(body.job.title).toBe('Extension API integration role');

    const stored = getDatabase().sqlite.prepare(
      'SELECT state FROM job_dispositions WHERE job_posting_id = ?'
    ).get(savedJobId);
    expect(stored).toEqual({ state: 'saved' });
  });

  it('marks a saved job as applied only with applications:write', async () => {
    const readOnly = connection(['jobs:read']);
    const denied = await markApplied(makeEvent('POST', '/api/extension/jobs/' + savedJobId + '/applied', readOnly.token, undefined, savedJobId));
    expect(denied.status).toBe(403);

    const allowed = connection(['applications:write']);
    const response = await markApplied(makeEvent(
      'POST',
      '/api/extension/jobs/' + savedJobId + '/applied',
      allowed.token,
      undefined,
      savedJobId
    ));
    expect(response.status).toBe(200);
    const body = await response.json() as { ok: boolean; applicationId: string; existing: boolean };
    expect(body).toMatchObject({ ok: true, existing: false });
    expect(body.applicationId).toBeTruthy();

    const application = getDatabase().sqlite.prepare(
      'SELECT status FROM applications WHERE id = ?'
    ).get(body.applicationId);
    expect(application).toEqual({ status: 'applied' });
  });

  it('allows a tailoring-scoped token through the permission gate but preserves profile requirements', async () => {
    const allowed = connection(['tailoring:write']);
    const response = await tailorJob(makeEvent(
      'POST',
      '/api/extension/jobs/' + savedJobId + '/tailor',
      allowed.token,
      { intensity: 'standard' },
      savedJobId
    ));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toMatch(/confirm a resume profile/i);
  });

  it('rejects malformed and revoked extension tokens', async () => {
    const malformed = await getStatus(makeEvent('GET', '/api/extension/status', 'not-a-maxer-extension-token'));
    expect(malformed.status).toBe(401);

    const created = connection(['jobs:read']);
    getDatabase().sqlite.prepare('UPDATE browser_extension_connections SET revoked_at = ? WHERE id = ?')
      .run(new Date().toISOString(), created.connection.id);
    const revoked = await getDashboard(makeEvent('GET', '/api/extension/dashboard', created.token));
    expect(revoked.status).toBe(401);
  });
});
