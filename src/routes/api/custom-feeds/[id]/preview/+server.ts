import { json } from '@sveltejs/kit';
import { getCustomFeed, previewCustomFeed, recordCustomFeedCheck } from '#lib/server/custom-feeds.js';
import type { RequestHandler } from './$types.js';

export const GET: RequestHandler = async ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const feed = getCustomFeed(params.id);
  if (!feed) return json({ error: 'Custom feed was not found.' }, { status: 404 });
  const startedAt = Date.now();
  try {
    const result = await previewCustomFeed({ feedUrl: feed.feedUrl, feedFormat: feed.feedFormat, displayName: feed.displayName });
    recordCustomFeedCheck(feed.id, { checkedAt: new Date().toISOString(), durationMs: Date.now() - startedAt, jobCount: result.jobs.length, detectedFormat: result.detectedFormat, error: null });
    return json({
      ok: true,
      detectedFormat: result.detectedFormat,
      count: result.jobs.length,
      preview: result.jobs.slice(0, 10).map((job) => ({
        title: job.title,
        employerName: job.employerName,
        locationText: job.locationText,
        postedAt: job.postedAt,
        sourceUrl: job.sourceUrl
      }))
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'The feed could not be read.';
    recordCustomFeedCheck(feed.id, { checkedAt: new Date().toISOString(), durationMs: Date.now() - startedAt, jobCount: 0, detectedFormat: null, error: message.slice(0, 250) });
    return json({ error: message }, { status: 422 });
  }
};
