// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { json } from '@sveltejs/kit';
import { recordException } from '#lib/server/diagnostics.js';
import type { RequestHandler } from './$types.js';

const rateLimits = new Map<number, { startedAt: number; count: number }>();
const MAX_PER_MINUTE = 12;

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const ownerId = locals.ownerId;
  const now = Date.now();
  let rateWindow = rateLimits.get(ownerId);
  if (!rateWindow || now - rateWindow.startedAt >= 60_000) {
    rateWindow = { startedAt: now, count: 0 };
    rateLimits.set(ownerId, rateWindow);
  }
  if (rateWindow.count >= MAX_PER_MINUTE) return json({ error: 'Diagnostic rate limit exceeded.' }, { status: 429 });
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > 24_000) return json({ error: 'Diagnostic payload is too large.' }, { status: 413 });

  let value: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return json({ error: 'Diagnostic payload is empty.' }, { status: 400 });
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 24_000) {
        await reader.cancel();
        return json({ error: 'Diagnostic payload is too large.' }, { status: 413 });
      }
      chunks.push(chunk.value);
    }
    value = JSON.parse(new TextDecoder().decode(Buffer.concat(chunks)));
  } catch {
    return json({ error: 'Invalid diagnostic payload.' }, { status: 400 });
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return json({ error: 'Invalid diagnostic payload.' }, { status: 400 });
  const payload = value as Record<string, unknown>;
  if (payload.event !== 'window.error' && payload.event !== 'window.unhandledrejection' && payload.event !== 'plugin.error' && payload.event !== 'client.load.error' && payload.event !== 'client.resource.error') {
    return json({ error: 'Unsupported diagnostic event.' }, { status: 400 });
  }
  const name = typeof payload.name === 'string' ? payload.name.slice(0, 100) : 'ClientError';
  const message = typeof payload.message === 'string' ? payload.message.slice(0, 1800) : 'Unhandled client-side exception.';
  const stack = typeof payload.stack === 'string' ? payload.stack.slice(0, 12_000) : null;
  rateWindow.count += 1;
  const sourceCandidate = typeof payload.source === 'string' ? payload.source : '';
  const source = ['plugin', 'sveltekit', 'window'].includes(sourceCandidate)
    ? sourceCandidate
    : payload.event === 'plugin.error' ? 'plugin' : payload.event === 'client.load.error' ? 'sveltekit' : 'window';
  const status = typeof payload.status === 'number' && Number.isInteger(payload.status) && payload.status >= 400 && payload.status <= 599
    ? payload.status
    : null;
  const entry = recordException({ name, message, stack }, {
    scope: payload.event === 'plugin.error' ? 'plugins' : 'client',
    level: 'error',
    event: payload.event,
    requestId: locals.requestId,
    details: {
      source,
      ...(status !== null ? { status } : {}),
      ...(typeof payload.kind === 'string' && ['app', 'framework', 'validation', 'unknown'].includes(payload.kind)
        ? { errorKind: payload.kind }
        : {}),
      ...(typeof payload.resourceType === 'string' && ['script', 'link', 'img', 'iframe', 'audio', 'video', 'other'].includes(payload.resourceType)
        ? { resourceType: payload.resourceType }
        : {})
    }
  });
  return json({ ok: true, id: entry.id }, { headers: { 'cache-control': 'no-store' } });
};
