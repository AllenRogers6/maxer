import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from '#lib/server/db/index.js';
import { GET, POST, DELETE } from './+server.js';
import { POST as syncMailbox } from './mailbox/sync/+server.js';
import { GET as getCalendarFeed } from '../calendar/feed/[token]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(ownerId: number | null): never {
  return { locals: { ownerId }, params: {}, request: new Request('http://127.0.0.1/api/integrations') } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-integrations-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase().sqlite.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)')
    .run('integrations-api-owner', new Date().toISOString());
});

afterEach(() => {
  vi.unstubAllEnvs();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('ecosystem integration APIs', () => {
  it('requires authentication to manage calendar tokens or trigger mailbox sync', async () => {
    expect((await GET(event(null))).status).toBe(401);
    expect((await POST(event(null))).status).toBe(401);
    expect((await DELETE(event(null))).status).toBe(401);
    expect((await syncMailbox(event(null))).status).toBe(401);
  });

  it('creates a private calendar feed, serves it, rotates it, and revokes it', async () => {
    const createdResponse = await POST(event(1));
    expect(createdResponse.status).toBe(201);
    const created = await createdResponse.json() as { token: string; path: string };
    expect(created.path).toBe('/api/calendar/feed/' + created.token);

    const feedResponse = await getCalendarFeed({ params: { token: created.token } } as never);
    expect(feedResponse.status).toBe(200);
    expect(feedResponse.headers.get('content-type')).toContain('text/calendar');
    expect(await feedResponse.text()).toContain('BEGIN:VCALENDAR');

    const rotatedResponse = await POST(event(1));
    const rotated = await rotatedResponse.json() as { token: string };
    expect((await getCalendarFeed({ params: { token: created.token } } as never)).status).toBe(404);
    expect((await getCalendarFeed({ params: { token: rotated.token } } as never)).status).toBe(200);

    expect((await DELETE(event(1))).status).toBe(200);
    expect((await getCalendarFeed({ params: { token: rotated.token } } as never)).status).toBe(404);
  });

  it('returns a clear status for unconfigured mailboxes and supports on-demand sync', async () => {
    for (const key of [
      'MAXER_EMAIL_IMAP_HOST', 'MAXER_EMAIL_IMAP_USER', 'MAXER_EMAIL_IMAP_PASSWORD',
      'MAXER_EMAIL_IMAP_ACCESS_TOKEN', 'MAXER_EMAIL_IMAP_OAUTH_REFRESH_TOKEN',
      'MAXER_EMAIL_IMAP_OAUTH_CLIENT_ID', 'MAXER_EMAIL_IMAP_OAUTH_CLIENT_SECRET',
      'MAXER_EMAIL_POP3_HOST', 'MAXER_EMAIL_POP3_USER', 'MAXER_EMAIL_POP3_PASSWORD',
      'MAXER_EMAIL_POP3_ACCESS_TOKEN', 'MAXER_EMAIL_POP3_OAUTH_REFRESH_TOKEN',
      'MAXER_EMAIL_POP3_OAUTH_CLIENT_ID', 'MAXER_EMAIL_POP3_OAUTH_CLIENT_SECRET'
    ]) vi.stubEnv(key, '');

    const statusResponse = await GET(event(1));
    expect(statusResponse.status).toBe(200);
    expect((await statusResponse.json()).mailboxes).toMatchObject([
      { protocol: 'IMAP', configured: false, authMode: 'missing' },
      { protocol: 'POP3', configured: false, authMode: 'missing' }
    ]);

    const syncResponse = await syncMailbox(event(1));
    expect(syncResponse.status).toBe(200);
    expect(await syncResponse.json()).toMatchObject({ ok: true, configured: 0, checked: 0, imported: 0, failed: 0 });
  });
});
