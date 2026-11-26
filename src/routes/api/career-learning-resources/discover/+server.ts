import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { discoverCareerLearningResources, parseCareerResourceDiscoveryInput } from '#lib/server/career-resource-discovery.js';

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > 8192) {
    return json({ error: 'Resource discovery request is too large.' }, { status: 413 });
  }
  let body: unknown;
  try {
    const raw = await request.text();
    if (raw.length > 8192) return json({ error: 'Resource discovery request is too large.' }, { status: 413 });
    body = JSON.parse(raw) as unknown;
  } catch {
    return json({ error: 'Invalid resource discovery request.' }, { status: 400 });
  }
  try {
    parseCareerResourceDiscoveryInput(body);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Check your resource search options.' }, { status: 400 });
  }
  try {
    const result = await discoverCareerLearningResources(locals.ownerId, body);
    return json(result, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Career resource discovery failed.';
    const status = /limited to 8 searches/i.test(message) ? 429
      : /could not be found/i.test(message) ? 404
        : /not configured|not enabled|enable .* AI|invalid|could not be reached|returned HTTP/i.test(message) ? 503
          : 502;
    return json({ error: message }, { status });
  }
};
