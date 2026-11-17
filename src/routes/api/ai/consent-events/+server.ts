import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { listAiConsentEvents } from '#lib/server/ai-document-assistance.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ events: listAiConsentEvents(50) });
};
