import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { APPLICATION_CAPABILITIES, listApplicationAdapters, saveApplicationAdapter } from '#lib/server/application-automation.js';
import { APPLICATION_ADAPTER_IDS } from '#lib/application-adapters.js';
import { ApplicationAdapterMappingConfigSchema } from '#lib/application-adapter-config.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  platformId: z.enum(APPLICATION_ADAPTER_IDS),
  employerName: z.string().trim().min(1).max(160),
  host: z.string().trim().min(1).max(253),
  evidenceUrl: z.string().url().max(2048).nullable().optional(),
  permissionNotes: z.string().max(2000).nullable().optional(),
  mappingConfig: ApplicationAdapterMappingConfigSchema.optional(),
  capabilities: z.array(z.enum(APPLICATION_CAPABILITIES)).max(APPLICATION_CAPABILITIES.length),
  inheritPermissionDefaults: z.boolean().optional(),
  permissionConfirmed: z.boolean(),
  maxDailySubmissions: z.number().int().min(1).max(25).optional(),
  maxConcurrency: z.number().int().min(1).max(2).optional()
}).strict();

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ adapters: listApplicationAdapters() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid permission record.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Review the adapter fields and permitted capabilities.' }, { status: 400 });
  const { mappingConfig, ...adapterInput } = parsed.data;
  try {
    const adapter = saveApplicationAdapter({
      ...adapterInput,
      evidenceUrl: parsed.data.evidenceUrl ?? null,
      permissionNotes: parsed.data.permissionNotes ?? null,
      ...(mappingConfig ? { mappingConfig } : {}),
      maxDailySubmissions: parsed.data.maxDailySubmissions ?? 3,
      maxConcurrency: parsed.data.maxConcurrency ?? 1
    });
    return json({ ok: true, adapter }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'The adapter could not be saved.' }, { status: 409 });
  }
};
