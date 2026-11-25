import { json } from '@sveltejs/kit';
import { readClusterRequestBody, verifyClusterRequest } from '#lib/server/cluster.js';
import { getLocalFederatedJobs, getLocalFederatedJobTombstones, getLocalFederatedSourceTombstones } from '#lib/server/cluster-federation.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ request }) => {
  const body = await readClusterRequestBody(request, 4096);
  if (body === null) return json({ error: 'Federated search request exceeded the size limit or was not valid UTF-8.' }, { status: 413 });
  if (!verifyClusterRequest(request, body)) return json({ error: 'Cluster authentication failed.' }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(body) as unknown; } catch { return json({ error: 'Invalid federated search request.' }, { status: 400 }); }
  const input = payload && typeof payload === 'object' ? payload as { limit?: unknown; filters?: unknown } : {};
  const limit = Number.isSafeInteger(input.limit) ? Math.max(1, Math.min(100, input.limit as number)) : 100;
  const filters = input.filters && typeof input.filters === 'object' && !Array.isArray(input.filters)
    ? input.filters as Record<string, unknown>
    : {};
  return json({ jobs: getLocalFederatedJobs({
    query: typeof filters.query === 'string' ? filters.query.slice(0, 120) : '',
    location: typeof filters.location === 'string' ? filters.location.slice(0, 100) : '',
    employmentType: typeof filters.employmentType === 'string' ? filters.employmentType : '',
    workArrangement: typeof filters.workArrangement === 'string' ? filters.workArrangement : '',
    postedWithinDays: typeof filters.postedWithinDays === 'number' ? filters.postedWithinDays : null,
    hasDescription: filters.hasDescription === true
  }, limit), tombstones: getLocalFederatedJobTombstones(5000), sourceTombstones: getLocalFederatedSourceTombstones(5000) });
};
