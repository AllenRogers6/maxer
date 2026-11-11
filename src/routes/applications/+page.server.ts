import { redirect } from '@sveltejs/kit';
import { listApplications } from '#lib/server/jobs.js';
import { getApplicationBrowserAssistanceState } from '#lib/server/browser-assistance.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { detectApplicationPlatform } from '#lib/application-platforms.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const applications = listApplications().map((application) => {
    const browser = getApplicationBrowserAssistanceState(application.id);
    return { ...application, browserAssistanceSupported: browser.supported, browserAssistanceActive: browser.session !== null, browserApplicationUrl: browser.url ?? application.browserApplicationUrl, applicationPlatform: detectApplicationPlatform(application.browserApplicationUrl ?? application.postingUrl).label };
  });
  return { applications, hasConfirmedResumeProfile: getConfirmedResumeProfile() !== null };
};
