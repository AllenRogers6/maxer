import { json } from '@sveltejs/kit';
import { acceptClusterLeaseRequest, readClusterRequestBody, verifyClusterRequest } from '#lib/server/cluster.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ request }) => {
  const body = await readClusterRequestBody(request, 16384);
  if (body === null) return json({ error: 'Distributed lease request exceeded the size limit or was not valid UTF-8.' }, { status: 413 });
  if (!verifyClusterRequest(request, body)) return json({ error: 'Cluster authentication failed.' }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(body) as unknown; } catch { return json({ error: 'Invalid distributed lease request.' }, { status: 400 }); }
  try {
    return json(acceptClusterLeaseRequest(payload));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Distributed lease request rejected.' }, { status: 400 });
  }
};
