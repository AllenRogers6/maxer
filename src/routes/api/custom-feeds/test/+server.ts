import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { CUSTOM_FEED_FORMATS, previewCustomFeed } from '#lib/server/custom-feeds.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  displayName: z.string().trim().min(1).max(120).optional(),
  feedUrl: z.string().trim().url().max(2048),
  feedFormat: z.enum(CUSTOM_FEED_FORMATS)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid feed URL and format.' }, { status: 400 });
  try {
    const result = await previewCustomFeed({
      feedUrl: parsed.data.feedUrl,
      feedFormat: parsed.data.feedFormat,
      ...(parsed.data.displayName !== undefined ? { displayName: parsed.data.displayName } : {})
    });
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
    return json({ error: error instanceof Error ? error.message : 'The feed could not be read.' }, { status: 422 });
  }
};
