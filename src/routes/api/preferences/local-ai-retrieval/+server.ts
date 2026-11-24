import { randomUUID } from 'node:crypto';
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { getDatabase } from '#lib/server/db/index.js';
import { enqueueRecommendationTask } from '#lib/server/recommendation-platform.js';

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    const body: unknown = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid retrieval preferences.' }, { status: 400 });
    const input = body as { embeddingDimensions?: unknown; rerankerEnabled?: unknown };
    if (input.embeddingDimensions !== undefined && input.embeddingDimensions !== 256 && input.embeddingDimensions !== 768) {
      return json({ error: 'Embedding dimensions must be 256 or 768.' }, { status: 400 });
    }
    if (input.rerankerEnabled !== undefined && typeof input.rerankerEnabled !== 'boolean') {
      return json({ error: 'Reranker setting must be true or false.' }, { status: 400 });
    }

    const client = getDatabase().sqlite;
    const current = client.prepare('SELECT recommendation_embedding_dimensions AS embeddingDimensions,recommendation_reranker_enabled AS rerankerEnabled FROM preferences WHERE id=1')
      .get() as { embeddingDimensions: number; rerankerEnabled: number } | undefined;
    if (!current) return json({ error: 'Workspace preferences are unavailable.' }, { status: 503 });
    const embeddingDimensions = input.embeddingDimensions === undefined ? (current.embeddingDimensions === 256 ? 256 : 768) : input.embeddingDimensions;
    const rerankerEnabled = input.rerankerEnabled === undefined ? Boolean(current.rerankerEnabled) : input.rerankerEnabled;
    const dimensionsChanged = embeddingDimensions !== current.embeddingDimensions;
    const now = new Date().toISOString();

    client.transaction(() => {
      client.prepare('UPDATE preferences SET recommendation_embedding_dimensions=?,recommendation_reranker_enabled=?,updated_at=? WHERE id=1')
        .run(embeddingDimensions, rerankerEnabled ? 1 : 0, now);
      if (dimensionsChanged) {
        client.prepare('DELETE FROM recommendation_cache').run();
      }
    })();

    if (dimensionsChanged) {
      enqueueRecommendationTask('job_embedding_batch', 'job-embedding-dimensions:' + embeddingDimensions + ':' + randomUUID(), {}, 4);
      enqueueRecommendationTask('profile_embedding', 'profile-embedding-dimensions:' + embeddingDimensions + ':' + randomUUID(), {}, 5);
    }

    return json({
      retrievalPreferences: { embeddingDimensions, rerankerEnabled },
      reindexQueued: dimensionsChanged
    });
  } catch {
    return json({ error: 'Local AI retrieval preferences could not be saved.' }, { status: 503 });
  }
};
