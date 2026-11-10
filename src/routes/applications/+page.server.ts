import { redirect } from '@sveltejs/kit';
import { listApplications } from '#lib/server/jobs.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { applications: listApplications() };
};
