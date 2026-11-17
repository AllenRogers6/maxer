import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { saveVaultCredential } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  accountId: z.string().min(1).max(64),
  username: z.string().trim().max(320).optional(),
  password: z.string().min(1).max(2048)
}).strict();

export const POST: RequestHandler = ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return request.json().then((body: unknown) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) return json({ error: 'Select an account and enter a password of up to 2048 characters.' }, { status: 400 });
    try {
      return json({ ok: true, credential: saveVaultCredential(parsed.data.accountId, parsed.data.password, parsed.data.username) });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Credential could not be saved.' }, { status: 400 });
    }
  }).catch(() => json({ error: 'Invalid request body.' }, { status: 400 }));
};
