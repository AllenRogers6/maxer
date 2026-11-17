import { json } from '@sveltejs/kit';
import { listBrowserProfiles } from '#lib/server/browser-profiles.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ profiles: listBrowserProfiles() });
};
