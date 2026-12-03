import { json } from '@sveltejs/kit';
import { getMailboxIntegrationStatus, getCalendarFeedStatus, rotateCalendarFeedToken, revokeCalendarFeedToken } from '#lib/server/ecosystem-integrations.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({
    mailboxes: getMailboxIntegrationStatus(),
    calendarFeed: getCalendarFeedStatus(locals.ownerId)
  });
};

export const POST: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ ok: true, ...rotateCalendarFeedToken(locals.ownerId) }, { status: 201 });
};

export const DELETE: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ ok: true, revoked: revokeCalendarFeedToken(locals.ownerId) });
};
