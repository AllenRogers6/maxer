import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { authenticateBrowserExtension } from '#lib/server/browser-extension-connections.js';
import { createResumeTailoring, ResumeTailoringError } from '#lib/server/resume-tailorings.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ intensity: z.enum(['standard', 'extreme']).default('standard') }).strict();

export const POST: RequestHandler = async ({ request, params }) => {
  const connection = authenticateBrowserExtension(request);
  if (!connection) return json({ error: 'Invalid or revoked Maxer extension connection.' }, { status: 401 });
  if (!connection.permissions.includes('tailoring:write')) return json({ error: 'This connection does not have permission to generate tailored drafts.' }, { status: 403 });
  if (!z.string().uuid().safeParse(params.id).success) return json({ error: 'Invalid job ID.' }, { status: 400 });
  let body: unknown = {};
  try { body = await request.json(); } catch { /* Standard tailoring is the default. */ }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose standard or extreme tailoring.' }, { status: 400 });
  try {
    return json({ ok: true, tailoring: createResumeTailoring(params.id, parsed.data.intensity) }, { status: 201 });
  } catch (error) {
    if (error instanceof ResumeTailoringError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Resume tailoring could not be generated.' }, { status: 500 });
  }
};
