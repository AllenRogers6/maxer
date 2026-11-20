import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { CUSTOM_FEED_CAPABILITIES, saveCustomFeedPermissions } from '#lib/server/custom-feeds.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  permissions: z.array(z.object({
    capability: z.enum(CUSTOM_FEED_CAPABILITIES),
    usesDefault: z.boolean(),
    allowed: z.boolean()
  }).strict()).length(CUSTOM_FEED_CAPABILITIES.length)
}).strict();

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Custom feed permission overrides are invalid.' }, { status: 400 });
  try {
    const feed = saveCustomFeedPermissions(params.id, parsed.data.permissions);
    return json({ ok: true, permissions: feed.permissions });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Custom feed permissions could not be saved.';
    return json({ error: message }, { status: message === 'Custom feed was not found.' ? 404 : 400 });
  }
};
