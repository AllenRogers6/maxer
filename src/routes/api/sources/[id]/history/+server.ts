import { json } from '@sveltejs/kit';
import { listSources } from '#lib/server/jobs.js';
import { listSourceHealthHistory } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = ({ locals, params, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!listSources().some((source) => source.id === params.id)) return json({ error: 'Source not found.' }, { status: 404 });

  const beforeValue = url.searchParams.get('before');
  const beforeId = beforeValue === null ? undefined : Number(beforeValue);
  if (beforeId !== undefined && (!Number.isSafeInteger(beforeId) || beforeId < 1)) {
    return json({ error: 'Invalid history cursor.' }, { status: 400 });
  }

  return json(listSourceHealthHistory(params.id, 20, beforeId));
};
