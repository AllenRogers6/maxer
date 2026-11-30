import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { recordJobDecision } from '#lib/server/job-decisions.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  decision: z.enum(['interested', 'apply', 'pass', 'revisit']),
  reason: z.string().trim().max(500).optional()
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (Number.isFinite(contentLength) && contentLength > 4096) {
    return json({ error: 'Request body is too large.' }, { status: 413 });
  }

  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > 4096) return json({ error: 'Request body is too large.' }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return json({ error: 'Invalid request body.' }, { status: 400 });
  }

  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a valid decision and provide a reason no longer than 500 characters.' }, { status: 400 });

  try {
    const result = recordJobDecision(params.id, parsed.data.decision, parsed.data.reason);
    if (!result) return json({ error: 'Job was not found.' }, { status: 404 });
    return json({ ok: true, ...result });
  } catch (error) {
    return json({
      error: error instanceof Error ? error.message : 'The job decision could not be saved.'
    }, { status: 409 });
  }
};
