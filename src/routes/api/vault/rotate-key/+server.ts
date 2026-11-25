import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { rotateVaultDataKey } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  masterPassword: z.string().min(12).max(1024),
  recoveryKey: z.string().regex(/^[A-Za-z0-9_-]{43}$/)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter the current master password and recovery key.' }, { status: 400 });
  try {
    await rotateVaultDataKey(parsed.data.masterPassword, parsed.data.recoveryKey);
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Vault encryption key could not be rotated.' }, { status: 400 });
  }
};
