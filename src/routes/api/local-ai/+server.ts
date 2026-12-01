import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { detectLocalAiHardware, getLocalAiOverview, startLocalAiInstall, updateLocalAiSettings } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

const settingsSchema = z.object({
  provider: z.enum(['local', 'openai']).optional(),
  providerApiBaseUrl: z.string().max(300).optional(),
  providerModel: z.string().max(120).optional(),
  providerApiKey: z.string().max(512).optional(),
  clearProviderApiKey: z.boolean().optional(),
  providerApiKeyConfigured: z.boolean().optional(),
  enabled: z.boolean().optional(),
  modelId: z.string().min(1).max(80).optional(),
  customModelPath: z.string().max(4096).optional(),
  customModelName: z.string().max(80).optional(),
  customModelSha256: z.string().regex(/^[a-fA-F0-9]{64}$/).or(z.literal('')).optional(),
  runtimePath: z.string().max(4096).optional(),
  runtimeSha256: z.string().regex(/^[a-fA-F0-9]{64}$/).or(z.literal('')).optional(),
  performanceMode: z.enum(['low-memory', 'balanced', 'full-power']).optional(),
  contextTokens: z.number().int().refine((value) => [2048, 4096, 8192, 16384, 32768].includes(value)).optional(),
  threads: z.number().int().min(1).max(64).nullable().optional(),
  gpuLayers: z.number().int().min(-1).max(999).optional(),
  maxMemoryPercent: z.number().int().min(25).max(90).optional(),
  reasoningEffort: z.enum(['quick', 'balanced', 'deep']).optional(),
  maxOutputTokens: z.number().int().refine((value) => [1024, 2048, 4096, 8192, 12000].includes(value)).optional(),
  temperature: z.number().min(0).max(1).optional(),
  topP: z.number().min(0.1).max(1).optional(),
  repeatPenalty: z.number().min(1).max(1.5).optional(),
  includeJobDescription: z.boolean().optional(),
  includeExperience: z.boolean().optional(),
  includeSkills: z.boolean().optional(),
  includeEducation: z.boolean().optional(),
  includeCertifications: z.boolean().optional(),
  includeProjects: z.boolean().optional(),
  includeVolunteerExperience: z.boolean().optional(),
  includeAwards: z.boolean().optional(),
  includeLanguages: z.boolean().optional(),
  allowResumeSummaryEditing: z.boolean().optional(),
  allowResumeExperienceEditing: z.boolean().optional(),
  allowResumeSkillsEditing: z.boolean().optional(),
  allowCoverLetterEditing: z.boolean().optional(),
  abliteratedSearchEnabled: z.boolean().optional(),
  searchEnabled: z.boolean().optional(),
  searchEndpoint: z.string().max(2048).optional()
}).strict().refine((value) => Object.keys(value).length > 0);

export const GET: RequestHandler = async ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  if (url.searchParams.get('refreshHardware') === '1') await detectLocalAiHardware(true);
  return json({ overview: await getLocalAiOverview() }, {
    headers: { 'cache-control': 'no-store' }
  });
};


const installSchema = z.object({
  kind: z.enum(['recommended', 'runtime', 'model', 'embedding', 'embedding-model']),
  modelId: z.string().min(1).max(80).optional(),
  enableJobMatching: z.boolean().optional()
}).strict().refine((value) => value.kind !== 'model' || Boolean(value.modelId));

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid local AI installation request.' }, { status: 400 }); }
  const parsed = installSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a supported installation type and model.' }, { status: 400 });
  try {
    const install = await startLocalAiInstall(parsed.data.kind, parsed.data.modelId, {
      enableJobMatching: parsed.data.enableJobMatching ?? false
    });
    return json({ install }, { status: 202 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Local AI installation could not start.' }, { status: 400 });
  }
};

export const PATCH: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid settings.' }, { status: 400 }); }
  const parsed = settingsSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Check the local AI model, resource, runtime, and search settings.' }, { status: 400 });
  try {
    const patch = Object.fromEntries(Object.entries(parsed.data).filter(([, value]) => value !== undefined)) as Parameters<typeof updateLocalAiSettings>[0];
    await updateLocalAiSettings(patch);
    return json({ ok: true, overview: await getLocalAiOverview() });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Local AI settings could not be saved.' }, { status: 400 });
  }
};
