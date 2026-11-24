import { error } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { randomUUID } from 'node:crypto';
import { installProcessDiagnostics, recordDiagnostic, recordException } from '#lib/server/diagnostics.js';
import { getSessionOwner, sessionCookieName } from '#lib/server/auth.js';
import { isAllowedBrowserExtensionOrigin, isAllowedLocalMutationOrigin } from '#lib/server/request-origin.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

installProcessDiagnostics('web');

export const handle: Handle = async ({ event, resolve }) => {
  const requestId = randomUUID();
  const startedAt = performance.now();
  event.locals.requestId = requestId;
  const host = event.request.headers.get('host');
  if (!host) {
    recordDiagnostic({ scope: 'security', level: 'warn', event: 'http.request.missing_host', details: { method: event.request.method } });
    throw error(400, 'Invalid host.');
  }

  let hostname = '';
  try {
    hostname = new URL('http://' + host).hostname;
  } catch (exception) {
    recordException(exception, { scope: 'security', event: 'http.request.invalid_host', level: 'warn', requestId });
    throw error(400, 'Invalid host.');
  }

  if (!LOCAL_HOSTS.has(hostname)) {
    recordDiagnostic({ scope: 'security', level: 'warn', event: 'http.request.non_local_host', requestId, details: { method: event.request.method } });
    throw error(403, 'Maxer only accepts local connections.');
  }

  const extensionApi = event.url.pathname === '/api/extension' || event.url.pathname.startsWith('/api/extension/');
  const origin = event.request.headers.get('origin');
  const extensionOrigin = extensionApi && isAllowedBrowserExtensionOrigin(origin);

  if (event.request.method === 'OPTIONS' && extensionOrigin) {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin!,
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type',
        'Access-Control-Max-Age': '600',
        Vary: 'Origin'
      }
    });
  }

  if (!SAFE_METHODS.has(event.request.method)) {
    const extensionBearer = /^Bearer maxer_ext_[A-Za-z0-9_-]{43}$/.test(
      event.request.headers.get('authorization') ?? ''
    );
    if (!isAllowedLocalMutationOrigin(origin, event.url.protocol, host) &&
      !(extensionOrigin && extensionBearer)) {
      recordDiagnostic({
        scope: 'security',
        level: 'warn',
        event: 'http.request.cross_origin_mutation_blocked',
        requestId,
        traceId: requestId,
        details: { method: event.request.method }
      });
      throw error(403, 'Cross-origin requests are not allowed.');
    }
  }

  event.locals.ownerId = getSessionOwner(event.cookies.get(sessionCookieName()));

  const response = await resolve(event);
  const durationMs = performance.now() - startedAt;
  if (response.status >= 500) {
    recordDiagnostic({
      scope: 'http',
      level: 'error',
      event: 'http.request.server_error',
      message: 'The request returned an HTTP server error response.',
      requestId,
      traceId: requestId,
      durationMs,
      details: { method: event.request.method, status: response.status }
    });
  }
  if (durationMs >= 5000) {
    recordDiagnostic({
      scope: 'http',
      level: 'warn',
      event: 'http.request.slow',
      message: 'Request exceeded the slow-request threshold.',
      requestId,
      traceId: requestId,
      durationMs,
      details: { method: event.request.method, status: response.status }
    });
  }
  response.headers.set('X-Request-Id', requestId);
  if (extensionOrigin && origin) {
    response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.headers.append('Vary', 'Origin');
  }
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'same-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set('Cache-Control', 'no-store');
  return response;
};


export const handleError: HandleServerError = ({ error: thrown, event, kind }) => {
  const errorStatus = thrown && typeof thrown === 'object'
    ? (thrown as { status?: unknown }).status
    : undefined;
  const status = typeof errorStatus === 'number' && errorStatus >= 400 && errorStatus <= 599
    ? errorStatus
    : kind === 'unknown' ? 500 : 400;
  const safeMessage = kind !== 'unknown' && thrown && typeof thrown === 'object' &&
    typeof (thrown as { message?: unknown }).message === 'string'
    ? (thrown as { message: string }).message.slice(0, 300)
    : 'Maxer could not complete this request.';
  try {
    const diagnostic = recordException(thrown, {
      scope: 'server',
      event: 'sveltekit.unhandled_error',
      requestId: event.locals.requestId,
      traceId: event.locals.requestId,
      level: status >= 500 ? 'error' : 'warn',
      details: { status, kind, method: event.request.method }
    });
    return { message: safeMessage, diagnosticId: diagnostic.id };
  } catch {
    return { message: safeMessage };
  }
};
