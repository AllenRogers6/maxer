import { json } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ cookies }) => {
  const token = randomBytes(32).toString('base64url');
  cookies.set('maxer_guest', token, {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.COOKIE_SECURE === 'true',
    maxAge: 2 * 60 * 60
  });
  return json({ ok: true, guest: true });
};
