import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listSources, updateSourceEnabled } from '#lib/server/jobs.js';
import { listCustomFeeds, updateCustomFeed } from '#lib/server/custom-feeds.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ enabled: z.boolean() }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid source update request.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'A boolean enabled state is required.' }, { status: 400 });

  const sources = listSources();
  const feeds = listCustomFeeds();
  let updated = 0;
  const skipped: Array<{ name: string; reason: string }> = [];
  for (const source of sources) {
    if (source.enabled === parsed.data.enabled) continue;
    try {
      if (updateSourceEnabled(source.id, parsed.data.enabled)) updated += 1;
    } catch (error) {
      skipped.push({ name: source.displayName, reason: error instanceof Error ? error.message : 'Source update was rejected.' });
    }
  }
  for (const feed of feeds) {
    if (feed.enabled === parsed.data.enabled) continue;
    try {
      if (updateCustomFeed(feed.id, { enabled: parsed.data.enabled })) updated += 1;
    } catch (error) {
      skipped.push({ name: feed.displayName, reason: error instanceof Error ? error.message : 'Feed update was rejected.' });
    }
  }
  return json({
    ok: true,
    enabled: parsed.data.enabled,
    updated,
    total: sources.length + feeds.length,
    skipped
  });
};
