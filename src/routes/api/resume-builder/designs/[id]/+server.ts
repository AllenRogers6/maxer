import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { deleteResumeBuilderDesign } from '#lib/server/resume-builder-designs.js';

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!deleteResumeBuilderDesign(params.id)) {
    return json({ error: 'Saved design not found.' }, { status: 404 });
  }
  return json({ deleted: true });
};
