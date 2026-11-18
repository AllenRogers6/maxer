import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listUserNotifications, markUserNotificationRead } from '#lib/server/notifications.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const after = url.searchParams.get('after') ?? undefined;
  const unreadOnly = url.searchParams.get('unread') === '1';
  const kindParam = url.searchParams.get('kind');
  const kind = kindParam === 'new_jobs' || kindParam === 'action_required' || kindParam === 'system' ? kindParam : undefined;
  return json({ notifications: listUserNotifications({ ...(after ? { after } : {}), ...(kind ? { kind } : {}), unreadOnly, limit: 30 }) });
};
