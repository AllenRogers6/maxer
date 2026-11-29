import { json } from '@sveltejs/kit';
import { buildComingUpCalendar, getComingUpSnapshot } from '#lib/server/coming-up.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const calendar = buildComingUpCalendar(getComingUpSnapshot(locals.ownerId));
  return new Response(calendar, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'attachment; filename="maxer-coming-up.ics"',
      'cache-control': 'no-store'
    }
  });
};
