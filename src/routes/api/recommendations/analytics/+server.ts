import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getRecommendationPlatformAnalytics, getRecommendationModel, getRecommendationTaskStatus } from '#lib/server/recommendation-platform.js';
import { getRecommendationEmbeddingStatus } from '#lib/server/recommendation-embeddings.js';
import type { RequestHandler } from './$types.js';

const querySchema = z.coerce.number().int().min(1).max(365).default(30);

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const days = querySchema.safeParse(url.searchParams.get('days') ?? 30);
  if (!days.success) return json({ error: 'Invalid analytics window.' }, { status: 400 });
  return json({
    analytics: getRecommendationPlatformAnalytics(days.data),
    model: getRecommendationModel(),
    tasks: getRecommendationTaskStatus(),
    semantic: getRecommendationEmbeddingStatus()
  });
};
