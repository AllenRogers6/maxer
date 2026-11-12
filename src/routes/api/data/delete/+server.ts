import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { authenticate, sessionCookieName, sessionCookieOptions } from '#lib/server/auth.js';
import { deleteWorkspaceData } from '#lib/server/data-management.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  password: z.string().min(1).max(1024),
  confirmation: z.literal('DELETE')
});

export const POST: RequestHandler = async ({ locals, request, cookies }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter your current password and type DELETE to confirm.' }, { status: 400 });

  let authenticated = false;
  try {
    authenticated = await authenticate(parsed.data.password);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Password verification failed.' }, { status: 429 });
  }
  if (!authenticated) return json({ error: 'The current password is incorrect.' }, { status: 401 });

  try {
    const result = await deleteWorkspaceData();
    cookies.delete(sessionCookieName(), { ...sessionCookieOptions(), maxAge: 0 });
    return json({ ok: true, storageCompacted: result.storageCompacted });
  } catch {
    return json({ error: 'Workspace data could not be deleted.' }, { status: 500 });
  }
};
