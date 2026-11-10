import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addSource, listSources } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  kind: z.enum(['greenhouse', 'lever']),
  displayName: z.string().trim().min(1).max(100),
  identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/i)
});

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ sources: listSources() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid source type, display name, and board identifier.' }, { status: 400 });
  try {
    const created = addSource(parsed.data);
    return json({ ok: true, ...created }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save this source.' }, { status: 409 });
  }
};
