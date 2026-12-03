import { json } from '@sveltejs/kit';
import { listNetworkingContactSummaries } from '#lib/server/networking.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ contacts: listNetworkingContactSummaries(locals.ownerId) }, {
    headers: { 'cache-control': 'private, no-store' }
  });
};
