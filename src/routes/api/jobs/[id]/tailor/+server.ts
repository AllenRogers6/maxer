import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { createResumeTailoring, ResumeTailoringError } from '#lib/server/resume-tailorings.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ tailoring: createResumeTailoring(params.id) }, { status: 201 });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume tailoring could not be generated.' }, { status: 500 });
  }
};
