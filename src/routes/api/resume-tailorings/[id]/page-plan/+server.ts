import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { ResumeTailoringError, getResumeTailoring, getTailoringJob } from '#lib/server/resume-tailorings.js';
import { buildResumePagePlan } from '#lib/server/resume-page-optimization.js';

const requestSchema = z.object({
  targetPages: z.union([z.literal(1), z.literal(2)]),
  template: z.enum(['ats', 'modern', 'compact', 'executive'])
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a one-page or two-page target and a valid template.' }, { status: 400 });
  try {
    const tailoring = getResumeTailoring(params.id);
    if (tailoring.status !== 'draft') return json({ error: 'Save the resume as a draft before optimizing its length.' }, { status: 409 });
    const job = getTailoringJob(tailoring.jobId);
    const plan = buildResumePagePlan(tailoring.content, job.descriptionText ?? '', parsed.data.targetPages, parsed.data.template);
    return json({ plan });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: error instanceof Error ? error.message : 'Page optimization could not be completed.' }, { status: 500 });
  }
};
