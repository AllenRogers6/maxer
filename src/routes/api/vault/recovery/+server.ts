import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { unlockVaultWithRecovery } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ recoveryKey: z.string().min(1).max(128) }).strict();

export const POST: RequestHandler = ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return request.json().then((body: unknown) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) return json({ error: 'Recovery key is required.' }, { status: 400 });
    try {
      if (!unlockVaultWithRecovery(parsed.data.recoveryKey)) return json({ error: 'Recovery key is incorrect.' }, { status: 401 });
      return json({ ok: true });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Vault recovery failed.' }, { status: 429 });
    }
  }).catch(() => json({ error: 'Invalid request body.' }, { status: 400 }));
};
