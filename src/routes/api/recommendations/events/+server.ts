import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { recordRecommendationEvents } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  events: z.array(z.object({
    jobId: z.string().uuid(),
    eventType: z.enum(['impression', 'click']),
    section: z.string().trim().min(1).max(40),
    position: z.number().int().min(1).max(100).optional(),
    recommendationScore: z.number().int().min(0).max(100).optional(),
    sessionId: z.string().uuid().optional(),
    impressionId: z.string().uuid().optional(),
    featureVector: z.record(z.string().max(32), z.number().min(0).max(1)).optional(),
    dwellSeconds: z.number().int().min(0).max(86400).optional()
  }).strict()).min(1).max(100)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Invalid recommendation events.' }, { status: 400 });
  try {
    recordRecommendationEvents(parsed.data.events.map((event) => ({
      jobId: event.jobId,
      eventType: event.eventType,
      section: event.section,
      ...(event.position === undefined ? {} : { position: event.position }),
      ...(event.recommendationScore === undefined ? {} : { recommendationScore: event.recommendationScore }),
      ...(event.sessionId === undefined ? {} : { sessionId: event.sessionId }),
      ...(event.impressionId === undefined ? {} : { impressionId: event.impressionId }),
      ...(event.featureVector === undefined ? {} : { featureVector: event.featureVector }),
      ...(event.dwellSeconds === undefined ? {} : { dwellSeconds: event.dwellSeconds })
    })));
    return json({ ok: true }, { status: 202 });
  } catch {
    return json({ error: 'Recommendation events could not be recorded.' }, { status: 400 });
  }
};
