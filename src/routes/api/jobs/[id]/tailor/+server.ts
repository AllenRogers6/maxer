import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { createResumeTailoring, ResumeTailoringError } from '#lib/server/resume-tailorings.js';
import { getApplicationWorkflowPreferences, saveApplicationWorkflowPreferences } from '#lib/server/application-workflow-preferences.js';

const schema = z.object({ intensity: z.enum(['standard', 'extreme']).default('standard'), template: z.enum(['ats', 'modern', 'compact', 'executive']).optional() }).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown = {};
  try { body = await request.json(); } catch { /* An empty request uses standard tailoring. */ }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose standard or extreme tailoring.' }, { status: 400 });
  try {
    const template = parsed.data.template ?? getApplicationWorkflowPreferences().lastTemplate;
    const tailoring = createResumeTailoring(params.id, parsed.data.intensity, 'draft', template);
    if (parsed.data.template !== undefined) saveApplicationWorkflowPreferences({ lastTemplate: template });
    return json({ tailoring }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume tailoring could not be generated.' }, { status: 500 });
  }
};
