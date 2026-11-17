import { json } from '@sveltejs/kit';
import { verifyClusterRequest, acceptClusterHeartbeat, readClusterRequestBody } from '#lib/server/cluster.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ request }) => {
  const body = await readClusterRequestBody(request, 8 * 1024 * 1024);
  if (body === null) return json({ error: 'Cluster heartbeat exceeded the size limit or was not valid UTF-8.' }, { status: 413 });
  if (!verifyClusterRequest(request, body)) return json({ error: 'Cluster authentication failed.' }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(body) as unknown; } catch { return json({ error: 'Invalid cluster heartbeat.' }, { status: 400 }); }
  try {
    return json(acceptClusterHeartbeat(payload));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Cluster heartbeat rejected.' }, { status: 400 });
  }
};
