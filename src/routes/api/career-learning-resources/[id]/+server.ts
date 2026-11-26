import { json } from '@sveltejs/kit';
import { deleteCareerLearningResource } from '#lib/server/career-learning.js';
import type { RequestHandler } from './$types.js';

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id) || !deleteCareerLearningResource(locals.ownerId, params.id)) {
    return json({ error: 'Learning resource not found.' }, { status: 404 });
  }
  return json({ deleted: true }, { headers: { 'cache-control': 'no-store' } });
};
