import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { approveAndSubmitApplication, getApplicationSubmissionPreview } from '#lib/server/application-submissions.js';
import { captureBrowserApiSubmissionPayload } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const approvalSchema = z.object({
  action: z.literal('approve_and_submit'),
  reviewHash: z.string().regex(/^[0-9a-f]{64}$/),
  approvalToken: z.string().min(40).max(64),
  confirmed: z.literal(true),
  manualReviewConfirmed: z.literal(true),
  apiSubmissionConfirmed: z.literal(true).optional()
}).strict();

export const GET: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try { return json({ preview: await getApplicationSubmissionPreview(params.id, params.itemId) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Submission review could not be loaded.' }, { status: 409 }); }
};

const captureSchema = z.object({
  action: z.literal('capture_api_payload')
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid submission approval.' }, { status: 400 }); }
  const capture = captureSchema.safeParse(body);
  if (capture.success) {
    try {
      const result = await captureBrowserApiSubmissionPayload(
        (await getApplicationSubmissionPreview(params.id, params.itemId, false)).applicationId
      );
      return json({ ok: true, capture: result });
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : 'API payload capture was rejected.' }, { status: 409 });
    }
  }
  const parsed = approvalSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Explicit approval and manual screening/legal review confirmation are required.' }, { status: 400 });
  try {
    const { apiSubmissionConfirmed, ...approval } = parsed.data;
    const result = await approveAndSubmitApplication({
      sessionId: params.id,
      itemId: params.itemId,
      ...approval,
      ...(apiSubmissionConfirmed === true ? { apiSubmissionConfirmed: true } : {})
    });
    return json({ ok: true, result });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Application submission was rejected.' }, { status: 409 });
  }
};
