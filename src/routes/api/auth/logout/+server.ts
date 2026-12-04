import { json } from '@sveltejs/kit';
import { lockVault } from '#lib/server/vault.js';
import { revokeSession, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import { getDataDirectory } from '#lib/server/db/index.js';
import { isGuestProfileToken } from '#lib/server/guest-profile.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ cookies }) => {
  if (isGuestProfileToken(getDataDirectory(), cookies.get('maxer_guest'))) {
    return json({ ok: false, error: 'Set a password to keep this profile. Temporary profiles are cleared when the computer restarts.' }, { status: 409 });
  }
  lockVault();
  const name = sessionCookieName();
  revokeSession(cookies.get(name));
  cookies.delete(name, { ...sessionCookieOptions(), maxAge: 0 });
  cookies.delete('maxer_guest', { path: '/', sameSite: 'strict', secure: process.env.COOKIE_SECURE === 'true', maxAge: 0 });
  return json({ ok: true });
};
