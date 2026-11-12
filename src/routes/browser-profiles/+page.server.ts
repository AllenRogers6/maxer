import { redirect } from '@sveltejs/kit';
import { listBrowserProfiles } from '#lib/server/browser-profiles.js';
import { isVaultUnlocked } from '#lib/server/vault.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { profiles: listBrowserProfiles(), vaultUnlocked: isVaultUnlocked() };
};
