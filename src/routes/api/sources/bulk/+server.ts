import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listSources, updateSourceEnabled } from '#lib/server/jobs.js';
import { listCustomFeeds, updateCustomFeed } from '#lib/server/custom-feeds.js';
import { listEmployerBoardDirectory, setEmployerBoardsEnabled } from '#lib/server/employer-boards.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ enabled: z.boolean() }).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid source update request.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'A boolean enabled state is required.' }, { status: 400 });

  const enabled = parsed.data.enabled;
  const directory = listEmployerBoardDirectory();
  const boardResult = setEmployerBoardsEnabled(directory, enabled);
  const processedSourceIds = new Set(boardResult.sourceIds);
  const sources = listSources().filter((source) => !processedSourceIds.has(source.id));
  const feeds = listCustomFeeds();
  let updated = boardResult.updated;
  let unchanged = boardResult.unchanged;
  const skipped = [...boardResult.skipped];
  let skippedCount = boardResult.skippedCount;

  for (const source of sources) {
    if (source.enabled === enabled) {
      unchanged += 1;
      continue;
    }
    try {
      if (updateSourceEnabled(source.id, enabled)) updated += 1;
      else unchanged += 1;
    } catch (error) {
      skippedCount += 1;
      if (skipped.length < 100) skipped.push({
        name: source.displayName,
        reason: error instanceof Error ? error.message : 'Source update was rejected.'
      });
    }
  }
  for (const feed of feeds) {
    if (feed.enabled === enabled) {
      unchanged += 1;
      continue;
    }
    try {
      if (updateCustomFeed(feed.id, { enabled })) updated += 1;
      else unchanged += 1;
    } catch (error) {
      skippedCount += 1;
      if (skipped.length < 100) skipped.push({
        name: feed.displayName,
        reason: error instanceof Error ? error.message : 'Feed update was rejected.'
      });
    }
  }
  return json({
    ok: true,
    enabled,
    updated,
    unchanged,
    total: directory.length + sources.length + feeds.length,
    skippedCount,
    skipped
  });
};
