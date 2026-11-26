import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { adoptLocalAiFiles, discoverLocalAiFiles } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  modelPath: z.string().min(1).max(4096).optional(),
  runtimePath: z.string().min(1).max(4096).optional()
}).strict().refine((value) => Boolean(value.modelPath || value.runtimePath));

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ files: discoverLocalAiFiles() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid local AI selection.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Select a discovered GGUF model or llama-server executable.' }, { status: 400 });
  try {
    const settings = await adoptLocalAiFiles({
      ...(parsed.data.modelPath ? { modelPath: parsed.data.modelPath } : {}),
      ...(parsed.data.runtimePath ? { runtimePath: parsed.data.runtimePath } : {})
    });
    return json({ ok: true, settings });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Local AI files could not be adopted.' }, { status: 400 });
  }
};
