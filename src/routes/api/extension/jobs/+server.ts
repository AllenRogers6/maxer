import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addManualJob, updateDisposition } from '#lib/server/jobs.js';
import { trackAnalyticsEvent } from '#lib/server/analytics.js';
import { authenticateBrowserExtension } from '#lib/server/browser-extension-connections.js';
import { getDatabase } from '#lib/server/db/index.js';
import { isSafeJobUrl } from '#lib/server/sources.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  job: z.object({
    url: z.string().trim().url().max(2048),
    title: z.string().trim().min(1).max(500),
    employerName: z.string().trim().min(1).max(200),
    locationText: z.string().trim().max(500).nullable().optional(),
    descriptionText: z.string().max(40000).nullable().optional()
  }).strict()
}).strict();

export const POST: RequestHandler = async ({ request }) => {
  const connection = authenticateBrowserExtension(request);
  if (!connection) return json({ error: 'Invalid or revoked Maxer extension connection.' }, { status: 401 });
  if (!connection.permissions.includes('jobs:write')) return json({ error: 'This connection does not have permission to save jobs.' }, { status: 403 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid job data.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success || !isSafeJobUrl(parsed.data?.job.url ?? '')) {
    return json({ error: 'Provide a valid HTTPS job URL, title, and employer.' }, { status: 400 });
  }
  try {
    const job = addManualJob({
      title: parsed.data.job.title,
      employerName: parsed.data.job.employerName,
      locationText: parsed.data.job.locationText ?? '',
      url: parsed.data.job.url,
      descriptionText: parsed.data.job.descriptionText ?? undefined
    });
    const existingDisposition = getDatabase().sqlite.prepare(
      'SELECT state FROM job_dispositions WHERE job_posting_id = ?'
    ).get(job.id) as { state: string } | undefined;
    if (existingDisposition?.state !== 'applied') {
      if (existingDisposition?.state !== 'saved') trackAnalyticsEvent('job_saved', job.id, { origin: 'browser-extension' });
      updateDisposition(job.id, 'saved');
    }
    return json({ ok: true, job: { id: job.id, title: parsed.data.job.title, employerName: parsed.data.job.employerName, url: parsed.data.job.url } }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save this job.' }, { status: 422 });
  }
};
