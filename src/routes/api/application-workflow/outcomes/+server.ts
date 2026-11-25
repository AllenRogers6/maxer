import { json } from '@sveltejs/kit';
import { getApplicationOutcomeAnalytics } from '#lib/server/application-workflow.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ outcomes: getApplicationOutcomeAnalytics() }, { headers: { 'cache-control': 'private, no-store' } });
};
