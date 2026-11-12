import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createApplicationSession, listApplicationSessions } from '#lib/server/application-automation.js';
import { recoverInterruptedApplicationSubmissions } from '#lib/server/application-submissions.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  applicationIds: z.array(z.string().uuid()).min(1).max(50),
  mode: z.literal('prepare'),
  accountByApplication: z.record(z.string(), z.string().uuid()).optional(),
  maxConcurrency: z.number().int().min(1).max(2).optional(),
  dailyQuota: z.number().int().min(1).max(25).optional(),
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  recoverInterruptedApplicationSubmissions();
  return json({ sessions: listApplicationSessions() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid session request.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Select applications and a valid session mode.' }, { status: 400 });
  try {
    const session = createApplicationSession({
      ...parsed.data,
      accountByApplication: parsed.data.accountByApplication ?? {},
      maxConcurrency: parsed.data.maxConcurrency ?? 1,
      dailyQuota: parsed.data.dailyQuota ?? 3
    });
    return json({ ok: true, session }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The application session could not be created.' }, { status: 409 });
  }
};
