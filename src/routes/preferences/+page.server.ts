import { redirect } from '@sveltejs/kit';
import { getSearchPreferences } from '#lib/server/jobs.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { preferences: getSearchPreferences() };
};
