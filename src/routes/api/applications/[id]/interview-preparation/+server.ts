import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { saveInterviewPreparation } from '#lib/server/interview-preparation.js';

const roundSchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9-]{1,80}$/),
  name: z.string().trim().min(1).max(100),
  scheduledAt: z.string().datetime().nullable(),
  format: z.enum(['unspecified', 'phone', 'video', 'onsite', 'panel', 'technical', 'other']),
  locationOrLink: z.string().max(1000),
  interviewers: z.string().max(1000),
  notes: z.string().max(3000)
}).strict();

const storySchema = z.object({
  id: z.string().regex(/^[a-zA-Z0-9-]{1,80}$/),
  title: z.string().max(160),
  situation: z.string().max(3000),
  task: z.string().max(2000),
  action: z.string().max(4000),
  result: z.string().max(3000),
  relatedRequirement: z.string().max(240)
}).strict();

const checklistSchema = z.object({
  researchedEmployer: z.boolean(),
  reviewedJobDescription: z.boolean(),
  preparedExamples: z.boolean(),
  practicedAnswers: z.boolean(),
  preparedQuestions: z.boolean(),
  confirmedInterviewDetails: z.boolean(),
  testedTravelOrTechnology: z.boolean()
}).strict();

const inputSchema = z.object({
  rounds: z.array(roundSchema).max(8),
  answers: z.record(z.string().regex(/^[a-f0-9]{16}$/), z.object({
    answer: z.string().max(5000),
    practiced: z.boolean()
  }).strict()).refine((value) => Object.keys(value).length <= 24),
  questionsToAsk: z.array(z.string().trim().min(1).max(500)).max(12),
  starStories: z.array(storySchema).max(8),
  checklist: checklistSchema,
  notes: z.string().max(5000)
}).strict();

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Interview preparation data is invalid.' }, { status: 400 });

  try {
    const preparation = saveInterviewPreparation(params.id, parsed.data);
    return json({ preparation }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    const status = error instanceof Error && 'status' in error ? Number(error.status) : 409;
    return json({
      error: error instanceof Error ? error.message : 'Interview preparation could not be saved.'
    }, { status });
  }
};
