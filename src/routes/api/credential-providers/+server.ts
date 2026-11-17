import { json } from '@sveltejs/kit';
import { getCredentialProviderStatuses, listCredentialProviderLinks } from '#lib/server/credential-providers.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const [providers, links] = await Promise.all([
    getCredentialProviderStatuses(),
    Promise.resolve(listCredentialProviderLinks())
  ]);
  return json({ providers, links });
};
