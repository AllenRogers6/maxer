import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { BrowserAssistanceError, setApplicationBrowserAssistanceUrl } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({ url: z.string().trim().min(1).max(2048) }).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid Greenhouse or Lever application-page URL.' }, { status: 400 });

  try {
    return json({ ok: true, url: setApplicationBrowserAssistanceUrl(params.id, parsed.data.url) });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'The application page URL could not be saved.' }, { status: 503 });
  }
};
