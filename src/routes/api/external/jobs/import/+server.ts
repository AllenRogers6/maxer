import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addManualJob } from '#lib/server/jobs.js';
import { isSafeJobUrl } from '#lib/server/sources.js';
import { hasValidBearerToken, readBoundedRequestText } from '#lib/server/external-import-auth.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  url: z.string().trim().url().max(2048),
  title: z.string().trim().min(1).max(500),
  employerName: z.string().trim().max(200).default('Unknown employer'),
  locationText: z.string().trim().max(500).nullable().optional(),
  descriptionText: z.string().max(40000).nullable().optional()
}).strict();

export const POST: RequestHandler = async ({ request }) => {
  const token = process.env.MAXER_EXTERNAL_JOB_IMPORT_TOKEN;
  if (!token) return json({ error: 'External job imports are not configured.' }, { status: 503 });
  if (!hasValidBearerToken(request.headers.get('authorization'), token)) {
    return json({ error: 'Invalid import token.' }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(await readBoundedRequestText(request, 64 * 1024));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Invalid request body.' }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success || !isSafeJobUrl(parsed.data?.url ?? '')) {
    return json({ error: 'Provide a valid HTTPS job page, title, and employer.' }, { status: 400 });
  }
  try {
    const job = addManualJob({
      title: parsed.data.title,
      employerName: parsed.data.employerName || 'Unknown employer',
      locationText: parsed.data.locationText ?? '',
      url: parsed.data.url,
      descriptionText: parsed.data.descriptionText ?? undefined
    });
    return json({ ok: true, id: job.id }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save this job.' }, { status: 422 });
  }
};
