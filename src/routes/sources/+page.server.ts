import { redirect } from '@sveltejs/kit';
import { listSources, listSourceHealthHistory } from '#lib/server/jobs.js';
import { listCustomBoards } from '#lib/server/custom-boards.js';
import { listCustomFeeds } from '#lib/server/custom-feeds.js';
import { getSourceAccessPolicy } from '#lib/server/source-access.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return {
    sources: listSources().map((source) => ({ ...source, healthHistory: listSourceHealthHistory(source.id, 5), accessPolicy: getSourceAccessPolicy(source.id) })),
    customBoards: listCustomBoards(),
    customFeeds: listCustomFeeds()
  };
};
