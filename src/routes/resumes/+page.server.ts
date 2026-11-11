import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { listResumeDocuments } from '#lib/server/resumes.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { resumes: listResumeDocuments() };
};
