import { json } from '@sveltejs/kit';
import { getCustomFeed, listCustomFeedHealthHistory } from '#lib/server/custom-feeds.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!getCustomFeed(params.id)) return json({ error: 'Custom feed was not found.' }, { status: 404 });

  const beforeValue = url.searchParams.get('before');
  const beforeId = beforeValue === null ? undefined : Number(beforeValue);
  if (beforeId !== undefined && (!Number.isSafeInteger(beforeId) || beforeId < 1)) {
    return json({ error: 'Invalid history cursor.' }, { status: 400 });
  }
  const limitValue = url.searchParams.get('limit');
  const limit = limitValue === null ? 20 : Number(limitValue);
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 50) {
    return json({ error: 'History limit must be between 1 and 50.' }, { status: 400 });
  }

  return json(listCustomFeedHealthHistory(params.id, limit, beforeId));
};
