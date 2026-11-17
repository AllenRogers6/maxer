import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { removeConnectedAccount, updateConnectedAccount } from '#lib/server/connected-accounts.js';
import { stopBrowserProfileSession } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  platformId: z.string().trim().min(1).max(64).optional(),
  displayName: z.string().trim().min(1).max(120).optional(),
  loginIdentifier: z.string().trim().max(320).nullable().optional(),
  status: z.enum(['not_connected', 'connected', 'needs_attention', 'disabled']).optional(),
  notes: z.string().trim().max(1000).nullable().optional()
}).strict().refine((value) => Object.keys(value).length > 0);

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'A valid account update is required.' }, { status: 400 });
  try {
    const account = updateConnectedAccount(params.id, parsed.data);
    if (!account) return json({ error: 'Account was not found.' }, { status: 404 });
    return json({ ok: true, account });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to update this account.' }, { status: 400 });
  }
};

export const DELETE: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    await stopBrowserProfileSession(params.id);
    if (!removeConnectedAccount(params.id)) return json({ error: 'Account was not found.' }, { status: 404 });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Account could not be deleted.' }, { status: 403 });
  }
};
