import { json } from '@sveltejs/kit';
import { claimNextApplicationSessionItem, getApplicationSession } from '#lib/server/application-automation.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const item = claimNextApplicationSessionItem(params.id);
    return json({ item, session: getApplicationSession(params.id) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The next application could not be claimed.' }, { status: 409 });
  }
};
