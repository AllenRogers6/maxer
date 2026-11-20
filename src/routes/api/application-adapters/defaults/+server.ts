import { json } from '@sveltejs/kit';
import { z } from 'zod';
import {
  APPLICATION_CAPABILITIES,
  getApplicationPermissionDefaults,
  saveApplicationPermissionDefaults
} from '#lib/server/application-automation.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  capabilities: z.array(z.enum(APPLICATION_CAPABILITIES)).max(APPLICATION_CAPABILITIES.length)
    .refine((capabilities) => new Set(capabilities).size === capabilities.length)
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ capabilities: getApplicationPermissionDefaults() });
};

export const PUT: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid employer permission defaults.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose valid, unique employer permission defaults.' }, { status: 400 });
  try {
    return json({ ok: true, capabilities: saveApplicationPermissionDefaults(parsed.data.capabilities) });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Employer permission defaults could not be saved.' }, { status: 400 });
  }
};
