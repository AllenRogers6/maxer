import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { createResumeTailoring, listResumeTailoringLibraryItems, ResumeTailoringError } from '#lib/server/resume-tailorings.js';

const inputSchema = z.object({
  jobId: z.uuid(),
  intensity: z.enum(['standard', 'extreme']).default('standard'),
  template: z.enum(['ats', 'modern', 'compact', 'executive']).optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ tailorings: listResumeTailoringLibraryItems() }, { headers: { 'cache-control': 'private, no-store' } });
  } catch {
    return json({ error: 'Saved resume tailorings could not be read.' }, { status: 500 });
  }
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid tailoring request.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a valid job ID and supported tailoring settings.' }, { status: 400 });
  try {
    const tailoring = createResumeTailoring(
      parsed.data.jobId,
      parsed.data.intensity,
      'draft',
      parsed.data.template ?? 'modern'
    );
    return json({ tailoring }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume tailoring could not be generated.' }, { status: 500 });
  }
};
