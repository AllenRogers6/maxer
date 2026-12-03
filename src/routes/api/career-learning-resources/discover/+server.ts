// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { discoverCareerLearningResources, parseCareerResourceDiscoveryInput } from '#lib/server/career-resource-discovery.js';

async function readBoundedRequestBody(request: Request, limit: number): Promise<string> {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let body = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new RangeError('Resource discovery request is too large.');
      }
      body += decoder.decode(value, { stream: true });
    }
    return body + decoder.decode();
  } finally {
    reader.releaseLock();
  }
}

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const declaredLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > 8192) {
    return json({ error: 'Resource discovery request is too large.' }, { status: 413 });
  }
  let body: unknown;
  try {
    body = JSON.parse(await readBoundedRequestBody(request, 8192)) as unknown;
  } catch (error) {
    if (error instanceof RangeError) return json({ error: error.message }, { status: 413 });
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
