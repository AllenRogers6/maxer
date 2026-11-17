import { json } from '@sveltejs/kit';
import { getClusterSnapshot, isClusterManaged, refreshClusterMembership } from '#lib/server/cluster.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!isClusterManaged()) return json({ enabled: false, nodes: [], assignments: {} });
  await refreshClusterMembership();
  return json({ enabled: true, ...getClusterSnapshot() });
};
