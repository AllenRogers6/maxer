import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { startLocalAiInstall } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  kind: z.enum(['recommended', 'runtime', 'model']),
  modelId: z.string().min(1).max(80).optional()
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid installation request.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success || (parsed.data.kind !== 'runtime' && !parsed.data.modelId)) {
    return json({ error: 'Choose a recommended model and installation action.' }, { status: 400 });
  }
  try {
    const install = await startLocalAiInstall(parsed.data.kind, parsed.data.modelId);
    return json({ ok: true, install }, { status: 202 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Local AI installation could not start.' }, { status: 409 });
  }
};
