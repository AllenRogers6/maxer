import { redirect } from '@sveltejs/kit';
import { ownerExists } from '#lib/server/auth.js';
import { discoverLocalAiFiles } from '#lib/server/local-ai.js';
import { automaticUpdatesAvailability } from '#lib/server/desktop-settings.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (locals.ownerId || ownerExists()) throw redirect(303, '/');
  return { discoveredFiles: discoverLocalAiFiles(), automaticUpdatesAvailability: automaticUpdatesAvailability() };
};
