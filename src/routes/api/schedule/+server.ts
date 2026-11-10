import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getSearchSchedule, updateSearchSchedule } from '#lib/server/scheduler.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  enabled: z.boolean(),
  intervalMinutes: z.union([z.literal(60), z.literal(360), z.literal(720), z.literal(1440), z.literal(10080)])
});

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ schedule: getSearchSchedule() });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a supported search interval.' }, { status: 400 });
  updateSearchSchedule(parsed.data.enabled, parsed.data.intervalMinutes);
  return json({ ok: true, schedule: getSearchSchedule() });
};
