import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { benchmarkRecommendationVectorStrategies } from '#lib/server/recommendation-embeddings.js';

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const benchmark = await benchmarkRecommendationVectorStrategies();
    return json({ benchmark }, { status: benchmark.ready ? 200 : 409 });
  } catch {
    return json({ error: 'The local vector benchmark could not be completed.' }, { status: 503 });
  }
};
