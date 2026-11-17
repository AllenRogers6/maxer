import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addManualJob } from '#lib/server/jobs.js';
import { isSafeJobUrl } from '#lib/server/sources.js';
import { hasValidBearerToken, readBoundedRequestText } from '#lib/server/external-import-auth.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  jobs: z.array(z.object({
    url: z.string().trim().url().max(2048),
    title: z.string().trim().min(1).max(500),
    employerName: z.string().trim().max(200).default('Unknown employer'),
    locationText: z.string().trim().max(500).nullable().optional(),
    descriptionText: z.string().max(40000).nullable().optional()
  }).strict()).min(1).max(50)
}).strict();

export const POST: RequestHandler = async ({ request }) => {
  const token = process.env.MAXER_EXTERNAL_JOB_IMPORT_TOKEN;
  if (!token) return json({ error: 'External job imports are not configured.' }, { status: 503 });
  if (!hasValidBearerToken(request.headers.get('authorization'), token)) {
    return json({ error: 'Invalid import token.' }, { status: 401 });
  }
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
  for (const job of parsed.data.jobs) {
    try {
      const saved = addManualJob({
        title: job.title,
        employerName: job.employerName || 'Unknown employer',
        locationText: job.locationText ?? '',
        url: job.url,
        descriptionText: job.descriptionText ?? undefined
      });
      results.push({ url: job.url, imported: true, id: saved.id });
    } catch (error) {
      results.push({
        url: job.url,
        imported: false,
        error: error instanceof Error ? error.message.slice(0, 180) : 'Unable to save job.'
      });
    }
  }
  const imported = results.filter((item) => item.imported).length;
  return json({ ok: imported > 0, imported, rejected: results.length - imported, results }, { status: imported > 0 ? 201 : 422 });
};
