import { error, redirect } from '@sveltejs/kit';
import { getCareerDetail } from '#lib/server/career-discovery.js';
import { getNationalLaborMarketData } from '#lib/server/labor-market.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals, params }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  await getNationalLaborMarketData();
  const career = getCareerDetail(params.soc);
  if (!career) throw error(404, 'Career not found.');
  return { career };
};
