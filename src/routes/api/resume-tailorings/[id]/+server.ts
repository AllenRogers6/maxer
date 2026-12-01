import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { resumeContentFields } from '#lib/server/resume-content-schema.js';
import type { RequestHandler } from './$types.js';
import { getResumeTailoring, ResumeTailoringError, updateResumeTailoring } from '#lib/server/resume-tailorings.js';

const contentSchema = z.object({
  fullName: z.string().trim().min(1).max(90),
  email: z.string().trim().max(254).refine((value) => value === '' || z.email().safeParse(value).success),
  targetTitle: z.string().trim().min(1).max(250),
  targetEmployer: z.string().trim().min(1).max(200),
  ...resumeContentFields
}).strict();

const updateSchema = z.object({
  content: contentSchema,
  status: z.enum(['draft', 'confirmed']),
  expectedVersion: z.number().int().positive(),
  reviewed: z.boolean().optional(),
  changeNote: z.string().trim().max(200).optional()
}).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ tailoring: getResumeTailoring(params.id) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Tailored resume could not be read.' }, { status: 500 });
  }
};

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Correct the tailored resume fields before saving.' }, { status: 400 });
  if (parsed.data.status === 'confirmed' && parsed.data.reviewed !== true) {
    return json({ error: 'Review the final tailored resume and explicitly confirm it before saving.' }, { status: 400 });
  }
  try {
    return json({ tailoring: updateResumeTailoring(params.id, parsed.data.content, parsed.data.status, parsed.data.expectedVersion, parsed.data.changeNote) });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Tailored resume could not be saved.' }, { status: 500 });
  }
};
