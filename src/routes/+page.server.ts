import { ownerExists } from '#lib/server/auth.js';
import { getJobMatchSummary, getSearchPreferences, listApplications, listHiddenJobs, listJobs, listSources } from '#lib/server/jobs.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  const authenticated = locals.ownerId !== null;

  return {
    initialized: ownerExists(),
    authenticated,
    sources: authenticated ? listSources() : [],
    preferences: authenticated ? getSearchPreferences() : null,
    jobs: authenticated ? listJobs() : [],
    matchSummary: authenticated ? getJobMatchSummary() : {
      totalPostings: 0,
      matchedPostings: 0,
      visiblePostings: 0,
      dismissedPostings: 0,
      excludedPostings: 0,
      unscoredPostings: 0,
      exclusionReasons: []
    },
    hiddenJobs: authenticated ? listHiddenJobs(100) : [],
    applications: authenticated ? listApplications() : []
  };
};
