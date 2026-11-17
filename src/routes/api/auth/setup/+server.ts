import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createOwner, createSession, ownerExists, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({ password: z.string().min(12).max(1024) });

export const POST: RequestHandler = async ({ request, cookies }) => {
  if (ownerExists()) return json({ error: 'Maxer has already been initialized.' }, { status: 409 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Use a password with at least 12 characters.' }, { status: 400 });
  try {
    await createOwner(parsed.data.password);
    cookies.set(sessionCookieName(), createSession(), sessionCookieOptions());
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Setup failed.' }, { status: 409 });
  }
};
