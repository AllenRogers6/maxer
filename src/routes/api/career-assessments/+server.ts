import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { validateCareerAssessmentAnswers, type CareerAssessmentAnswers } from '#lib/career-assessment.js';
import { getCareerAssessmentHistory, getCareerDataStatus, getLatestCareerAssessment, saveCareerAssessment } from '#lib/server/career-discovery.js';
import type { RequestHandler } from './$types.js';
import { recordProgressEvent } from '#lib/server/gamification.js';
import { recordException } from '#lib/server/diagnostics.js';

const answerSchema = z.custom<CareerAssessmentAnswers>(validateCareerAssessmentAnswers);

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ assessment: getLatestCareerAssessment(), assessments: getCareerAssessmentHistory(100), dataStatus: getCareerDataStatus() }, { headers: { 'cache-control': 'no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const ownerId = locals.ownerId;
  if (!ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > 32768) return json({ error: 'Assessment request is too large.' }, { status: 413 });
  let rawBody: string;
  try { rawBody = await request.text(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  if (rawBody.length > 32768) return json({ error: 'Assessment request is too large.' }, { status: 413 });
  try { body = JSON.parse(rawBody) as unknown; } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = answerSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Complete all interest ratings, work-value ratings, and career preferences.' }, { status: 400 });
  let assessment: ReturnType<typeof saveCareerAssessment>;
  try {
    assessment = saveCareerAssessment(parsed.data, ownerId);
  } catch (error) {
    try {
      recordException(error, {
        scope: 'application',
        event: 'career.assessment.save.failed',
        requestId: locals.requestId,
        details: { phase: 'recommendation_calculation_or_persistence' }
      });
    } catch { /* Preserve the API response if diagnostics are unavailable. */ }
    const message = error instanceof Error ? error.message : 'Career assessment could not be saved.';
    if (message.startsWith('Career interest data is still being prepared') ||
        message.startsWith('O*NET Job Zone data is still being prepared')) {
      try {
        return json({ error: message, dataStatus: getCareerDataStatus() }, { status: 503 });
      } catch {
        return json({ error: message }, { status: 503 });
      }
    }
    return json({ error: 'Career assessment could not be saved.' }, { status: 500 });
  }

  try {
    recordProgressEvent('career_assessment_completed', 'career-assessment:' + ownerId);
  } catch (error) {
    try {
      recordException(error, {
        scope: 'application',
        event: 'career.assessment.progress_event.failed',
        requestId: locals.requestId,
        details: { phase: 'completion_reward' }
      });
    } catch { /* A reward failure must never invalidate a saved assessment. */ }
  }
  return json({ assessment }, { headers: { 'cache-control': 'no-store' } });
};
