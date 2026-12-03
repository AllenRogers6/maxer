import { redirect } from '@sveltejs/kit';
import { listUserPlugins } from '#lib/server/plugins.js';
import { listCategories } from '#lib/server/categories.js';
import { PLUGIN_STARTERS } from '#lib/plugins/starter-catalog.js';
import type { PageServerLoad } from './$types.js';
export const load:PageServerLoad=({locals})=>{
  if(!locals.ownerId)throw redirect(303,'/');
  return {plugins:listUserPlugins(),categories:listCategories(),starters:PLUGIN_STARTERS};
};
