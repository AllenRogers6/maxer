import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { ResumeTailoringError, restoreResumeTailoringRevision } from '#lib/server/resume-tailorings.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!/^[1-9]\d{0,5}$/.test(params.version)) return json({ error: 'A valid revision number is required.' }, { status: 400 });
  try {
    return json({ tailoring: restoreResumeTailoringRevision(params.id, Number(params.version)) });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume revision could not be restored.' }, { status: 500 });
  }
};
