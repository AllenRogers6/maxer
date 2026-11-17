import { json } from '@sveltejs/kit';
import { lockVault } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  await lockVault();
  return json({ ok: true });
};
