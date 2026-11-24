import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getApplicationWorkflowPreferences, saveApplicationWorkflowPreferences } from '#lib/server/application-workflow-preferences.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  lastResumeChoice: z.string().max(48).regex(/^(?:(?:original|tailored):)?[0-9a-f-]{36}$/i).nullable().optional(),
  lastTemplate: z.enum(['ats','modern','compact','executive']).optional(),
  queueMaxConcurrency: z.number().int().min(1).max(2).optional(),
  queueDailyQuota: z.number().int().min(1).max(25).optional(),
  followUpDays: z.number().int().min(1).max(30).optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ preferences: getApplicationWorkflowPreferences() }, { headers: { 'cache-control': 'private, no-store' } });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose valid workflow defaults.' }, { status: 400 });
  try {
    return json({ preferences: saveApplicationWorkflowPreferences(parsed.data) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Workflow preferences could not be saved.' }, { status: 400 });
  }
};
