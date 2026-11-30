import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { enqueueRecommendationTask } from '#lib/server/recommendation-platform.js';
import { getRecommendationEmbeddingStatus, installRecommendationSemanticAssets, testRecommendationEmbedding } from '#lib/server/recommendation-embeddings.js';
import { getSearchPreferences, updateSearchPreferences } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ action: z.enum(['install','index']) }).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ semantic: getRecommendationEmbeddingStatus() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid semantic search action.' }, { status: 400 });
  try {
    if (parsed.data.action === 'install') {
      await installRecommendationSemanticAssets();
      await testRecommendationEmbedding();
    }
    const preferences = getSearchPreferences();
    if (!preferences.recommendationSemanticEnabled) updateSearchPreferences({ ...preferences, recommendationSemanticEnabled: true });
    enqueueRecommendationTask('profile_embedding', 'semantic-profile-install:' + new Date().toISOString().slice(0, 13), {}, 5);
    enqueueRecommendationTask('job_embedding_batch', 'semantic-job-index:' + new Date().toISOString().slice(0, 13), {}, 5);
    return json({ ok: true, semantic: getRecommendationEmbeddingStatus() }, { status: 202 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Semantic search setup failed.' }, { status: 400 });
  }
};
