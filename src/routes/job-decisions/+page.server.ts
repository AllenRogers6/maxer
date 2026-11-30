import { redirect } from '@sveltejs/kit';
import { listJobDecisionWorkspace } from '#lib/server/job-decisions.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { items: listJobDecisionWorkspace() };
};
