import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getLocalAiOverview, updateLocalAiSettings, type LocalAiSettings } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

const settingsSchema = z.object({
  provider: z.enum(['local', 'openai']).optional(),
  enabled: z.boolean().optional(),
  modelId: z.string().min(1).max(80).optional(),
  customModelPath: z.string().max(4096).optional(),
  customModelName: z.string().max(80).optional(),
  runtimePath: z.string().max(4096).optional(),
  performanceMode: z.enum(['low-memory', 'balanced', 'full-power']).optional(),
  contextTokens: z.number().int().refine((value) => [2048, 4096, 8192, 16384, 32768].includes(value)).optional(),
  threads: z.number().int().min(1).max(64).nullable().optional(),
  gpuLayers: z.number().int().min(-1).max(999).optional(),
  maxMemoryPercent: z.number().int().min(25).max(90).optional(),
  searchEnabled: z.boolean().optional(),
  searchEndpoint: z.string().max(2048).optional()
}).strict().refine((value) => Object.keys(value).length > 0);

export const GET: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ overview: await getLocalAiOverview() });
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid settings.' }, { status: 400 }); }
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Check the local AI model, resource, runtime, and search settings.' }, { status: 400 });
  try {
    const patch = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined)) as Partial<LocalAiSettings>;
    updateLocalAiSettings(patch);
    return json({ ok: true, overview: await getLocalAiOverview() });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Local AI settings could not be saved.' }, { status: 400 });
  }
};
