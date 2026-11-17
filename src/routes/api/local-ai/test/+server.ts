import { json } from '@sveltejs/kit';
import { testLocalAi } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try { return json(await testLocalAi()); }
  catch (error) { return json({ error: error instanceof Error ? error.message : 'Local AI test failed.' }, { status: 503 }); }
};
