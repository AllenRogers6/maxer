import { json } from '@sveltejs/kit';
import { setCareerRecommendationHidden } from '#lib/server/career-learning.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > 8192) return json({ error: 'Preference request is too large.' }, { status: 413 });
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return json({ error: 'Preference request is too large.' }, { status: 413 });
    body = JSON.parse(raw) as unknown;
  } catch {
    return json({ error: 'Invalid preference request.' }, { status: 400 });
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid preference request.' }, { status: 400 });
  const value = body as Record<string, unknown>;
  if (typeof value.occupationCode !== 'string' || typeof value.resourceUrl !== 'string' || typeof value.hidden !== 'boolean') {
    return json({ error: 'Occupation, resource URL, and hidden state are required.' }, { status: 400 });
  }
  try {
    const hidden = setCareerRecommendationHidden(locals.ownerId, value.occupationCode, value.resourceUrl, value.hidden);
    return json({ hidden }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Preference could not be saved.' }, { status: 400 });
  }
};
