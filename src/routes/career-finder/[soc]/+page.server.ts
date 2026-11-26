import { error, redirect } from '@sveltejs/kit';
import { getCareerDetail } from '#lib/server/career-discovery.js';
import { getNationalLaborMarketData } from '#lib/server/labor-market.js';
import { buildCareerLearningGuide, getCareerJobSources, listCareerLearningResources, listHiddenCareerRecommendationUrls } from '#lib/server/career-learning.js';
import { getCareerResourceDiscoveryOptions } from '#lib/server/career-resource-discovery.js';
import { getCareerWorkspace } from '#lib/server/career-workspace.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  await getNationalLaborMarketData();
  const career = getCareerDetail(params.soc);
  if (!career) throw error(404, 'Career not found.');
  return {
    career,
    learningGuide: buildCareerLearningGuide(career),
    learningResources: listCareerLearningResources(locals.ownerId, career.onetCode),
    hiddenCareerRecommendationUrls: listHiddenCareerRecommendationUrls(locals.ownerId, career.onetCode),
    careerJobSources: getCareerJobSources(career.title),
    careerResourceDiscoveryOptions: getCareerResourceDiscoveryOptions(),
    workspace: getCareerWorkspace(locals.ownerId, career.onetCode)
  };
};
