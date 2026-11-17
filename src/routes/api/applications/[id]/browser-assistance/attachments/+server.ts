import { json } from '@sveltejs/kit';
import { attachSelectedApplicationDocuments, BrowserAssistanceError } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json(await attachSelectedApplicationDocuments(params.id));
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: error instanceof Error ? error.message : 'Selected documents could not be attached.' }, { status: 503 });
  }
};
