import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { createCoverLetter, CoverLetterError } from '#lib/server/cover-letters.js';

export const POST: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json({ coverLetter: createCoverLetter(params.id) }, { status: 201 });
  } catch (error) {
    if (error instanceof CoverLetterError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Cover letter could not be generated.' }, { status: 500 });
  }
};
