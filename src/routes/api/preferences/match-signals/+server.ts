import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { updateMatchScoringSignals } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  signals: z.array(z.unknown()).max(28)
}).strict();

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Match scoring settings are invalid.' }, { status: 400 });
  try {
    return json({ ok: true, signals: updateMatchScoringSignals(parsed.data.signals) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Match scoring settings could not be saved.';
    return json({ error: message }, { status: 400 });
  }
};
