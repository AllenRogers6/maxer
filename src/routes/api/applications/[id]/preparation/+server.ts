import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getApplicationPreparationReview, saveApplicationPreparation } from '#lib/server/application-preparation.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  resumeId: z.string().uuid().nullable(),
  tailoringId: z.string().uuid().nullable(),
  coverLetterId: z.string().uuid().nullable(),
  attachmentIds: z.array(z.string().uuid()).max(10)
}).strict().refine((input) => !(input.resumeId && input.tailoringId), {
  message: 'Choose either one original resume or one tailored resume, not both.'
});

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try { return json({ preparation: getApplicationPreparationReview(params.id) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Application preparation was not found.' }, { status: 404 }); }
};

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid preparation data.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose valid documents and attachments.' }, { status: 400 });
  try { return json({ ok: true, preparation: saveApplicationPreparation(params.id, parsed.data) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Application preparation could not be saved.' }, { status: 409 }); }
};
