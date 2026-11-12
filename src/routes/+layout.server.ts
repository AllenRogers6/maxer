import { getNotificationSettings } from '#lib/server/notifications.js';
import type { LayoutServerLoad } from './$types.js';

export const load: LayoutServerLoad = ({ locals }) => ({
  authenticated: locals.ownerId !== null,
  browserNotificationsEnabled: locals.ownerId !== null && getNotificationSettings().browserEnabled
});
