import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { getDatabase } from '#lib/server/db/index.js';
import { GET as listDesigns, POST as saveDesign } from './+server.js';
import { DELETE as deleteDesign } from './[id]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

const design = {
  accentColor: '#0A6164',
  titleColor: '#14292F',
  bodyColor: '#1F292B',
  bodySize: 9.4,
  titleSize: 24,
  subtitleSize: 9,
  headingSize: 10.5,
  margin: 50,
  spacing: 'normal',
  lineSpacing: 1.42,
  paragraphSpacing: 5,
  pageSize: 'letter',
  headerStyle: 'rule',
  headingCase: 'uppercase',
  titleAlignment: 'left',
  headingAlignment: 'center',
  dateAlignment: 'left',
  bulletStyle: 'arrow',
  bulletIndent: 14,
  sectionSpacing: 16,
  headingRule: false,
  showPageNumbers: true,
  sectionIcons: { experience: 'work', skills: 'fact_check' },
  contactIcons: { email: 'mail', phone: 'call' }
};

function event(
  ownerId: number | null,
  method: string,
  path: string,
  params: Record<string, string> = {},
  body?: unknown
): never {
  return {
    locals: { ownerId },
    params,
    url: new URL('http://127.0.0.1' + path),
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
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-resume-design-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  getDatabase().sqlite.prepare('DELETE FROM resume_builder_designs').run();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('Resume Studio saved-design API', () => {
  it('requires authentication and rejects malformed or invalid design payloads', async () => {
    expect((await listDesigns(event(null, 'GET', '/api/resume-builder/designs'))).status).toBe(401);
    expect((await saveDesign(event(null, 'POST', '/api/resume-builder/designs', {}, {}))).status).toBe(401);
    expect((await deleteDesign(event(null, 'DELETE', '/api/resume-builder/designs/id', { id: randomUUID() }))).status).toBe(401);

    const malformed = {
      locals: { ownerId: 1 },
      params: {},
      request: new Request('http://127.0.0.1/api/resume-builder/designs', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{'
      })
    } as never;
    expect((await saveDesign(malformed)).status).toBe(400);

    const invalid = await saveDesign(event(1, 'POST', '/api/resume-builder/designs', {}, {
      name: 'Invalid design',
      description: '',
      template: 'unknown',
      design
    }));
    expect(invalid.status).toBe(400);
  });

  it('creates, lists, version-updates, rejects stale writes, and deletes saved designs', async () => {
    const created = await saveDesign(event(1, 'POST', '/api/resume-builder/designs', {}, {
      name: '  Teal portfolio  ',
      description: 'Custom resume style',
      template: 'custom',
      design
    }));
    expect(created.status).toBe(201);
    const createdBody = await created.json() as { design: { id: string; name: string; version: number; template: string } };
    expect(createdBody.design).toMatchObject({
      name: 'Teal portfolio',
      version: 1,
      template: 'custom'
    });
    expect(createdBody.design.id).toMatch(/^[0-9a-f-]{36}$/i);

    const listed = await listDesigns(event(1, 'GET', '/api/resume-builder/designs'));
    expect(listed.status).toBe(200);
    expect(await listed.json()).toMatchObject({ designs: [{ id: createdBody.design.id, version: 1 }] });

    const updated = await saveDesign(event(1, 'POST', '/api/resume-builder/designs', {}, {
      id: createdBody.design.id,
      expectedVersion: createdBody.design.version,
      name: 'Teal portfolio v2',
      description: 'Updated custom resume style',
      template: 'custom',
      design: { ...design, accentColor: '#123456' }
    }));
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      design: { id: createdBody.design.id, name: 'Teal portfolio v2', version: 2 }
    });

    const stale = await saveDesign(event(1, 'POST', '/api/resume-builder/designs', {}, {
      id: createdBody.design.id,
      expectedVersion: createdBody.design.version,
      name: 'Stale overwrite',
      description: '',
      template: 'ats',
      design
    }));
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ error: expect.stringMatching(/changed|reload/i) });

    const missingVersion = await saveDesign(event(1, 'POST', '/api/resume-builder/designs', {}, {
      id: createdBody.design.id,
      name: 'Missing version',
      description: '',
      template: 'custom',
      design
    }));
    expect(missingVersion.status).toBe(400);

    const removed = await deleteDesign(event(1, 'DELETE', '/api/resume-builder/designs/' + createdBody.design.id, {
      id: createdBody.design.id
    }));
    expect(removed.status).toBe(200);
    expect(await removed.json()).toEqual({ deleted: true });

    const missing = randomUUID();
    expect((await deleteDesign(event(1, 'DELETE', '/api/resume-builder/designs/' + missing, { id: missing }))).status).toBe(404);
    expect((await deleteDesign(event(1, 'DELETE', '/api/resume-builder/designs/not-a-uuid', { id: 'not-a-uuid' }))).status).toBe(404);
    expect(await (await listDesigns(event(1, 'GET', '/api/resume-builder/designs'))).json()).toEqual({ designs: [] });
  });
});
