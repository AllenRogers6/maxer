import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { authenticateBrowserExtension } from '#lib/server/browser-extension-connections.js';
import { createApplication, updateApplication, updateDisposition } from '#lib/server/jobs.js';
import { trackAnalyticsEvent } from '#lib/server/analytics.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ request, params }) => {
  const connection = authenticateBrowserExtension(request);
  if (!connection) return json({ error: 'Invalid or revoked Maxer extension connection.' }, { status: 401 });
  if (!connection.permissions.includes('applications:write')) return json({ error: 'This connection does not have permission to record applications.' }, { status: 403 });
  if (!z.string().uuid().safeParse(params.id).success) return json({ error: 'Invalid job ID.' }, { status: 400 });
  try {
    const application = createApplication(params.id);
    updateApplication(application.id, {
      status: 'applied',
      notes: 'Marked as applied from the Maxer browser extension.'
    });
    if (!updateDisposition(params.id, 'applied')) return json({ error: 'The job could not be marked as applied.' }, { status: 404 });
    if (!application.existing) trackAnalyticsEvent('job_application_created', params.id, { origin: 'browser-extension' });
    return json({ ok: true, applicationId: application.id, existing: application.existing });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The application could not be recorded.' }, { status: 409 });
  }
};
