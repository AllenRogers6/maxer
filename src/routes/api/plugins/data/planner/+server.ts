import { json } from '@sveltejs/kit';
import { getComingUpSnapshot } from '#lib/server/coming-up.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const snapshot = getComingUpSnapshot(locals.ownerId);
  const items = snapshot.items.slice(0, 100).map((item) => ({
    id: item.id,
    kind: item.kind,
    title: item.title,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    completed: item.completed
  }));
  return json({ items }, { headers: { 'cache-control': 'private, no-store' } });
};
