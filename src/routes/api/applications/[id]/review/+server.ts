import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getApplicationPreparationReview, updateApplicationReview } from '#lib/server/application-preparation.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ action: z.enum(['edit','approve','cancel']) }).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try { return json({ review: getApplicationPreparationReview(params.id) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Application review could not be loaded.' }, { status: 404 }); }
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid review action.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose edit, approve, or cancel.' }, { status: 400 });
  try { return json({ ok: true, review: updateApplicationReview(params.id, parsed.data.action) }); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Application review action failed.' }, { status: 409 }); }
};
