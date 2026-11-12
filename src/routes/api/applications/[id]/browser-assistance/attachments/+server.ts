import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { attachResumeToActiveBrowser, BrowserAssistanceError } from '#lib/server/browser-assistance.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  resumeId: z.string().uuid(),
  attachmentIndex: z.number().int().min(0).max(20)
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid attachment request.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a resume and attachment field.' }, { status: 400 });
  try {
    return json({ ok: true, ...(await attachResumeToActiveBrowser(params.id, parsed.data.resumeId, parsed.data.attachmentIndex)) });
  } catch (error) {
    if (error instanceof BrowserAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: error instanceof Error ? error.message : 'The resume could not be attached.' }, { status: 409 });
  }
};
