import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { recordRecommendationFeedback } from '#lib/server/jobs.js';
import { hidePreferenceSuggestion } from '#lib/server/discovery-intelligence.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  jobId: z.string().uuid(),
  reason: z.enum(['not_interested', 'pay_too_low', 'too_far', 'too_senior', 'wrong_industry', 'wrong_company', 'low_quality']),
  sessionId: z.string().uuid().optional(),
  impressionId: z.string().uuid().optional()
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid recommendation feedback.' }, { status: 400 });
  try {
    if (!recordRecommendationFeedback(parsed.data.jobId, parsed.data.reason, parsed.data.sessionId, parsed.data.impressionId)) {
      return json({ error: 'Job was not found.' }, { status: 404 });
    }
    return json({ ok: true, suggestion: hidePreferenceSuggestion(parsed.data.jobId, parsed.data.reason) }, { status: 202 });
  } catch {
    return json({ error: 'Recommendation feedback could not be saved.' }, { status: 400 });
  }
};
