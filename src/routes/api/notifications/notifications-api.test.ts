import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDatabase } from '#lib/server/db/index.js';
import { createUserNotification } from '#lib/server/notifications.js';
import { GET as listNotifications } from './+server.js';
import { PATCH as updateNotification } from './[id]/+server.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

function event(method: string, path: string, ownerId: number | null, body?: unknown, id = '00000000-0000-4000-8000-000000000001'): never {
  const url = new URL(path, 'http://127.0.0.1');
  return {
    locals: { ownerId },
    params: { id },
    url,
    request: new Request(url, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    })
  } as never;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-notification-api-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('notification API lifecycle', () => {
  it('requires an authenticated owner for list and read operations', async () => {
    expect((await listNotifications(event('GET', '/api/notifications', null))).status).toBe(401);
    expect((await updateNotification(event('PATCH', '/api/notifications/id', null, { read: true }))).status).toBe(401);
  });

  it('lists unread notifications, applies filters, and marks a notification read exactly once', async () => {
    const first = createUserNotification({
      kind: 'system', title: 'E2E achievement unlocked', body: 'The first milestone is complete.',
      href: '/progress', dedupeKey: 'notification-api:achievement'
    });
    const second = createUserNotification({
      kind: 'system', title: 'E2E reminder', body: 'Review your weekly goals.',
      href: '/progress', dedupeKey: 'notification-api:reminder'
    });
    if (!first || !second) throw new Error('Expected notification fixtures to be created.');

    const unread = await listNotifications(event('GET', '/api/notifications?unread=1&kind=system', 1));
    expect((await unread.json()).notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: first, title: 'E2E achievement unlocked', readAt: null }),
      expect.objectContaining({ id: second, title: 'E2E reminder', readAt: null })
    ]));

    const marked = await updateNotification(event('PATCH', '/api/notifications/' + first, 1, { read: true }, first));
    expect(marked.status).toBe(200);
    expect(await marked.json()).toEqual({ ok: true });
    expect((await updateNotification(event('PATCH', '/api/notifications/' + first, 1, { read: true }, first))).status).toBe(200);

    const remaining = await listNotifications(event('GET', '/api/notifications?unread=1', 1));
    const remainingItems = (await remaining.json()).notifications as Array<{ id: string }>;
    expect(remainingItems.some(item => item.id === first)).toBe(false);
    expect(remainingItems.some(item => item.id === second)).toBe(true);
  });

  it('deduplicates generated notifications and rejects invalid or missing read targets', async () => {
    const input = {
      kind: 'system' as const,
      title: 'Deduplicated notice',
      body: 'Only one copy should be stored.',
      href: '/progress',
      dedupeKey: 'notification-api:deduplicated'
    };
    expect(createUserNotification(input)).toBeTruthy();
    expect(createUserNotification(input)).toBeNull();

    expect((await updateNotification(event('PATCH', '/api/notifications/id', 1, { read: false }))).status).toBe(400);
    expect((await updateNotification(event('PATCH', '/api/notifications/missing', 1, { read: true }, 'missing'))).status).toBe(404);
    expect((await updateNotification(event('PATCH', '/api/notifications/id', 1, []))).status).toBe(400);
  });
});