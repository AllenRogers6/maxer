import { json } from '@sveltejs/kit';
import { listApplicationReplyProposals } from '#lib/server/application-workflow.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ proposals: listApplicationReplyProposals() }, { headers: { 'cache-control': 'private, no-store' } });
};
