import { redirect } from '@sveltejs/kit';
import { getSearchPreferences } from '#lib/server/jobs.js';
import { isOnboardingComplete } from '#lib/server/onboarding.js';
import { getConfirmedResumeProfile, listResumeDocuments } from '#lib/server/resumes.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  if (isOnboardingComplete()) throw redirect(303, '/');
  return {
    profile: getConfirmedResumeProfile(),
    resumes: listResumeDocuments(),
    preferences: getSearchPreferences()
  };
};
