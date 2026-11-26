import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getSearchPreferences, updateApplicationPreparationPreferences } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  autoTailorApplications: z.boolean(),
  browserHeadless: z.boolean(),
  browserChannel: z.enum(['chromium', 'chrome', 'msedge']).optional(),
  browserTorEnabled: z.boolean().optional(),
  browserTorPort: z.number().int().min(1).max(65535).optional(),
  autoUseReviewedApplicationAnswers: z.boolean(),
  browserDebugEnabled: z.boolean().optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const preferences = getSearchPreferences();
  return json({
    preferences: {
      autoTailorApplications: preferences.autoTailorApplications,
      browserHeadless: preferences.browserHeadless,
      browserChannel: preferences.browserChannel ?? 'chromium',
      browserTorEnabled: preferences.browserTorEnabled ?? false,
      browserTorPort: preferences.browserTorPort ?? 9050,
      autoUseReviewedApplicationAnswers: preferences.autoUseReviewedApplicationAnswers,
      browserDebugEnabled: preferences.browserDebugEnabled
    }
  }, { headers: { 'cache-control': 'no-store' } });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid application preparation settings.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose valid Auto Apply settings.' }, { status: 400 });
  try {
    const {
      browserDebugEnabled,
      browserChannel,
      browserTorEnabled,
      browserTorPort,
      ...basePreferences
    } = parsed.data;
    const preferences = updateApplicationPreparationPreferences({
      ...basePreferences,
      ...(browserChannel === undefined ? {} : { browserChannel }),
      ...(browserTorEnabled === undefined ? {} : { browserTorEnabled }),
      ...(browserTorPort === undefined ? {} : { browserTorPort }),
      ...(browserDebugEnabled === undefined ? {} : { browserDebugEnabled })
    });
    return json({ ok: true, preferences });
  } catch {
    return json({ error: 'Application preparation settings could not be saved.' }, { status: 500 });
  }
};
