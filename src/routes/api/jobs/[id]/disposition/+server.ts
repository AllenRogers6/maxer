import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { updateDisposition } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({ state: z.enum(['saved', 'hidden', 'seen', 'applied']) });

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid disposition.' }, { status: 400 });
  if (!updateDisposition(params.id, parsed.data.state)) return json({ error: 'Job was not found.' }, { status: 404 });
  return json({ ok: true });
};
