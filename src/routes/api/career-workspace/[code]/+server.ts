import { json } from '@sveltejs/kit';
import { deleteCareerFromWorkspace } from '#lib/server/career-workspace.js';
import type { RequestHandler } from './$types.js';

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!/^\d{2}-\d{4}\.\d{2}$/.test(params.code)) return json({ error: 'Career not found.' }, { status: 404 });
  if (!deleteCareerFromWorkspace(locals.ownerId, params.code)) return json({ error: 'Career not found.' }, { status: 404 });
  return json({ deleted: true }, { headers: { 'cache-control': 'no-store' } });
};
