import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { authenticate, createSession, revokeSession, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({ password: z.string().min(1).max(1024) });

export const POST: RequestHandler = async ({ request, cookies }) => {
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Password is required.' }, { status: 400 });
  try {
    if (!(await authenticate(parsed.data.password))) return json({ error: 'Incorrect password.' }, { status: 401 });
    const name = sessionCookieName();
    revokeSession(cookies.get(name));
    cookies.set(name, createSession(), sessionCookieOptions());
    cookies.delete('maxer_guest', { path: '/', sameSite: 'strict', secure: process.env.COOKIE_SECURE === 'true', maxAge: 0 });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Login failed.' }, { status: 429 });
  }
};
