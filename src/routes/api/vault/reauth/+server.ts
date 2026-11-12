import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { reauthenticateVault } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ masterPassword: z.string().min(1).max(1024) }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Master password is required.' }, { status: 400 });
  try {
    if (!(await reauthenticateVault(parsed.data.masterPassword))) return json({ error: 'Master password is incorrect.' }, { status: 401 });
    return json({ ok: true, expiresInSeconds: 60 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Re-authentication failed.' }, { status: 429 });
  }
};
