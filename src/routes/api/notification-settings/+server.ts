import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getNotificationSettings, isEmailDeliveryConfigured, updateNotificationSettings } from '#lib/server/notifications.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  browserEnabled: z.boolean(),
  emailEnabled: z.boolean(),
  emailAddress: z.string().trim().max(320),
  notifyNewJobs: z.boolean(),
  notifyActionRequired: z.boolean()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ settings: getNotificationSettings(), emailDeliveryConfigured: isEmailDeliveryConfigured() });
};
export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid notification settings.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Check the notification settings and email address.' }, { status: 400 });
  try { return json({ ok: true, settings: updateNotificationSettings(parsed.data) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Notification settings could not be saved.' }, { status: 400 }); }
};
