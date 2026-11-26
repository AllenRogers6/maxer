import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { updateProgressCosmetics } from '#lib/server/gamification.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  titleId: z.string().trim().min(1).max(80).nullable(),
  frameId: z.enum(['standard','bronze','silver','gold','prism','legendary'])
}).strict();

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid cosmetic selection.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a valid unlocked title and profile frame.' }, { status: 400 });
  try {
    return json({ ok: true, progress: updateProgressCosmetics(parsed.data) }, { headers: { 'cache-control': 'no-store' } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The profile loadout could not be saved.' }, { status: 400 });
  }
};
