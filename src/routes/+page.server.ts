import { ownerExists } from '#lib/server/auth.js';
import { listApplications, listJobs, listSources } from '#lib/server/jobs.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  const authenticated = locals.ownerId !== null;

  return {
    initialized: ownerExists(),
    authenticated,
    sources: authenticated ? listSources() : [],
    jobs: authenticated ? listJobs() : [],
    applications: authenticated ? listApplications() : []
  };
};
