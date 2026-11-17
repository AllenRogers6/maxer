import { json } from '@sveltejs/kit';
import { markUserNotificationRead } from '#lib/server/notifications.js';
import type { RequestHandler } from './$types.js';

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid notification update.' }, { status: 400 }); }
  if (!body || typeof body !== 'object' || Array.isArray(body) || (body as Record<string, unknown>).read !== true) {
    return json({ error: 'Mark the notification as read.' }, { status: 400 });
  }
  return markUserNotificationRead(params.id) ? json({ ok: true }) : json({ error: 'Notification was not found.' }, { status: 404 });
};
