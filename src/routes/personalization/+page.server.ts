import { redirect } from '@sveltejs/kit';
import { listWorkspacePersonalizationProfiles } from '#lib/server/workspace-personalization.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals, setHeaders }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  setHeaders({ 'cache-control': 'private, no-store' });
  return { profiles: listWorkspacePersonalizationProfiles() };
};
