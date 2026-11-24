import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { listResumeEvidenceSnippets } from '#lib/server/resume-snippets.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { snippets: listResumeEvidenceSnippets() };
};
