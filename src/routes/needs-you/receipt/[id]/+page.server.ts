import { error, redirect } from '@sveltejs/kit';
import { getApplicationReceipt } from '#lib/server/application-workflow.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals, params }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) throw error(404, 'Receipt not found.');
  const receipt = getApplicationReceipt(params.id);
  if (!receipt) throw error(404, 'Receipt not found.');
  return { receipt };
};
