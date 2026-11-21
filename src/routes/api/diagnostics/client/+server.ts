import { json } from '@sveltejs/kit';
import { recordDiagnostic } from '#lib/server/diagnostics.js';
import type { RequestHandler } from './$types.js';

const rateLimits = new Map<number, { startedAt: number; count: number }>();
const MAX_PER_MINUTE = 12;

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const ownerId = locals.ownerId;
  const now = Date.now();
  let window = rateLimits.get(ownerId);
  if (!window || now - window.startedAt >= 60_000) {
    window = { startedAt: now, count: 0 };
    rateLimits.set(ownerId, window);
  }
  if (window.count >= MAX_PER_MINUTE) return json({ error: 'Diagnostic rate limit exceeded.' }, { status: 429 });
  const length = Number(request.headers.get('content-length') ?? 0);
  if (length > 24_000) return json({ error: 'Diagnostic payload is too large.' }, { status: 413 });

  let value: unknown;
  try {
    const body = await request.text();
    if (body.length > 24_000) return json({ error: 'Diagnostic payload is too large.' }, { status: 413 });
    value = JSON.parse(body);
  } catch {
    return json({ error: 'Invalid diagnostic payload.' }, { status: 400 });
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return json({ error: 'Invalid diagnostic payload.' }, { status: 400 });
  const payload = value as Record<string, unknown>;
  if (payload.event !== 'window.error' && payload.event !== 'window.unhandledrejection' && payload.event !== 'plugin.error' && payload.event !== 'client.load.error') {
    return json({ error: 'Unsupported diagnostic event.' }, { status: 400 });
  }
  const name = typeof payload.name === 'string' ? payload.name.slice(0, 100) : 'ClientError';
  const message = typeof payload.message === 'string' ? payload.message.slice(0, 1800) : 'Unhandled client-side exception.';
  const stack = typeof payload.stack === 'string' ? payload.stack.slice(0, 12_000) : null;
  window.count += 1;
  const source = typeof payload.source === 'string' && /^[a-zA-Z0-9_.:-]{1,80}$/.test(payload.source)
    ? payload.source
    : payload.event === 'plugin.error' ? 'plugin' : payload.event === 'client.load.error' ? 'sveltekit' : 'window';
  const status = typeof payload.status === 'number' && Number.isInteger(payload.status) && payload.status >= 400 && payload.status <= 599
    ? payload.status
    : null;
  const entry = recordDiagnostic({
    scope: payload.event === 'plugin.error' ? 'plugins' : 'client',
    level: 'error',
    event: payload.event,
    message: name + ': ' + message,
    stack,
    requestId: locals.requestId,
    details: { source, exceptionType: name, ...(status !== null ? { status } : {}) }
  });
  return json({ ok: true, id: entry.id }, { headers: { 'cache-control': 'no-store' } });
};
