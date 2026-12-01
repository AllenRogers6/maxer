import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  ComingUpError,
  deleteComingUpItem,
  updateComingUpItem
} from '#lib/server/coming-up.js';
import type { RequestHandler } from './$types.js';
import { readJsonRequestBody } from '#lib/server/request-body.js';



const dateTime = z.string().min(1).max(80).refine((value) => Number.isFinite(Date.parse(value)));
const updateSchema = z.object({
  scheduledAt: dateTime.optional(),
  endsAt: dateTime.nullable().optional(),
  completed: z.boolean().optional()
}).strict().refine((value) =>
  value.scheduledAt !== undefined || value.endsAt !== undefined || value.completed !== undefined
);

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const body = await readJsonRequestBody(request, 4096);
  if (body instanceof Response) return body;
  const parsed = updateSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a valid schedule or completion update.' }, { status: 400 });
  try {
    const item = updateComingUpItem(locals.ownerId, params.id, {
      ...(parsed.data.scheduledAt === undefined ? {} : { scheduledAt: parsed.data.scheduledAt }),
      ...(parsed.data.endsAt === undefined ? {} : { endsAt: parsed.data.endsAt }),
      ...(parsed.data.completed === undefined ? {} : { completed: parsed.data.completed })
    });
    return json({ item }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    const status = error instanceof ComingUpError ? error.status : 400;
    return json({ error: error instanceof Error ? error.message : 'Planner item could not be updated.' }, { status });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!deleteComingUpItem(locals.ownerId, params.id)) return json({ error: 'Planner item not found.' }, { status: 404 });
  return json({ deleted: true }, { headers: { 'cache-control': 'no-store' } });
};
