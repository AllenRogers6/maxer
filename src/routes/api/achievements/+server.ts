import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  AchievementLibraryError,
  createAchievementRecord,
  listAchievementRecords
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

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ achievements: listAchievementRecords(locals.ownerId) }, {
    headers: { 'cache-control': 'private, no-store' }
  });
};

export const POST: RequestHandler = async ({ locals, request }) => {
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
    const achievement = createAchievementRecord(locals.ownerId, parsed.data);
    return json({ achievement }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    if (cause instanceof AchievementLibraryError) {
      return json({ error: cause.message }, { status: cause.status });
    }
    return json({ error: 'Achievement could not be saved.' }, { status: 500 });
  }
};
