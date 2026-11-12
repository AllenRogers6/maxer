import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addConnectedAccount, listConnectedAccounts } from '#lib/server/connected-accounts.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  platformId: z.string().trim().min(1).max(64),
  displayName: z.string().trim().min(1).max(120),
  loginIdentifier: z.string().trim().max(320).nullable().optional(),
  status: z.enum(['not_connected', 'connected', 'needs_attention', 'disabled']).default('not_connected'),
  notes: z.string().trim().max(1000).nullable().optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ accounts: listConnectedAccounts() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a supported platform and a valid account name, identifier, status, and notes.' }, { status: 400 });
  try {
    return json({ ok: true, account: addConnectedAccount(parsed.data) }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save this account.' }, { status: 400 });
  }
};
