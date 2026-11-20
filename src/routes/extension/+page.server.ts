import { redirect } from '@sveltejs/kit';
import { listBrowserExtensionConnections } from '#lib/server/browser-extension-connections.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return { connections: listBrowserExtensionConnections(locals.ownerId) };
};
