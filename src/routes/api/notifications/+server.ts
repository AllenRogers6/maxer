import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listUserNotifications, markUserNotificationRead } from '#lib/server/notifications.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const after = url.searchParams.get('after') ?? undefined;
  const unreadOnly = url.searchParams.get('unread') === '1';
  return json({ notifications: listUserNotifications({ after, unreadOnly, limit: 30 }) });
};
export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid notification update.' }, { status: 400 }); }
  const parsed = z.object({ read: z.literal(true) }).strict().safeParse(body);
  if (!parsed.success) return json({ error: 'Mark the notification as read.' }, { status: 400 });
  return markUserNotificationRead(params.id) ? json({ ok: true }) : json({ error: 'Notification was not found.' }, { status: 404 });
};
