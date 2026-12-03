import { json } from '@sveltejs/kit';
import { getComingUpSnapshot, buildComingUpCalendar } from '#lib/server/coming-up.js';
import { resolveCalendarFeedOwner } from '#lib/server/ecosystem-integrations.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ params }) => {
  const ownerId = resolveCalendarFeedOwner(params.token);
  if (!ownerId) return json({ error: 'Calendar feed not found.' }, { status: 404 });
  const calendar = buildComingUpCalendar(getComingUpSnapshot(ownerId));
  return new Response(calendar, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'cache-control': 'private, max-age=300',
      'x-content-type-options': 'nosniff',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'no-referrer'
    }
  });
};
