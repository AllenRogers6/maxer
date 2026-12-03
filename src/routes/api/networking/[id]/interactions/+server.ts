import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  createNetworkingInteraction, listNetworkingInteractions, NetworkingError
} from '#lib/server/networking.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  kind: z.enum(['email', 'call', 'meeting', 'message', 'event', 'note']),
  summary: z.string().trim().min(1).max(2000),
  occurredAt: z.string().max(64).optional(),
  nextFollowUpAt: z.string().max(64).nullable().optional(),
  applicationId: z.string().max(64).nullable().optional()
}).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try { return json({ interactions: listNetworkingInteractions(locals.ownerId, params.id) }); }
  catch (error) {
    if (error instanceof NetworkingError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Unable to load interaction history.' }, { status: 500 });
  }
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid interaction type and summary.' }, { status: 400 });
  try {
    return json({ ok: true, interaction: createNetworkingInteraction(locals.ownerId, params.id, parsed.data) }, { status: 201 });
  } catch (error) {
    if (error instanceof NetworkingError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Unable to save this interaction.' }, { status: 500 });
  }
};
