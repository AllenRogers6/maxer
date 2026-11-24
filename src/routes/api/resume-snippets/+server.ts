import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { createResumeEvidenceSnippet, listResumeEvidenceSnippets, ResumePreparationError } from '#lib/server/resume-preparation.js';

const schema = z.object({
  sourceEntryId: z.string().min(1).max(128),
  snippetText: z.string().trim().min(3).max(1200),
  reviewed: z.literal(true)
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ snippets: listResumeEvidenceSnippets() }, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Review a source entry and enter an excerpt before saving.' }, { status: 400 });
  try {
    return json({ snippet: createResumeEvidenceSnippet(parsed.data) }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    const status = cause instanceof ResumePreparationError ? cause.status : 500;
    return json({ error: cause instanceof Error ? cause.message : 'Reusable snippet could not be saved.' }, { status });
  }
};
