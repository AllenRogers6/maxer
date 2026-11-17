import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { removeCustomFeed, updateCustomFeed } from '#lib/server/custom-feeds.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  enabled: z.boolean().optional(),
  displayName: z.string().trim().min(1).max(120).optional()
}).strict().refine((value) => Object.keys(value).length > 0);

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'A valid feed update is required.' }, { status: 400 });
  try {
    if (!updateCustomFeed(params.id, {
      ...(parsed.data.enabled !== undefined ? { enabled: parsed.data.enabled } : {}),
      ...(parsed.data.displayName !== undefined ? { displayName: parsed.data.displayName } : {})
    })) return json({ error: 'Custom feed was not found.' }, { status: 404 });
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to update this feed.' }, { status: 400 });
  }
};

export const DELETE: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (!removeCustomFeed(params.id)) return json({ error: 'Custom feed was not found.' }, { status: 404 });
  return json({ ok: true });
};
