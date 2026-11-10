import { json } from '@sveltejs/kit';
import { revokeSession, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ cookies }) => {
  const name = sessionCookieName();
  revokeSession(cookies.get(name));
  cookies.delete(name, { ...sessionCookieOptions(), maxAge: 0 });
  return json({ ok: true });
};
