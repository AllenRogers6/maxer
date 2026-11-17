import { redirect } from '@sveltejs/kit';
import { listConnectedAccounts } from '#lib/server/connected-accounts.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { accounts: listConnectedAccounts() };
};
