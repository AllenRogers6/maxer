import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { saveCredentialProviderLink } from '#lib/server/credential-providers.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  accountId: z.string().min(1).max(64),
  provider: z.enum(['keepassxc', 'bitwarden', '1password', 'protonpass']),
  itemRef: z.string().trim().min(1).max(4096),
  itemTitle: z.string().trim().min(1).max(256),
  vaultName: z.string().trim().max(120).nullable().optional(),
  itemUrl: z.string().trim().url().max(2048)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Select a saved account, password-manager login, and supported HTTPS application URL.' }, { status: 400 });
  try {
    return json({ ok: true, link: saveCredentialProviderLink({ ...parsed.data, vaultName: parsed.data.vaultName ?? null }) }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Password-manager login could not be linked.' }, { status: 400 });
  }
};
