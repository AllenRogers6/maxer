import type { PageServerLoad } from './$types.js';
import { ownerExists } from '#lib/server/auth.js';
import { listApplications, listJobs, listSources } from '#lib/server/jobs.js';

export const load: PageServerLoad = ({ locals }) => ({
  initialized: ownerExists(),
  authenticated: locals.ownerId !== null,
  jobs: locals.ownerId ? listJobs(30) : [],
  sources: locals.ownerId ? listSources() : [],
  applications: locals.ownerId ? listApplications().slice(0, 5) : []
});
