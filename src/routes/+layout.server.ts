import { redirect } from '@sveltejs/kit';
import { getNotificationSettings } from '#lib/server/notifications.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { getSearchPreferences, listSources } from '#lib/server/jobs.js';
import { isOnboardingComplete } from '#lib/server/onboarding.js';
import { ownerExists } from '#lib/server/auth.js';
import { isLocalAiSetupPending } from '#lib/server/local-ai.js';
import { listEnabledCodePlugins } from '#lib/server/plugins.js';
import type { LayoutServerLoad } from './$types.js';

export const load: LayoutServerLoad = ({ locals, url }) => {
  const authenticated = locals.ownerId !== null;
  const claimingGuest = Boolean(locals.guest && url.pathname === '/' && url.searchParams.get('setup') === 'account');
  if (!authenticated && !locals.guest && !ownerExists() && url.pathname === '/' && url.searchParams.get('setup') !== 'account') throw redirect(303, '/welcome');
  const onboardingComplete = authenticated ? isOnboardingComplete() : false;
  if (authenticated && !onboardingComplete && !claimingGuest && url.pathname !== '/onboarding' && !url.pathname.startsWith('/api/')) {
    throw redirect(303, '/onboarding');
  }
  if (authenticated && onboardingComplete && url.pathname === '/onboarding' && url.searchParams.get('edit') !== '1') {
    throw redirect(303, '/');
  }

  const preferences = authenticated ? getSearchPreferences() : null;
  return {
    authenticated,
    guest: Boolean(locals.guest),
    onboardingComplete,
    sessionIdleTimeoutMinutes: locals.guest ? 0 : preferences?.sessionIdleTimeoutMinutes ?? 30,
    plugins: authenticated && onboardingComplete ? listEnabledCodePlugins() : [],
    browserNotificationsEnabled: authenticated && onboardingComplete && getNotificationSettings().browserEnabled,
    localAiSetupPending: authenticated && onboardingComplete && isLocalAiSetupPending(),
    onboarding: authenticated ? {
      resumeReady: getConfirmedResumeProfile() !== null,
      preferencesReady: Boolean(preferences && (
        preferences.postalCode ||
        preferences.minimumPayCents !== null ||
        preferences.searchQuery.trim() ||
        preferences.targetTitles.length ||
        preferences.requiredKeywords.length ||
        preferences.preferredKeywords.length
      )),
      sourcesReady: onboardingComplete && listSources().some((source) => source.enabled)
    } : null
  };
};
