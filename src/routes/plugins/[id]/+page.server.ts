import { error, redirect } from '@sveltejs/kit';
import { listUserPlugins } from '#lib/server/plugins.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals, params, url }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const plugin = listUserPlugins().find((item) => item.id === params.id);
  if (!plugin || !plugin.enabled || !plugin.sourceCode.trim() ||
    !plugin.permissions.includes('ui.pages')) throw error(404, 'Plugin page not found.');
  const requestedPage = url.searchParams.get('page') ?? '';
  return {
    plugin: { id: plugin.id, name: plugin.name, version: plugin.version, description: plugin.description },
    requestedPage: /^[a-z0-9][a-z0-9-]{0,39}$/.test(requestedPage) ? requestedPage : ''
  };
};
