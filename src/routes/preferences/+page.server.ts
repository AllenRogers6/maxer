import { redirect } from '@sveltejs/kit';
import { getSearchPreferences } from '#lib/server/jobs.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { getSearchSchedule } from '#lib/server/scheduler.js';
import { getNotificationSettings, isEmailDeliveryConfigured } from '#lib/server/notifications.js';
import { listSearchPresets } from '#lib/server/search-presets.js';
import { getLocalAiOverview } from '#lib/server/local-ai.js';
import { getCurrencyRateStatus } from '#lib/server/exchange-rates.js';
import { getWorldBankCountryOptions } from '#lib/server/world-labor-market.js';
import { getSourceAccessDefaults } from '#lib/server/source-access.js';
import { getApplicationPermissionDefaults } from '#lib/server/application-automation.js';
import { getApplicationWorkflowPreferences } from '#lib/server/application-workflow-preferences.js';
import { automaticUpdatesAvailability, getDesktopSettings } from '#lib/server/desktop-settings.js';
import { isDatabaseEncrypted } from '#lib/server/db/index.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return {
    preferences: getSearchPreferences(),
    confirmedProfile: getConfirmedResumeProfile(),
    sourceAccessDefaults: getSourceAccessDefaults(),
    applicationPermissionDefaults: getApplicationPermissionDefaults(),
    workflowPreferences: getApplicationWorkflowPreferences(),
    currencyRateStatus: getCurrencyRateStatus(),
    marketCountries: await getWorldBankCountryOptions(),
    schedule: getSearchSchedule(),
    presets: listSearchPresets(),
    notificationSettings: getNotificationSettings(),
    emailDeliveryConfigured: isEmailDeliveryConfigured(),
    desktopSettings: getDesktopSettings(),
    automaticUpdatesAvailability: automaticUpdatesAvailability(),
    databaseEncrypted: isDatabaseEncrypted(),
    localAi: await getLocalAiOverview()
  };
};
