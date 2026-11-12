import { json } from '@sveltejs/kit';
import { deleteVaultCredential, updateVaultCredential } from '#lib/server/vault.js';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  username: z.string().trim().max(320).optional(),
  password: z.string().min(1).max(2048)
}).strict();

export const PATCH: RequestHandler = ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return request.json().then((body: unknown) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) return json({ error: 'Select an account and enter a valid password.' }, { status: 400 });
    try {
      const credential = updateVaultCredential(params.id, parsed.data.password, parsed.data.username);
      return json({ ok: true, credential });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'Credential could not be updated.' }, { status: 400 });
    }
  }).catch(() => json({ error: 'Invalid request body.' }, { status: 400 }));
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    if (!deleteVaultCredential(params.id)) return json({ error: 'Credential was not found.' }, { status: 404 });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Credential could not be deleted.' }, { status: 403 });
  }
};
