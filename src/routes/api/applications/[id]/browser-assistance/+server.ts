import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  BrowserAssistanceError,
  getApplicationBrowserAssistanceSession,
  startApplicationBrowserAssistance,
  stopApplicationBrowserAssistance
} from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const startSchema = z.object({ accountId: z.string().uuid() }).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ session: getApplicationBrowserAssistanceSession(params.id) });
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Choose a saved destination account.' }, { status: 400 }); }
  const parsed = startSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a saved destination account.' }, { status: 400 });
  try {
    const session = await startApplicationBrowserAssistance(params.id, parsed.data.accountId);
    return json({ session });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Browser assistance could not be started.' }, { status: 503 });
  }
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const stopped = await stopApplicationBrowserAssistance(params.id);
    return json({ stopped });
  } catch {
    return json({ error: 'The assisted browser could not be closed.' }, { status: 503 });
  }
};

