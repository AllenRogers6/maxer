import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { validateCareerAssessmentAnswers, type CareerAssessmentAnswers } from '#lib/career-assessment.js';
import { deleteCareerAssessment, updateCareerAssessment } from '#lib/server/career-discovery.js';
import type { RequestHandler } from './$types.js';

const answerSchema = z.custom<CareerAssessmentAnswers>(validateCareerAssessmentAnswers);
const idIsValid = (id: string) => /^[0-9a-f-]{36}$/i.test(id);

async function readAnswers(request: Request): Promise<CareerAssessmentAnswers | Response> {
  const declaredLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(declaredLength) && declaredLength > 32768) return json({ error: 'Assessment request is too large.' }, { status: 413 });
  let raw: string;
  try { raw = await request.text(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  if (raw.length > 32768) return json({ error: 'Assessment request is too large.' }, { status: 413 });
  let value: unknown;
  try { value = JSON.parse(raw) as unknown; } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = answerSchema.safeParse(value);
  return parsed.success ? parsed.data : json({ error: 'Complete all interest ratings, work-value ratings, and career preferences.' }, { status: 400 });
}

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  const ownerId = locals.ownerId;
  if (!ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!idIsValid(params.id)) return json({ error: 'Assessment not found.' }, { status: 404 });
  const answers = await readAnswers(request);
  if (answers instanceof Response) return answers;
  try {
    const assessment = updateCareerAssessment(params.id, answers, ownerId);
    return assessment ? json({ assessment }, { headers: { 'cache-control': 'no-store' } }) : json({ error: 'Assessment not found.' }, { status: 404 });
  } catch {
    return json({ error: 'Assessment could not be updated.' }, { status: 500 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!idIsValid(params.id) || !deleteCareerAssessment(params.id)) return json({ error: 'Assessment not found.' }, { status: 404 });
  return json({ deleted: true }, { headers: { 'cache-control': 'no-store' } });
};
