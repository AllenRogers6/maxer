import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { updateApplication } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  status: z.enum(['saved', 'preparing', 'ready', 'applied', 'assessment', 'interview_requested', 'interview_scheduled', 'offer', 'rejected', 'withdrawn', 'closed']).optional(),
  followUpAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(5000).nullable().optional()
}).refine((value) => Object.keys(value).length > 0);

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid application update.' }, { status: 400 });

  const update: { status?: string; followUpAt?: string | null; notes?: string | null } = {};
  if (parsed.data.status !== undefined) update.status = parsed.data.status;
  if (parsed.data.followUpAt !== undefined) update.followUpAt = parsed.data.followUpAt;
  if (parsed.data.notes !== undefined) update.notes = parsed.data.notes;

  if (!updateApplication(params.id, update)) return json({ error: 'Application was not found.' }, { status: 404 });
  return json({ ok: true });
};
