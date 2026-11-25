import { json } from '@sveltejs/kit';
import { hardDeleteJobPosting } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    if (!hardDeleteJobPosting(params.id)) return json({ error: 'Job was not found.' }, { status: 404 });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to delete this job.' }, { status: 409 });
  }
};
