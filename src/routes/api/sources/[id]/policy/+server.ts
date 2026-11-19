import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { SOURCE_ACCESS_STATUSES, SOURCE_JOB_CAPABILITIES, SOURCE_PERMISSION_BASES } from '#lib/server/source-adapter.js';
import { getSourceAccessPolicy, saveSourceAccessPolicy } from '#lib/server/source-access.js';
import type { RequestHandler } from './$types.js';

const httpsUrl = z.string().url().max(2048).refine((value) => {
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}).nullable();

const schema = z.object({
  status: z.enum(SOURCE_ACCESS_STATUSES),
  evidenceUrl: httpsUrl,
  termsUrl: httpsUrl,
  attributionText: z.string().trim().max(1000).nullable(),
  retentionDays: z.number().int().min(1).max(3650).nullable(),
  requestsPerMinute: z.number().int().min(1).max(120),
  maxPages: z.number().int().min(1).max(100),
  reviewNotes: z.string().trim().max(4000).nullable(),
  approvalExpiresAt: z.string().max(40).nullable().default(null),
  capabilities: z.array(z.object({
    capability: z.enum(SOURCE_JOB_CAPABILITIES),
    allowed: z.boolean(),
    usesDefault: z.boolean().optional(),
    permissionBasis: z.enum(SOURCE_PERMISSION_BASES).nullable(),
    evidenceUrl: httpsUrl
  }).strict()).max(20)
}).strict();

export const GET: RequestHandler = ({ locals, params }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const policy = getSourceAccessPolicy(params.id);
  if (!policy) return json({ error: 'Source was not found.' }, { status: 404 });
  return json({ policy });
};

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'The source access policy is invalid.' }, { status: 400 });
  try {
    return json({ ok: true, policy: saveSourceAccessPolicy(params.id, parsed.data) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unable to save the source access policy.';
    return json({ error: message }, { status: message === 'Source configuration was not found.' ? 404 : 400 });
  }
};
