import { redirect } from '@sveltejs/kit';
import { getProgressSnapshot } from '#lib/server/gamification.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { progress: getProgressSnapshot() };
};
