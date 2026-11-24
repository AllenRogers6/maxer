import { redirect } from '@sveltejs/kit';
import { getAnalyticsSnapshot } from '#lib/server/analytics.js';
import { getNationalLaborMarketData } from '#lib/server/labor-market.js';
import { getRecommendationPlatformAnalytics, getRecommendationModel, getRecommendationTaskStatus } from '#lib/server/recommendation-platform.js';
import { getRecommendationEmbeddingStatus, getRecommendationVectorBenchmark } from '#lib/server/recommendation-embeddings.js';
import { getLocalAiSearchInsights } from '#lib/server/local-ai-insights.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import type { PageServerLoad } from './$types.js';

export const load:PageServerLoad=async({locals})=>{
  if(!locals.ownerId)throw redirect(303,'/');
  const marketData=await getNationalLaborMarketData();
  return {
    analytics:getAnalyticsSnapshot(),
    marketData,
    recommendationPlatform:getRecommendationPlatformAnalytics(30),
    recommendationModel:getRecommendationModel(),
    recommendationTasks:getRecommendationTaskStatus(),
    recommendationSemantic:getRecommendationEmbeddingStatus(),
    recommendationVectorBenchmark:getRecommendationVectorBenchmark(),
    localAiInsights:getLocalAiSearchInsights(),
    hasConfirmedProfile:Boolean(getConfirmedResumeProfile())
  };
};
