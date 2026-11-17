import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addManualJob } from '#lib/server/jobs.js';
import { listFederatedJobs } from '#lib/server/cluster-federation.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  title: z.string().trim().min(1).max(250),
  employerName: z.string().trim().min(1).max(200),
  locationText: z.string().trim().max(250).default(''),
  url: z.string().url().max(2048),
  descriptionText: z.string().max(30000).optional()
});

export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ jobs: await listFederatedJobs(50) });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Complete the job title, employer, and HTTPS posting URL.' }, { status: 400 });

  try {
    const result = addManualJob(parsed.data);
    return json({ ok: true, ...result }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save job.' }, { status: 400 });
  }
};
