import { redirect } from '@sveltejs/kit';
import { listNetworkingContacts } from '#lib/server/networking.js';
import { listApplications } from '#lib/server/jobs.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const applications = listApplications().map(({ id, title, employerName, status }) => ({
    id,
    label: title + ' · ' + employerName,
    status
  })).slice(0, 100);
  return { contacts: listNetworkingContacts(locals.ownerId), applications };
};
