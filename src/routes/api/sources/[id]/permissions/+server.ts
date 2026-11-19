import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { SOURCE_JOB_CAPABILITIES } from '#lib/server/source-adapter.js';
import { saveSourceCapabilityOverrides } from '#lib/server/source-access.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  capabilities: z.array(z.object({
    capability: z.enum(SOURCE_JOB_CAPABILITIES),
    usesDefault: z.boolean(),
    allowed: z.boolean()
  }).strict()).min(1).max(SOURCE_JOB_CAPABILITIES.length)
}).strict();

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'The source permission overrides are invalid.' }, { status: 400 });
  try {
    return json({ ok: true, policy: saveSourceCapabilityOverrides(params.id, parsed.data.capabilities) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Source permissions could not be saved.';
    return json({ error: message }, { status: message === 'Source configuration was not found.' ? 404 : 400 });
  }
};
