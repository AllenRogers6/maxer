import { redirect } from '@sveltejs/kit';
import { listApplications } from '#lib/server/jobs.js';
import { getApplicationBrowserAssistanceState } from '#lib/server/browser-assistance.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { detectApplicationPlatform } from '#lib/application-platforms.js';
import { listConnectedAccounts } from '#lib/server/connected-accounts.js';
import { listResumeDocuments } from '#lib/server/resumes.js';
import { isVaultUnlocked } from '#lib/server/vault.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const applications = listApplications().map((application) => {
    const browser = getApplicationBrowserAssistanceState(application.id);
    const platform = detectApplicationPlatform(application.browserApplicationUrl ?? application.postingUrl);
    return { ...application, browserAssistanceSupported: browser.supported, browserAssistanceActive: browser.session !== null, browserApplicationUrl: browser.url ?? application.browserApplicationUrl, applicationPlatform: platform.label, browserProvider: platform.id };
  });
  return { applications, accounts: listConnectedAccounts(), resumes: listResumeDocuments(), vaultUnlocked: isVaultUnlocked(), hasConfirmedResumeProfile: getConfirmedResumeProfile() !== null };
};
