import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  BrowserAssistanceError,
  inspectApplicationBrowserAssistanceSession,
  pauseApplicationBrowserAssistance,
  resumeApplicationBrowserAssistance,
  startApplicationBrowserAssistance,
  stopApplicationBrowserAssistance
} from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const startSchema = z.object({ accountId: z.string().uuid().nullable().optional() }).strict();
const actionSchema = z.object({ action: z.enum(['pause', 'resume']) }).strict();

export const GET: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ session: await inspectApplicationBrowserAssistanceSession(params.id) });
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid browser startup options.' }, { status: 400 }); }
  const parsed = startSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid browser startup options.' }, { status: 400 });
  try {
    const session = await startApplicationBrowserAssistance(params.id, parsed.data.accountId ?? null);
    return json({ session });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message, code: error.code }, { status: error.status });
    return json({ error: 'Browser assistance could not be started.' }, { status: 503 });
  }
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid browser-session action.' }, { status: 400 }); }
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose pause or resume.' }, { status: 400 });
  try {
    const session = parsed.data.action === 'pause'
      ? await pauseApplicationBrowserAssistance(params.id)
      : await resumeApplicationBrowserAssistance(params.id);
    return json({ session });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message, code: error.code }, { status: error.status });
    return json({ error: error instanceof Error ? error.message : 'The browser session could not be updated.' }, { status: 409 });
  }
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const stopped = await stopApplicationBrowserAssistance(params.id);
    return json({ stopped });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) {
      return json({ error: error.message, code: error.code }, { status: error.status });
    }
    return json({
      error: 'Maxer could not confirm that the browser process exited. Close any remaining Maxer-managed browser window before starting another session.',
      code: 'BROWSER_SHUTDOWN_FAILED'
    }, { status: 503 });
  }
};

