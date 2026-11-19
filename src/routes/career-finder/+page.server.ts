import { redirect } from '@sveltejs/kit';
import { getCareerDataStatus, getLatestCareerAssessment } from '#lib/server/career-discovery.js';
import { getNationalLaborMarketData } from '#lib/server/labor-market.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  await getNationalLaborMarketData();
  return {
    assessment: getLatestCareerAssessment(),
    dataStatus: getCareerDataStatus()
  };
};
