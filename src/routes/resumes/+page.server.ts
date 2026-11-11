import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { getConfirmedResumeProfile, listResumeDocuments } from '#lib/server/resumes.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { resumes: listResumeDocuments(), confirmedProfile: getConfirmedResumeProfile() };
};
