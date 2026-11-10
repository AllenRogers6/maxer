import { ownerExists } from '#lib/server/auth.js';
import { listApplications, listHiddenJobs, listJobs, listSources } from '#lib/server/jobs.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  const authenticated = locals.ownerId !== null;

  return {
    initialized: ownerExists(),
    authenticated,
    sources: authenticated ? listSources() : [],
    jobs: authenticated ? listJobs() : [],
    hiddenJobs: authenticated ? listHiddenJobs(100) : [],
    applications: authenticated ? listApplications() : []
  };
};
