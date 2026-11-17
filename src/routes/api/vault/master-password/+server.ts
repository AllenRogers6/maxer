import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { changeVaultMasterPassword } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ masterPassword: z.string().min(12).max(1024) }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Use a master password with at least 12 characters.' }, { status: 400 });
  try {
    await changeVaultMasterPassword(parsed.data.masterPassword);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Master password could not be changed.' }, { status: 400 });
  }
};
