import { json } from '@sveltejs/kit';
import { addCareerLearningResource, listCareerLearningResources } from '#lib/server/career-learning.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const occupationCode = url.searchParams.get('occupationCode') ?? '';
  if (!/^\d{2}-\d{4}\.\d{2}$/.test(occupationCode)) return json({ error: 'A valid occupation profile is required.' }, { status: 400 });
  return json({ resources: listCareerLearningResources(locals.ownerId, occupationCode) }, { headers: { 'cache-control': 'no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > 8192) return json({ error: 'Resource request is too large.' }, { status: 413 });
  let raw: string;
  try { raw = await request.text(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  if (raw.length > 8192) return json({ error: 'Resource request is too large.' }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw) as unknown; } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  try {
    const resource = addCareerLearningResource(locals.ownerId, body);
    return json({ resource }, { status: 201, headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Resource could not be saved.' }, { status: 400 });
  }
};
