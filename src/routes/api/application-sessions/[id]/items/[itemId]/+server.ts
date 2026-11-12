import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getApplicationSessionItem, recordManualApplicationSubmission, recordManualNonSubmission, retryApplicationSessionItem, updateApplicationSessionItem } from '#lib/server/application-automation.js';
import type { RequestHandler } from './$types.js';

const schema = z.discriminatedUnion('action', [
  z.object({ action: z.enum(['mark_ready', 'needs_user', 'blocked', 'failed', 'cancel']), message: z.string().max(500).optional() }).strict(),
  z.object({ action: z.literal('retry') }).strict(),
  z.object({ action: z.enum(['record_submitted','record_not_submitted']), confirmed: z.literal(true) }).strict()
]);

export const PATCH: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid application queue update.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a valid queue action.' }, { status: 400 });
  const item = getApplicationSessionItem(params.itemId);
  if (!item || item.sessionId !== params.id) return json({ error: 'Queue item not found.' }, { status: 404 });
  try {
    if (parsed.data.action === 'record_submitted') {
      recordManualApplicationSubmission(params.itemId, parsed.data.confirmed);
    } else if (parsed.data.action === 'record_not_submitted') {
      recordManualNonSubmission(params.itemId, parsed.data.confirmed);
    } else if (parsed.data.action === 'retry') {
      retryApplicationSessionItem(params.itemId);
    } else {
      const status = parsed.data.action === 'mark_ready' ? 'awaiting_approval' : parsed.data.action === 'cancel' ? 'blocked' : parsed.data.action;
      const message = 'message' in parsed.data ? parsed.data.message : undefined;
      updateApplicationSessionItem(params.itemId, status, parsed.data.action === 'cancel' ? 'Cancelled by user' : message);
    }
    return json({ ok: true });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Queue item could not be updated.' }, { status: 409 });
  }
};
