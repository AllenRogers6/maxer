import { redirect } from '@sveltejs/kit';
import { listSources, listSourceHealthHistory } from '#lib/server/jobs.js';
import { listCustomBoards } from '#lib/server/custom-boards.js';
import { listCustomFeeds } from '#lib/server/custom-feeds.js';
import { getSourceAccessPolicy, requiresSourceAccessPolicy } from '#lib/server/source-access.js';
import { searchEmployerBoardDirectory } from '#lib/server/employer-boards.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const employerBoardDirectory = searchEmployerBoardDirectory({ page: 1, pageSize: 30 });
  return {
    sources: listSources().map((source) => ({
      ...source,
      healthHistory: listSourceHealthHistory(source.id, 5),
      accessPolicy: requiresSourceAccessPolicy(source.kind) ? getSourceAccessPolicy(source.id) : null
    })),
    employerBoards: employerBoardDirectory.boards,
    employerBoardTotal: employerBoardDirectory.total,
    employerBoardPageCount: employerBoardDirectory.pageCount,
    employerBoardPageSize: employerBoardDirectory.pageSize,
    customBoards: listCustomBoards(),
    customFeeds: listCustomFeeds()
  };
};
