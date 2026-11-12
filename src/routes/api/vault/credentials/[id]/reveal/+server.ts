import { json } from '@sveltejs/kit';
import { revealVaultCredentialDetails } from '#lib/server/vault.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ ok: true, ...revealVaultCredentialDetails(params.id) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Credential could not be revealed.';
    return json({ error: message }, { status: message.includes('not found') ? 404 : 403 });
  }
};
