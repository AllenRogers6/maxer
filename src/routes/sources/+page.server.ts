import { redirect } from '@sveltejs/kit';
import { listSources, listSourceHealthHistory } from '#lib/server/jobs.js';
import { listCustomBoards } from '#lib/server/custom-boards.js';
import { listCustomFeeds } from '#lib/server/custom-feeds.js';
import { getSourceAccessPolicy, requiresSourceAccessPolicy } from '#lib/server/source-access.js';
import { listEmployerBoardDirectory } from '#lib/server/employer-boards.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return {
    sources: listSources().map((source) => ({
      ...source,
      healthHistory: listSourceHealthHistory(source.id, 5),
      accessPolicy: requiresSourceAccessPolicy(source.kind) ? getSourceAccessPolicy(source.id) : null
    })),
    employerBoards: listEmployerBoardDirectory(),
    customBoards: listCustomBoards(),
    customFeeds: listCustomFeeds()
  };
};
