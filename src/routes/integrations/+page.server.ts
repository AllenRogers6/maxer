import { redirect } from '@sveltejs/kit';
import { getCalendarFeedStatus, getMailboxIntegrationStatus } from '#lib/server/ecosystem-integrations.js';
import { listSources } from '#lib/server/jobs.js';
import { SOURCE_ADAPTERS } from '#lib/server/source-adapters.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const sources = listSources();
  return {
    mailboxes: getMailboxIntegrationStatus(),
    calendarFeed: getCalendarFeedStatus(locals.ownerId),
    providers: Object.values(SOURCE_ADAPTERS).map((adapter) => ({
      kind: adapter.kind,
      label: adapter.label,
      accessType: adapter.accessType,
      endpointHost: adapter.endpointHost,
      documentationUrl: adapter.documentationUrl,
      configured: sources.some((source) => source.kind === adapter.kind),
      enabled: sources.some((source) => source.kind === adapter.kind && source.enabled)
    })).toSorted((a, b) => a.label.localeCompare(b.label))
  };
};
