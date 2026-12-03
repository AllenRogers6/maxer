import { redirect } from '@sveltejs/kit';
import { listAchievementRecords } from '#lib/server/achievement-library.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { achievements: listAchievementRecords(locals.ownerId) };
};
