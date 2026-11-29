import { redirect } from '@sveltejs/kit';
import { getComingUpSnapshot } from '#lib/server/coming-up.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { snapshot: getComingUpSnapshot(locals.ownerId) };
};
