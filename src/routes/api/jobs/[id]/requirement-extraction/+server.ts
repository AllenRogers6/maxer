import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { extractJobRequirementsWithLocalAi } from '#lib/server/job-requirement-extraction.js';
import { getDatabase } from '#lib/server/db/index.js';

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const exists = getDatabase().sqlite.prepare('SELECT 1 FROM job_postings WHERE id = ?').get(params.id);
  if (!exists) return json({ error: 'Job was not found.' }, { status: 404 });
  try {
    return json({ extraction: await extractJobRequirementsWithLocalAi(params.id) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Job requirements could not be extracted.' }, { status: 503 });
  }
};
