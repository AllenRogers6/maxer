import { json } from '@sveltejs/kit';
import {
  BrowserAssistanceError,
  getApplicationBrowserAssistanceSession,
  startApplicationBrowserAssistance,
  stopApplicationBrowserAssistance
} from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ session: getApplicationBrowserAssistanceSession(params.id) });
};

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ session: await startApplicationBrowserAssistance(params.id) });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Browser assistance could not be started.' }, { status: 503 });
  }
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ stopped: await stopApplicationBrowserAssistance(params.id) });
  } catch {
    return json({ error: 'The assisted browser could not be closed.' }, { status: 503 });
  }
};
