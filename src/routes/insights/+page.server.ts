import { redirect } from '@sveltejs/kit';
import { getAnalyticsSnapshot } from '#lib/server/analytics.js';
import type { PageServerLoad } from './$types.js';

export const load:PageServerLoad=({locals})=>{
  if(!locals.ownerId)throw redirect(303,'/');
  return {analytics:getAnalyticsSnapshot()};
};
