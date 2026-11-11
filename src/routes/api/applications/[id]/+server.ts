import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { updateApplication } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const preparationChecklistSchema = z.object({
  jobDetailsVerified: z.boolean(),
  applicationUrlVerified: z.boolean(),
  contactDetailsVerified: z.boolean(),
  resumeAccuracyVerified: z.boolean(),
  qualificationsVerified: z.boolean(),
  tailoredResumeReviewed: z.boolean(),
  coverLetterReviewedOrNotRequired: z.boolean(),
  attachmentsPrepared: z.boolean(),
  screeningAnswersVerified: z.boolean(),
  employerInstructionsReviewed: z.boolean()
}).strict();

const inputSchema = z.object({
  status: z.enum(['saved', 'preparing', 'ready', 'applied', 'assessment', 'interview_requested', 'interview_scheduled', 'offer', 'rejected', 'withdrawn', 'closed']).optional(),
  followUpAt: z.string().datetime().nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  preparationChecklist: preparationChecklistSchema.optional(),
  finalReview: z.literal(true).optional()
}).refine((value) => Object.keys(value).length > 0);

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid application update.' }, { status: 400 });

  const update: Parameters<typeof updateApplication>[1] = {};
  if (parsed.data.status !== undefined) update.status = parsed.data.status;
  if (parsed.data.followUpAt !== undefined) update.followUpAt = parsed.data.followUpAt;
  if (parsed.data.notes !== undefined) update.notes = parsed.data.notes;
  if (parsed.data.preparationChecklist !== undefined) update.preparationChecklist = parsed.data.preparationChecklist;
  if (parsed.data.finalReview !== undefined) update.finalReview = parsed.data.finalReview;

  try {
    if (!updateApplication(params.id, update)) return json({ error: 'Application was not found.' }, { status: 404 });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Application update was rejected.' }, { status: 409 });
  }
};
