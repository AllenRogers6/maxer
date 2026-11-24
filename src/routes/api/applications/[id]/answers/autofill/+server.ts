import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { BrowserAssistanceError, fillReviewedApplicationAnswers } from '#lib/server/browser-assistance.js';
import { getDatabase } from '#lib/server/db/index.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  questionKeys: z.array(z.string().regex(/^question-[a-f0-9]{20}-\d{1,3}$/)).min(1).max(999),
  approveThisApplication: z.literal(true)
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid application-answer approval.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success || new Set(parsed.data?.questionKeys ?? []).size !== parsed.data?.questionKeys.length) {
    return json({ error: 'Select distinct reviewed answers and explicitly approve their use for this application.' }, { status: 400 });
  }
  if (!getDatabase().sqlite.prepare('SELECT 1 FROM applications WHERE id = ?').get(params.id)) {
    return json({ error: 'Application not found.' }, { status: 404 });
  }
  try {
    return json(await fillReviewedApplicationAnswers(params.id, parsed.data.questionKeys));
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Reviewed application answers could not be filled.' }, { status: 503 });
  }
};
