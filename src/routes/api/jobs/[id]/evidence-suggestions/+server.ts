import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { getPossibleRequirementEvidence } from '#lib/server/recommendation-embeddings.js';

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json(await getPossibleRequirementEvidence(params.id));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Evidence suggestions could not be generated.' }, { status: 503 });
  }
};
