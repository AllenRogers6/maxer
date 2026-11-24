import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { createResumeEvidenceSnippet, listResumeEvidenceSnippets, ResumeSnippetError } from '#lib/server/resume-snippets.js';

const createSchema = z.object({
  sourceEntryId: z.string().regex(/^[a-f0-9]{64}$/i),
  label: z.string().trim().max(100).optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ snippets: listResumeEvidenceSnippets() }, { headers: { 'cache-control': 'private, no-store' } });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Select a current confirmed evidence entry and a valid label.' }, { status: 400 });
  try {
    return json({ snippet: createResumeEvidenceSnippet(parsed.data.sourceEntryId, parsed.data.label) }, { status: 201 });
  } catch (error) {
    if (error instanceof ResumeSnippetError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Reusable snippet could not be saved.' }, { status: 500 });
  }
};
