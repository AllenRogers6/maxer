import { redirect } from '@sveltejs/kit';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const profile = getConfirmedResumeProfile();
  if (!profile) throw redirect(303, '/resumes');
  return { profile };
};
