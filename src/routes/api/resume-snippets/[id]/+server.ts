import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { deleteResumeEvidenceSnippet, reviewUpdatedResumeEvidenceSnippet, ResumeSnippetError } from '#lib/server/resume-snippets.js';

export const PATCH: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ snippet: reviewUpdatedResumeEvidenceSnippet(params.id) });
  } catch (error) {
    if (error instanceof ResumeSnippetError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Reusable snippet could not be reviewed.' }, { status: 500 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    deleteResumeEvidenceSnippet(params.id);
    return json({ ok: true });
  } catch (error) {
    if (error instanceof ResumeSnippetError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Reusable snippet could not be deleted.' }, { status: 500 });
  }
};
