import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { resetRecommendationSignals, getRecommendationSignalState } from '#lib/server/recommendation-platform.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ scope: z.enum(['behavior','feedback','all']) }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a valid recommendation signal reset scope.' }, { status: 400 });
  resetRecommendationSignals(parsed.data.scope);
  return json({ ok: true, signals: getRecommendationSignalState() }, { status: 202 });
};
