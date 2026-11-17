import { json } from '@sveltejs/kit';
import {
  BrowserAssistanceError,
  getBrowserFinalApplicationReview
} from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ review: await getBrowserFinalApplicationReview(params.id) });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'The final application review could not be generated.' }, { status: 503 });
  }
};
