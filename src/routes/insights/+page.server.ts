import { redirect } from '@sveltejs/kit';
import { getAnalyticsSnapshot } from '#lib/server/analytics.js';
import { getRecommendationPlatformAnalytics, getRecommendationModel, getRecommendationTaskStatus } from '#lib/server/recommendation-platform.js';
import { getRecommendationEmbeddingStatus } from '#lib/server/recommendation-embeddings.js';
import { getNationalMarketDemand } from '#lib/server/labor-market.js';
import { BLS_PROJECTION_RELEASE_DATE, BLS_FASTEST_GROWING_URL, BLS_LARGEST_GAINS_URL, BLS_METHOD_URL, getFastestGrowingOccupations, getLargestProjectedGains } from '#lib/server/occupational-projections.js';
import type { PageServerLoad } from './$types.js';

export const load:PageServerLoad=async({locals})=>{
  if(!locals.ownerId)throw redirect(303,'/');
  const marketDemand=await getNationalMarketDemand(10).catch(()=>null);
  return {
    analytics:getAnalyticsSnapshot(),
    marketDemand,
    recommendationPlatform:getRecommendationPlatformAnalytics(30),
    recommendationModel:getRecommendationModel(),
    recommendationTasks:getRecommendationTaskStatus(),
    recommendationSemantic:getRecommendationEmbeddingStatus(),
    occupationalOutlook:{
      releaseDate:BLS_PROJECTION_RELEASE_DATE,
      fastestGrowing:getFastestGrowingOccupations(10),
      largestGains:getLargestProjectedGains(10),
      fastestGrowingUrl:BLS_FASTEST_GROWING_URL,
      largestGainsUrl:BLS_LARGEST_GAINS_URL,
      methodologyUrl:BLS_METHOD_URL
    }
  };
};
