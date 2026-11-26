import { json } from '@sveltejs/kit';
import { lockVault } from '#lib/server/vault.js';
import { revokeSession, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ cookies }) => {
  lockVault();
  const name = sessionCookieName();
  revokeSession(cookies.get(name));
  cookies.delete(name, { ...sessionCookieOptions(), maxAge: 0 });
  cookies.delete('maxer_guest', { path: '/', sameSite: 'strict', secure: process.env.COOKIE_SECURE === 'true', maxAge: 0 });
  return json({ ok: true });
};
