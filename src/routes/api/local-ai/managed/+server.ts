import { json } from '@sveltejs/kit';
import { getLocalAiOverview, removeManagedLocalAiFiles } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

export const DELETE: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    removeManagedLocalAiFiles();
    return json({ ok: true, overview: await getLocalAiOverview() });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Managed AI files could not be removed.' }, { status: 409 });
  }
};
