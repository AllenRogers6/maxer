import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getProgressSnapshot, updateProgressConfiguration } from '#lib/server/gamification.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  goals: z.array(z.object({
    period: z.enum(['weekly','monthly','yearly']),
    metric: z.enum(['applications','saved_jobs','documents_created']),
    target: z.number().int().min(0).max(1000)
  }).strict()).length(9),
  reminders: z.object({
    enabled: z.boolean(),
    frequency: z.enum(['daily','weekly','monthly']),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
    timezone: z.string().trim().min(1).max(80)
  }).strict()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ progress: getProgressSnapshot() });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid progress settings.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Check all nine goal targets and reminder settings.' }, { status: 400 });
  try {
    return json({ ok: true, progress: updateProgressConfiguration(parsed.data) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Progress settings could not be saved.' }, { status: 400 });
  }
};
