import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { getSearchPreferences, updateSearchPreferences } from '#lib/server/jobs.js';
import { GET as listProfiles, POST as createProfile } from './+server.js';
import { DELETE as deleteProfile, PATCH as editProfileDetails, PUT as updateProfile } from './[id]/+server.js';
import { POST as applyProfile } from './[id]/apply/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, ownerId: number | null, body?: unknown, id = '00000000-0000-4000-8000-000000000001'): never {
  return {
    locals: { ownerId },
    params: { id },
    request: new Request('http://127.0.0.1/api/workspace-profiles' + (method === 'GET' || method === 'POST' ? '' : '/' + id), {
      method,
      headers: { 'content-type': 'application/json' },
      ...(method === 'GET' || method === 'DELETE' ? {} : { body: JSON.stringify(body ?? {}) })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-workspace-profiles-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  const client = getDatabase().sqlite;
  client.prepare('DELETE FROM workspace_personalization_profiles').run();
  client.prepare('DELETE FROM workspace_sync_imports').run();
  client.prepare('DELETE FROM workspace_sync_profile_deletions').run();
  client.prepare('DELETE FROM preferences').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('workspace personalization profile API', () => {
  it('requires authentication on profile listing and every mutation', async () => {
    expect((await listProfiles(event('GET', null))).status).toBe(401);
    expect((await createProfile(event('POST', null, { name: 'Local roles' }))).status).toBe(401);
    expect((await updateProfile(event('PUT', null, { name: 'Local roles' }))).status).toBe(401);
    expect((await editProfileDetails(event('PATCH', null, { name: 'Local roles' }))).status).toBe(401);
    expect((await deleteProfile(event('DELETE', null))).status).toBe(401);
    expect((await applyProfile(event('POST', null))).status).toBe(401);
  });

  it('creates, lists, updates, applies, and deletes a profile', async () => {
    updateSearchPreferences({
      ...getSearchPreferences(),
      locationLabel: 'St. Paul, MN',
      targetTitles: ['Customer Support Specialist']
    });
    const createdResponse = await createProfile(event('POST', 1, {
      name: 'Local support',
      description: 'Support jobs close to home.'
    }));
    expect(createdResponse.status).toBe(201);
    const created = (await createdResponse.json()).profile as { id: string; name: string };
    expect(created.name).toBe('Local support');

    expect((await listProfiles(event('GET', 1))).status).toBe(200);
    const metadataResponse = await editProfileDetails(event('PATCH', 1, {
      name: 'Local customer support',
      description: 'Updated label only.'
    }, created.id));
    expect(metadataResponse.status).toBe(200);
    expect((await metadataResponse.json()).profile).toMatchObject({ id: created.id, name: 'Local customer support' });

    const updatedResponse = await updateProfile(event('PUT', 1, {
      name: 'Local customer support',
      description: 'Updated strategy.'
    }, created.id));
    expect(updatedResponse.status).toBe(200);
    expect((await updatedResponse.json()).profile).toMatchObject({ id: created.id, name: 'Local customer support' });

    updateSearchPreferences({ ...getSearchPreferences(), locationLabel: 'Remote, United States', targetTitles: ['Developer'] });
    const applied = await applyProfile(event('POST', 1, undefined, created.id));
    expect(applied.status).toBe(200);
    expect((await applied.json()).preferences).toMatchObject({
      locationLabel: 'St. Paul, MN',
      targetTitles: ['Customer Support Specialist']
    });

    expect((await deleteProfile(event('DELETE', 1, undefined, created.id))).status).toBe(200);
    expect((await deleteProfile(event('DELETE', 1, undefined, created.id))).status).toBe(404);
  });

  it('rejects invalid profile input and reports missing profiles', async () => {
    expect((await createProfile(event('POST', 1, { name: '  ' }))).status).toBe(400);
    expect((await updateProfile(event('PUT', 1, { name: 'Valid' }, 'missing-profile'))).status).toBe(404);
    expect((await applyProfile(event('POST', 1, undefined, 'missing-profile'))).status).toBe(404);
  });
});
