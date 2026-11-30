import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  ComingUpError,
  createComingUpItem,
  getComingUpSnapshot,
  scheduleCareerPlanTask
} from '#lib/server/coming-up.js';
import type { RequestHandler } from './$types.js';


async function readBody(request: Request, maximumLength = 8192): Promise<unknown | Response> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > maximumLength) {
    return json({ error: 'Planner request is too large.' }, { status: 413 });
  }
  let raw: string;
  try { raw = await request.text(); }
  catch { return json({ error: 'Invalid planner request.' }, { status: 400 }); }
  if (raw.length > maximumLength) return json({ error: 'Planner request is too large.' }, { status: 413 });
  try { return JSON.parse(raw) as unknown; }
  catch { return json({ error: 'Invalid planner request.' }, { status: 400 }); }
}

const dateTime = z.string().min(1).max(80).refine((value) => Number.isFinite(Date.parse(value)));
const createSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('career_task'),
    occupationCode: z.string().regex(/^\d{2}-\d{4}\.\d{2}$/),
    taskId: z.enum(['requirements','reality-check','foundation','practice','evidence','costs','entry-route']),
    scheduledAt: dateTime,
    endsAt: dateTime.nullable().optional()
  }).strict(),
  z.object({
    type: z.literal('custom'),
    kind: z.enum(['learning_task','personal_event']),
    title: z.string().trim().min(1).max(160),
    description: z.string().max(1200).optional(),
    scheduledAt: dateTime,
    endsAt: dateTime.nullable().optional()
  }).strict()
]);

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ snapshot: getComingUpSnapshot(locals.ownerId) }, { headers: { 'cache-control': 'no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a valid planner item and date.' }, { status: 400 });
  try {
    const item = parsed.data.type === 'career_task'
      ? scheduleCareerPlanTask(locals.ownerId, {
          occupationCode: parsed.data.occupationCode,
          taskId: parsed.data.taskId,
          scheduledAt: parsed.data.scheduledAt,
          ...(parsed.data.endsAt === undefined ? {} : { endsAt: parsed.data.endsAt })
        })
      : createComingUpItem(locals.ownerId, {
          kind: parsed.data.kind,
          title: parsed.data.title,
          scheduledAt: parsed.data.scheduledAt,
          ...(parsed.data.description === undefined ? {} : { description: parsed.data.description }),
          ...(parsed.data.endsAt === undefined ? {} : { endsAt: parsed.data.endsAt })
        });
    return json({ item }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof ComingUpError ? error.status : 400;
    return json({ error: error instanceof Error ? error.message : 'The planner item could not be saved.' }, { status });
  }
};
