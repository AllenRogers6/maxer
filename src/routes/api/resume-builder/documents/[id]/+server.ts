import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';
import { getResumeBuilderDocument } from '#lib/server/resume-builder-documents.js';

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const studioKind = url.searchParams.get('studioKind') ?? 'resume';
  if (studioKind !== 'resume' && studioKind !== 'cv') return json({ error: 'Invalid document studio.' }, { status: 400 });
  const document = getResumeBuilderDocument(params.id);
  if (!document || document.title.startsWith('CV · ') !== (studioKind === 'cv')) {
    return json({ error: 'Saved document not found.' }, { status: 404 });
  }
  return json({ document }, { headers: { 'cache-control': 'private, no-store' } });
};
