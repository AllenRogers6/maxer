import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addCustomFeed, CUSTOM_FEED_FORMATS, CUSTOM_FEED_PERMISSION_BASES, listCustomFeeds } from '#lib/server/custom-feeds.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  displayName: z.string().trim().min(1).max(120),
  feedUrl: z.string().trim().url().max(2048),
  feedFormat: z.enum(CUSTOM_FEED_FORMATS),
  permissionBasis: z.enum(CUSTOM_FEED_PERMISSION_BASES),
  termsUrl: z.string().trim().url().max(2048),
  accessConfirmed: z.literal(true)
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ feeds: listCustomFeeds() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a feed name, valid HTTPS feed and terms URLs, format, permission basis, and access confirmation.' }, { status: 400 });
  try {
    return json({ ok: true, feed: addCustomFeed(parsed.data) }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save this feed.';
    return json({ error: message }, { status: 400 });
  }
};
