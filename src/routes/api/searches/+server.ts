import { json } from '@sveltejs/kit';
import { runSearch } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json(await runSearch());
  } catch {
    return json({ error: 'Search could not be completed.' }, { status: 500 });
  }
};
