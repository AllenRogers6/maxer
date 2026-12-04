import { error } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { randomUUID } from 'node:crypto';
import { installProcessDiagnostics, recordDiagnostic, recordException } from '#lib/server/diagnostics.js';
import { createSession, getSessionOwner, ownerExists, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import { getDataDirectory } from '#lib/server/db/index.js';
import { clearGuestProfileMarker, isGuestProfileToken } from '#lib/server/guest-profile.js';
import { isAllowedBrowserExtensionOrigin, isAllowedLocalMutationOrigin } from '#lib/server/request-origin.js';
import { recoverPendingWorkspaceDeletion } from '#lib/server/data-management.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

installProcessDiagnostics('web');

let workspaceDeletionRecovered = false;
function ensureWorkspaceDeletionRecovered(): void {
  if (workspaceDeletionRecovered) return;
  recoverPendingWorkspaceDeletion();
  workspaceDeletionRecovered = true;
}

function reportServerException(
  exception: unknown,
  context: { event: string; requestId: string; method: string; details?: Record<string, unknown>; level?: 'error' | 'warn' }
): ReturnType<typeof recordException> {
  const diagnostic = recordException(exception, {
    scope: 'server',
    event: context.event,
    requestId: context.requestId,
    traceId: context.requestId,
    level: context.level ?? 'error',
    details: { method: context.method, ...context.details }
  });
  if (process.env.NODE_ENV !== 'production') {
    const output = [`[Maxer] ${context.event}: ${diagnostic.message}`];
    if (diagnostic.stack) output.push(diagnostic.stack);
    process.stderr.write(output.join('\n') + '\n');
  }
  return diagnostic;
}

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

  ensureWorkspaceDeletionRecovered();

  const extensionApi = event.url.pathname === '/api/extension' || event.url.pathname.startsWith('/api/extension/');
  const origin = event.request.headers.get('origin');
  const extensionOrigin = extensionApi && isAllowedBrowserExtensionOrigin(origin);

  if (event.request.method === 'OPTIONS' && extensionOrigin && origin) {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': origin,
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

  try {
    let ownerId = getSessionOwner(event.cookies.get(sessionCookieName()));
    const guestToken = event.cookies.get('maxer_guest');
    let guest = isGuestProfileToken(getDataDirectory(), guestToken);
    if (guest && ownerId === null && ownerExists()) {
      const renewedSession = createSession();
      event.cookies.set(sessionCookieName(), renewedSession, sessionCookieOptions());
      ownerId = getSessionOwner(renewedSession);
    }
    if (guest && ownerId === null) {
      clearGuestProfileMarker(getDataDirectory());
      guest = false;
    }
    if (!guest && guestToken) {
      event.cookies.delete('maxer_guest', {
        path: '/', sameSite: 'strict', secure: process.env.COOKIE_SECURE === 'true', maxAge: 0
      });
    }
    event.locals.ownerId = ownerId;
    event.locals.guest = guest && ownerId !== null;
  } catch (exception) {
    reportServerException(exception, {
      event: 'http.session_owner_resolution_failed',
      requestId,
      method: event.request.method
    });
    throw exception;
  }

  let response: Response;
  try {
    response = await resolve(event);
  } catch (exception) {
    reportServerException(exception, {
      event: 'http.request_handler_threw',
      requestId,
      method: event.request.method
    });
    throw exception;
  }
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
    const diagnostic = reportServerException(thrown, {
      event: 'sveltekit.unhandled_error',
      requestId: event.locals.requestId ?? randomUUID(),
      method: event.request.method,
      details: { status, kind },
      level: status >= 500 ? 'error' : 'warn'
    });
    return { message: safeMessage, diagnosticId: diagnostic.id };
  } catch {
    return { message: safeMessage };
  }
};
