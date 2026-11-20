import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addManualJob, updateDisposition } from '#lib/server/jobs.js';
import { trackAnalyticsEvent } from '#lib/server/analytics.js';
import { authenticateBrowserExtension } from '#lib/server/browser-extension-connections.js';
import { getDatabase } from '#lib/server/db/index.js';
import { isSafeJobUrl } from '#lib/server/sources.js';
import { readBoundedRequestText } from '#lib/server/external-import-auth.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  jobs: z.array(z.object({
    url: z.string().trim().url().max(2048),
    title: z.string().trim().min(1).max(500),
    employerName: z.string().trim().min(1).max(200),
    locationText: z.string().trim().max(500).nullable().optional(),
    descriptionText: z.string().max(40000).nullable().optional()
  }).strict()).min(1).max(50)
}).strict();

export const POST: RequestHandler = async ({ request }) => {
  const connection = authenticateBrowserExtension(request);
  if (!connection) return json({ error: 'Invalid or revoked Maxer extension connection.' }, { status: 401 });
  if (!connection.permissions.includes('jobs:write')) return json({ error: 'This connection does not have permission to save jobs.' }, { status: 403 });
  let body: unknown;
  try {
    body = JSON.parse(await readBoundedRequestText(request, 2 * 1024 * 1024));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid request body.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success || parsed.data?.jobs.some((job) => !isSafeJobUrl(job.url))) {
    return json({ error: 'Provide 1–50 jobs with valid HTTPS posting URLs.' }, { status: 400 });
  }

  const results: Array<{ url: string; imported: boolean; id?: string; error?: string }> = [];
  for (const item of parsed.data.jobs) {
    try {
      const job = addManualJob({
        title: item.title,
        employerName: item.employerName,
        locationText: item.locationText ?? '',
        url: item.url,
        descriptionText: item.descriptionText ?? undefined
      });
      const existingDisposition = getDatabase().sqlite.prepare(
        'SELECT state FROM job_dispositions WHERE job_posting_id = ?'
      ).get(job.id) as { state: string } | undefined;
      if (existingDisposition?.state !== 'applied') {
        if (existingDisposition?.state !== 'saved') trackAnalyticsEvent('job_saved', job.id, { origin: 'browser-extension-crawl' });
        updateDisposition(job.id, 'saved');
      }
      results.push({ url: item.url, imported: true, id: job.id });
    } catch (error) {
      results.push({
        url: item.url,
        imported: false,
        error: error instanceof Error ? error.message.slice(0, 180) : 'Unable to save job.'
      });
    }
  }
  const imported = results.filter((item) => item.imported).length;
  return json({ ok: imported > 0, imported, rejected: results.length - imported, results }, { status: imported > 0 ? 201 : 422 });
};
