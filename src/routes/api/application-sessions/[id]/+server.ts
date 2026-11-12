import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getApplicationSession, setApplicationSessionState } from '#lib/server/application-automation.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({ action: z.enum(['pause', 'resume', 'stop']) }).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const session = getApplicationSession(params.id);
  return session ? json({ session }) : json({ error: 'Application session not found.' }, { status: 404 });
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid session action.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose pause, resume, or stop.' }, { status: 400 });
  try {
    return json({ session: setApplicationSessionState(params.id, parsed.data.action) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The session could not be updated.' }, { status: 409 });
  }
};
