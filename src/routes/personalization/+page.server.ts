import { redirect } from '@sveltejs/kit';
import { listWorkspacePersonalizationProfiles } from '#lib/server/workspace-personalization.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { profiles: listWorkspacePersonalizationProfiles() };
};
