import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { CAREER_PLAN_TASK_IDS, CAREER_TASK_RATINGS } from '#lib/career-workspace.js';
import { listCareerWorkspaces, saveCareerToWorkspace, updateCareerWorkspace } from '#lib/server/career-workspace.js';
import type { RequestHandler } from './$types.js';

const occupationCodeSchema = z.string().regex(/^\d{2}-\d{4}\.\d{2}$/);
const taskRatingsSchema = z.record(
  z.string().min(1).max(1000),
  z.enum(CAREER_TASK_RATINGS)
).refine((ratings) => Object.keys(ratings).length <= 8);
const createSchema = z.object({
  occupationCode: occupationCodeSchema,
  taskRatings: taskRatingsSchema.optional()
}).strict();
const updateSchema = z.object({
  occupationCode: occupationCodeSchema,
  completedTaskIds: z.array(z.enum(CAREER_PLAN_TASK_IDS)).max(CAREER_PLAN_TASK_IDS.length),
  notes: z.string().max(2000),
  taskRatings: taskRatingsSchema.optional()
}).strict();

async function readBody(request: Request): Promise<unknown | Response> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > 16384) {
    return json({ error: 'Career workspace request is too large.' }, { status: 413 });
  }
  let raw: string;
  try { raw = await request.text(); }
  catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  if (raw.length > 16384) return json({ error: 'Career workspace request is too large.' }, { status: 413 });
  try { return JSON.parse(raw) as unknown; }
  catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
}

function errorResponse(error: unknown): Response {
  const message = error instanceof Error ? error.message : 'Career workspace could not be saved.';
  return json({ error: message }, { status: message === 'Career not found.' ? 404 : 400 });
}

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ careers: listCareerWorkspaces(locals.ownerId) }, { headers: { 'cache-control': 'no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Select a valid occupation profile and task reactions.' }, { status: 400 });
  try {
    const workspace = saveCareerToWorkspace(locals.ownerId, parsed.data.occupationCode, parsed.data.taskRatings);
    return json({ workspace }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide valid career plan progress, task reactions, and notes.' }, { status: 400 });
  try {
    const workspace = updateCareerWorkspace(
      locals.ownerId,
      parsed.data.occupationCode,
      parsed.data.completedTaskIds,
      parsed.data.notes,
      parsed.data.taskRatings
    );
    return json({ workspace }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
};
