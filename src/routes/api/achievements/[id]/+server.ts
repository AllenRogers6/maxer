import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AchievementLibraryError,
  deleteAchievementRecord,
  updateAchievementRecord
} from '#lib/server/achievement-library.js';
import type { RequestHandler } from './$types.js';

const achievementSchema = z.object({
  title: z.string().trim().min(1).max(120),
  category: z.enum(['work','project','education','volunteer','community','personal']),
  context: z.string().trim().min(1).max(500),
  action: z.string().trim().min(1).max(1600),
  result: z.string().trim().min(1).max(1200),
  impact: z.string().max(240),
  skills: z.array(z.string().trim().min(1).max(60)).max(12),
  evidenceNotes: z.string().max(1500),
  evidenceUrl: z.string().max(2048).nullable(),
  status: z.enum(['draft','reviewed'])
}).strict();

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }
  const parsed = achievementSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Achievement details are invalid.' }, { status: 400 });
  try {
    const achievement = updateAchievementRecord(locals.ownerId, params.id, parsed.data);
    if (!achievement) return json({ error: 'Achievement not found.' }, { status: 404 });
    return json({ achievement }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    if (cause instanceof AchievementLibraryError) {
      return json({ error: cause.message }, { status: cause.status });
    }
    return json({ error: 'Achievement could not be updated.' }, { status: 500 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    if (!deleteAchievementRecord(locals.ownerId, params.id)) {
      return json({ error: 'Achievement not found.' }, { status: 404 });
    }
    return json({ ok: true });
  } catch (cause) {
    if (cause instanceof AchievementLibraryError) {
      return json({ error: cause.message }, { status: cause.status });
    }
    return json({ error: 'Achievement could not be deleted.' }, { status: 500 });
  }
};
