import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { refreshResumeEvidenceSnippet, ResumePreparationError } from '#lib/server/resume-preparation.js';

const schema = z.object({ reviewed: z.literal(true) }).strict();

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Confirm that you reviewed the source diff.' }, { status: 400 });
  try {
    return json({ snippet: refreshResumeEvidenceSnippet(params.id, parsed.data.reviewed) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    const status = cause instanceof ResumePreparationError ? cause.status : 500;
    return json({ error: cause instanceof Error ? cause.message : 'Snippet could not be refreshed.' }, { status });
  }
};
