import { error } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { getSessionOwner, sessionCookieName } from '#lib/server/auth.js';
import { isAllowedLocalMutationOrigin } from '#lib/server/request-origin.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const handle: Handle = async ({ event, resolve }) => {
  const host = event.request.headers.get('host');
  if (!host) throw error(400, 'Invalid host.');

  let hostname = '';
  try {
    hostname = new URL('http://' + host).hostname;
  } catch {
    throw error(400, 'Invalid host.');
  }

  if (!LOCAL_HOSTS.has(hostname)) throw error(403, 'Maxer only accepts local connections.');

  if (!SAFE_METHODS.has(event.request.method)) {
    const origin = event.request.headers.get('origin');
    if (!isAllowedLocalMutationOrigin(origin, event.url.protocol, host)) {
      throw error(403, 'Cross-origin requests are not allowed.');
    }
  }

  event.locals.ownerId = getSessionOwner(event.cookies.get(sessionCookieName()));

  const response = await resolve(event);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('Referrer-Policy', 'same-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  response.headers.set('Cache-Control', 'no-store');
  return response;
};
