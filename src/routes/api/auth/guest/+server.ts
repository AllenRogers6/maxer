import { json } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { createOwner, createSession, ownerExists, revokeSession, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import { getDataDirectory } from '#lib/server/db/index.js';
import { hasTemporaryGuestProfile, writeGuestProfileMarker } from '#lib/server/guest-profile.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ cookies }) => {
  const directory = getDataDirectory();
  const initialized = ownerExists();
  if (initialized && !hasTemporaryGuestProfile(directory)) {
    return json({ error: 'A local account already exists. Sign in to that account instead.' }, { status: 409 });
  }

  const token = randomBytes(32).toString('base64url');
  try {
    writeGuestProfileMarker(directory, token);
    if (!initialized) await createOwner(randomBytes(48).toString('base64url'));
    revokeSession(cookies.get(sessionCookieName()));
    cookies.set('maxer_guest', token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: process.env.COOKIE_SECURE === 'true',
      maxAge: 5 * 365 * 24 * 60 * 60
    });
    cookies.set(sessionCookieName(), createSession(), sessionCookieOptions());
    return json({ ok: true, guest: true });
  } catch (error) {
    if (!initialized) {
      const { clearGuestProfileMarker } = await import('#lib/server/guest-profile.js');
      clearGuestProfileMarker(directory);
    }
    return json({ error: error instanceof Error ? error.message : 'Guest profile could not be started.' }, { status: 409 });
  }
};
