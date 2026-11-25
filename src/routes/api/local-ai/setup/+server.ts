import { json } from '@sveltejs/kit';
import { acknowledgeLocalAiSetup } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  await acknowledgeLocalAiSetup();
  return json({ ok: true });
};
