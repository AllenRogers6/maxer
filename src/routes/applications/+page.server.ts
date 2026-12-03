import { redirect } from '@sveltejs/kit';
import { listApplications, getSearchPreferences } from '#lib/server/jobs.js';
import { getApplicationBrowserAssistanceState } from '#lib/server/browser-assistance.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { detectApplicationPlatform } from '#lib/application-platforms.js';
import { getApplicationPlatformSupport } from '#lib/application-adapters.js';
import { listConnectedAccounts } from '#lib/server/connected-accounts.js';
import { getApplicationCapabilityStatus } from '#lib/server/application-automation.js';
import { isVaultUnlocked } from '#lib/server/vault.js';
import { getApplicationAutoApplyState } from '#lib/server/application-auto-apply.js';
import { getApplicationPreparationReview } from '#lib/server/application-preparation.js';
import { getApplicationWorkflowPreferences } from '#lib/server/application-workflow-preferences.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const applications = listApplications().map((application) => {
    const browser = getApplicationBrowserAssistanceState(application.id);
    const platform = detectApplicationPlatform(browser.url ?? application.browserApplicationUrl ?? application.postingUrl);
    const browserPermissions = {
      open: getApplicationCapabilityStatus(application.id, 'open'),
      autofill: getApplicationCapabilityStatus(application.id, 'autofill'),
      screening: getApplicationCapabilityStatus(application.id, 'screening'),
      attachDocuments: getApplicationCapabilityStatus(application.id, 'attach_documents'),
      submit: getApplicationCapabilityStatus(application.id, 'submit')
    };
    return { ...application, preparation: getApplicationPreparationReview(application.id), autoApplyState: getApplicationAutoApplyState(application.id), browserAssistanceSupported: browser.supported, browserAssistanceActive: Boolean(browser.session && !['interrupted','stopped'].includes(browser.session.status)), browserAssistanceHeadless: browser.session?.headless ?? false, browserApplicationUrl: browser.url ?? application.browserApplicationUrl, applicationPlatform: platform.label, browserProvider: browser.provider ?? platform.id, browserSupport: getApplicationPlatformSupport(browser.provider ?? (browser.supported || platform.id !== 'custom' ? platform.id : null)), browserPermissions };
  });
  return { applications, accounts: listConnectedAccounts(), vaultUnlocked: isVaultUnlocked(), hasConfirmedResumeProfile: getConfirmedResumeProfile() !== null, autoTailorApplications: getSearchPreferences().autoTailorApplications ?? false, browserHeadless: getSearchPreferences().browserHeadless ?? false, workflowPreferences: getApplicationWorkflowPreferences() };
};
