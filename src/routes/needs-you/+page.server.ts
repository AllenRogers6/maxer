import { redirect } from '@sveltejs/kit';
import { getNeedsYouInbox, listApplicationReplyProposals, getApplicationOutcomeAnalytics } from '#lib/server/application-workflow.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return {
    groups: getNeedsYouInbox(),
    replyProposals: listApplicationReplyProposals(),
    outcomes: getApplicationOutcomeAnalytics()
  };
};
