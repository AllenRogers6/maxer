import { redirect } from '@sveltejs/kit';
import { listEnabledPublicPageSourceIds, listSourcesPage, listSourceHealthHistories, getSourceIngestionStatsForSources } from '#lib/server/jobs.js';
import { listCustomBoards } from '#lib/server/custom-boards.js';
import { listCustomFeeds, listCustomFeedHealthHistories } from '#lib/server/custom-feeds.js';
import { getSourceAccessDefaults, getSourceAccessPolicies, listPendingSourceAccessPolicyCandidates, requiresSourceAccessPolicy } from '#lib/server/source-access.js';
import { searchEmployerBoardDirectory } from '#lib/server/employer-boards.js';
import { EMPLOYER_BOARD_DIRECTORY_AS_OF, EMPLOYER_BOARD_DIRECTORY_NAMES_URL, EMPLOYER_BOARD_DIRECTORY_SOURCE_URL, EMPLOYER_BOARD_DIRECTORY_LICENSE_URL, EMPLOYER_BOARD_DIRECTORY_LIVE_COUNT, EMPLOYER_BOARD_DIRECTORY_EMPTY_COUNT, EMPLOYER_BOARD_DIRECTORY_CURATED_COUNT } from '#lib/employer-board-directory.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals, url }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const sourceQuery = (url.searchParams.get('q') ?? '').trim().slice(0, 200);
  const requestedStatus = url.searchParams.get('status');
  const sourceStatus = requestedStatus === 'enabled' || requestedStatus === 'disabled' ? requestedStatus : 'all';
  const requestedPageSize = Number(url.searchParams.get('pageSize'));
  const sourcePageSize = [10, 20, 50].includes(requestedPageSize) ? requestedPageSize : 10;
  const requestedPage = Number(url.searchParams.get('page'));
  const sourcePageResult = listSourcesPage({
    query: sourceQuery,
    status: sourceStatus,
    page: Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1,
    pageSize: sourcePageSize
  });
  const employerBoardDirectory = searchEmployerBoardDirectory({ page: 1, pageSize: 30 });
  const pageSourceIds = sourcePageResult.sources.map((source) => source.id);
  const sourceHealthHistories = listSourceHealthHistories(pageSourceIds, 5);
  const sourceIngestionStats = getSourceIngestionStatsForSources(pageSourceIds, 30);
  const sourceAccessDefaults = getSourceAccessDefaults();
  const sourceAccessPolicies = getSourceAccessPolicies(pageSourceIds, sourceAccessDefaults);
  const customFeeds = listCustomFeeds(sourceAccessDefaults);
  const customFeedHealthHistories = listCustomFeedHealthHistories(customFeeds.map((feed) => feed.id), 5);
  return {
    sources: sourcePageResult.sources.map((source) => ({
      ...source,
      healthHistory: sourceHealthHistories[source.id] ?? { events: [], hasMore: false },
      ingestionStats: sourceIngestionStats[source.id] ?? {
        periodDays: 30,
        fetchAttempts: 0,
        successfulFetches: 0,
        failedFetches: 0,
        jobsReturned: 0,
        jobsDiscovered: 0,
        jobsFetched: 0,
        jobsParsed: 0,
        jobsStored: 0,
        jobsInserted: 0,
        jobsDeduplicated: 0,
        jobsMerged: 0,
        jobsExcluded: 0,
        rejectedJobs: 0,
        jobsShown: 0,
        exclusionReasons: [],
        lastFetchedAt: null
      },
      accessPolicy: sourceAccessPolicies[source.id] ?? null,
      requiresAccessReview: requiresSourceAccessPolicy(source.kind)
    })),
    sourceTotal: sourcePageResult.total,
    sourceConfiguredTotal: sourcePageResult.configuredTotal,
    sourceEnabledTotal: sourcePageResult.enabledTotal,
    sourcePage: sourcePageResult.page,
    sourcePageCount: sourcePageResult.pageCount,
    sourcePageSize: sourcePageResult.pageSize,
    sourceQuery,
    sourceStatus,
    enabledPublicPageSourceIds: listEnabledPublicPageSourceIds(),
    bulkPolicyCandidates: listPendingSourceAccessPolicyCandidates(),
    sourceAccessDefaults,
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
    customFeeds: customFeeds.map((feed) => ({ ...feed, healthHistory: customFeedHealthHistories[feed.id] ?? { events: [], hasMore: false } }))
  };
};
