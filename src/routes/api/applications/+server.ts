import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createApplication, listApplications } from '#lib/server/jobs.js';
import { trackAnalyticsEvent } from '#lib/server/analytics.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({ jobId: z.string().uuid() });

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ applications: listApplications() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'A valid job ID is required.' }, { status: 400 });
  try {
    const application = createApplication(parsed.data.jobId);
    if (!application.existing) trackAnalyticsEvent('job_application_created', parsed.data.jobId, { origin: 'job-tracker' });
    return json({ ok: true, ...application }, { status: application.existing ? 200 : 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Application could not be created.' }, { status: 409 });
  }
};
