import { redirect } from '@sveltejs/kit';
import { listApplications } from '#lib/server/jobs.js';
import { getApplicationBrowserAssistanceState } from '#lib/server/browser-assistance.js';
import { listConnectedAccounts } from '#lib/server/connected-accounts.js';
import { getApplicationPermissionDefaults, listApplicationAdapters, listApplicationSessions } from '#lib/server/application-automation.js';
import { detectApplicationPlatform } from '#lib/application-platforms.js';
import { APPLICATION_ADAPTER_IDS } from '#lib/application-adapters.js';
import { getApplicationSubmissionStatistics, recoverInterruptedApplicationSubmissions } from '#lib/server/application-submissions.js';
import { getApplicationWorkflowPreferences } from '#lib/server/application-workflow-preferences.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  recoverInterruptedApplicationSubmissions();
  const applications = listApplications().map((item) => {
    const browser = getApplicationBrowserAssistanceState(item.id);
    const url = browser.url ?? item.browserApplicationUrl ?? item.postingUrl;
    const provider = browser.provider ?? detectApplicationPlatform(url).id;
    return {
      id: item.id, title: item.title, employerName: item.employerName,
      status: item.status, url, provider,
      browserAssistanceSupported: browser.supported && APPLICATION_ADAPTER_IDS.includes(provider as (typeof APPLICATION_ADAPTER_IDS)[number])
    };
  });
  return {
    applications,
    accounts: listConnectedAccounts(),
    adapters: listApplicationAdapters(),
    applicationPermissionDefaults: getApplicationPermissionDefaults(),
    sessions: listApplicationSessions(),
    submissionStatistics: getApplicationSubmissionStatistics(),
    workflowPreferences: getApplicationWorkflowPreferences()
  };
};
