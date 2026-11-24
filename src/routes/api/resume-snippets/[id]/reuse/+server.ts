import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { ResumePreparationError, reuseResumeEvidenceSnippet } from '#lib/server/resume-preparation.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ reuse: reuseResumeEvidenceSnippet(params.id) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (cause) {
    const status = cause instanceof ResumePreparationError ? cause.status : 500;
    return json({ error: cause instanceof Error ? cause.message : 'Snippet could not be reused.' }, { status });
  }
};
