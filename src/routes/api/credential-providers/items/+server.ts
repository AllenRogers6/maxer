import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { searchCredentialProviderItems } from '#lib/server/credential-providers.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  provider: z.enum(['keepassxc', 'bitwarden', '1password', 'protonpass']),
  query: z.string().trim().min(2).max(120),
  vaultName: z.string().trim().max(120).optional()
}).strict();

export const GET: RequestHandler = async ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const parsed = schema.safeParse({
    provider: url.searchParams.get('provider'),
    query: url.searchParams.get('query'),
    vaultName: url.searchParams.get('vaultName') ?? undefined
  });
  if (!parsed.success) return json({ error: 'Choose a provider and enter at least 2 search characters.' }, { status: 400 });
  try {
    const items = await searchCredentialProviderItems(parsed.data.provider, parsed.data.query, parsed.data.vaultName);
    return json({ items });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Password-manager search failed.' }, { status: 503 });
  }
};
