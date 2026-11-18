import { getNotificationSettings } from '#lib/server/notifications.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { getSearchPreferences, listSources } from '#lib/server/jobs.js';
import { isLocalAiSetupPending } from '#lib/server/local-ai.js';
import { listEnabledCodePlugins } from '#lib/server/plugins.js';
import type { LayoutServerLoad } from './$types.js';

export const load: LayoutServerLoad = ({ locals }) => {
  const authenticated = locals.ownerId !== null;
  const preferences = authenticated ? getSearchPreferences() : null;
  return {
    authenticated,
    plugins: authenticated ? listEnabledCodePlugins() : [],
    browserNotificationsEnabled: authenticated && getNotificationSettings().browserEnabled,
    localAiSetupPending: authenticated && isLocalAiSetupPending(),
    onboarding: authenticated ? {
      resumeReady: getConfirmedResumeProfile() !== null,
      preferencesReady: Boolean(
        preferences!.postalCode ||
        preferences!.minimumPayCents !== null ||
        preferences!.searchQuery.trim() ||
        preferences!.targetTitles.length ||
        preferences!.requiredKeywords.length ||
        preferences!.preferredKeywords.length
      ),
      sourcesReady: listSources().some((source) => source.enabled)
    } : null
  };
};
