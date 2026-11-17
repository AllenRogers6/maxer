import { json } from '@sveltejs/kit';
import { deleteBrowserProfile } from '#lib/server/browser-profiles.js';
import { stopBrowserProfileSession } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

export const DELETE: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    await stopBrowserProfileSession(params.accountId);
    return json({ deleted: deleteBrowserProfile(params.accountId) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The profile could not be deleted.' }, { status: 423 });
  }
};

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ disconnected: await stopBrowserProfileSession(params.accountId) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The profile could not be disconnected.' }, { status: 409 });
  }
};
