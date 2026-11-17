import { json } from '@sveltejs/kit';
import { acknowledgeLocalAiSetup } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  acknowledgeLocalAiSetup();
  return json({ ok: true });
};
