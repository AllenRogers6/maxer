import { redirect } from '@sveltejs/kit';
import { getCareerDataStatus, getLatestCareerAssessment } from '#lib/server/career-discovery.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return {
    assessment: getLatestCareerAssessment(),
    dataStatus: getCareerDataStatus()
  };
};
