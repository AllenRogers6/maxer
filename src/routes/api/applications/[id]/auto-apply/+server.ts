import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getApplicationAutoApplyState, runApplicationAutoApply } from '#lib/server/application-auto-apply.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  action: z.enum(['start', 'continue', 'visible']).default('start'),
  accountId: z.string().uuid().optional()
}).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ state: getApplicationAutoApplyState(params.id) });
};

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Choose a valid Auto Apply action.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose start, continue, or open-visible.' }, { status: 400 });
  try {
    const result = await runApplicationAutoApply({
      applicationId: params.id,
      action: parsed.data.action,
      ...(parsed.data.accountId === undefined ? {} : { accountId: parsed.data.accountId })
    });
    return json({ ok: true, ...result });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Auto Apply could not continue.' }, { status: 409 });
  }
};
