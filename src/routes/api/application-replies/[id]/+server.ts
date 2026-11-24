import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { resolveApplicationReplyProposal } from '#lib/server/application-workflow.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ action: z.enum(['accept','dismiss']) }).strict();

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return json({ error: 'Reply proposal not found.' }, { status: 404 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose accept or dismiss.' }, { status: 400 });
  try {
    return json({ proposal: resolveApplicationReplyProposal(params.id, parsed.data.action) }, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Reply proposal could not be resolved.' }, { status: 409 });
  }
};
