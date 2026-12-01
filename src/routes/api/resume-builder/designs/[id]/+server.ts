import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { deleteResumeBuilderDesign } from '#lib/server/resume-builder-designs.js';

export const DELETE: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const studioKind = url.searchParams.get('studioKind') ?? 'resume';
  if (studioKind !== 'resume' && studioKind !== 'cv') return json({ error: 'Invalid document studio.' }, { status: 400 });
  if (!deleteResumeBuilderDesign(params.id, studioKind)) {
    return json({ error: 'Saved design not found.' }, { status: 404 });
  }
  return json({ deleted: true });
};
