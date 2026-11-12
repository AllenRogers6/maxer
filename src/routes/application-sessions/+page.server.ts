import { redirect } from '@sveltejs/kit';
import { listApplications } from '#lib/server/jobs.js';
import { listConnectedAccounts } from '#lib/server/connected-accounts.js';
import { listApplicationAdapters, listApplicationSessions } from '#lib/server/application-automation.js';
import { detectApplicationPlatform } from '#lib/application-platforms.js';
import { recoverInterruptedApplicationSubmissions } from '#lib/server/application-submissions.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  recoverInterruptedApplicationSubmissions();
  const applications = listApplications().map((item) => ({
    id: item.id, title: item.title, employerName: item.employerName,
    status: item.status, url: item.browserApplicationUrl ?? item.postingUrl,
    provider: detectApplicationPlatform(item.browserApplicationUrl ?? item.postingUrl).id
  }));
  return {
    applications,
    accounts: listConnectedAccounts(),
    adapters: listApplicationAdapters(),
    sessions: listApplicationSessions()
  };
};
