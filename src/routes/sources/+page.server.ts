import { redirect } from '@sveltejs/kit';
import { listSources, listSourceHealthHistory, getSourceIngestionStats } from '#lib/server/jobs.js';
import { listCustomBoards } from '#lib/server/custom-boards.js';
import { listCustomFeeds } from '#lib/server/custom-feeds.js';
import { getSourceAccessDefaults, getSourceAccessPolicy, requiresSourceAccessPolicy } from '#lib/server/source-access.js';
import { searchEmployerBoardDirectory } from '#lib/server/employer-boards.js';
import { EMPLOYER_BOARD_DIRECTORY_AS_OF, EMPLOYER_BOARD_DIRECTORY_NAMES_URL, EMPLOYER_BOARD_DIRECTORY_SOURCE_URL, EMPLOYER_BOARD_DIRECTORY_LICENSE_URL, EMPLOYER_BOARD_DIRECTORY_LIVE_COUNT, EMPLOYER_BOARD_DIRECTORY_EMPTY_COUNT, EMPLOYER_BOARD_DIRECTORY_CURATED_COUNT } from '#lib/employer-board-directory.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const employerBoardDirectory = searchEmployerBoardDirectory({ page: 1, pageSize: 30 });
  return {
    sources: listSources().map((source) => ({
      ...source,
      healthHistory: listSourceHealthHistory(source.id, 5),
      ingestionStats: getSourceIngestionStats(source.id, 30),
      accessPolicy: getSourceAccessPolicy(source.id),
      requiresAccessReview: requiresSourceAccessPolicy(source.kind)
    })),
    sourceAccessDefaults: getSourceAccessDefaults(),
    employerBoards: employerBoardDirectory.boards,
    employerBoardTotal: employerBoardDirectory.total,
    employerBoardPageCount: employerBoardDirectory.pageCount,
    employerBoardPageSize: employerBoardDirectory.pageSize,
    employerBoardDirectoryAsOf: EMPLOYER_BOARD_DIRECTORY_AS_OF,
    employerBoardLiveCount: EMPLOYER_BOARD_DIRECTORY_LIVE_COUNT,
    employerBoardEmptyCount: EMPLOYER_BOARD_DIRECTORY_EMPTY_COUNT,
    employerBoardCuratedCount: EMPLOYER_BOARD_DIRECTORY_CURATED_COUNT,
    employerBoardNamesUrl: EMPLOYER_BOARD_DIRECTORY_NAMES_URL,
    employerBoardSourceUrl: EMPLOYER_BOARD_DIRECTORY_SOURCE_URL,
    employerBoardLicenseUrl: EMPLOYER_BOARD_DIRECTORY_LICENSE_URL,
    employerBoardAttributionUrl: 'https://lastroundai.com/blog/salary-transparency-study-2026',
    customBoards: listCustomBoards(),
    customFeeds: listCustomFeeds()
  };
};
