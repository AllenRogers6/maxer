import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { AiAssistanceError, getAiProviderInfo, improveDocument } from '#lib/server/ai-document-assistance.js';

const schema = z.object({
  documentType: z.enum(['resume', 'cover_letter']),
  documentId: z.string().uuid(),
  consent: z.literal(true)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Explicit consent is required before sending document data to the AI provider.' }, { status: 400 });
  try {
    const content = await improveDocument(parsed.data.documentType, parsed.data.documentId);
    return json({ content, provider: getAiProviderInfo().label, changed: true });
  } catch (error) {
    if (error instanceof AiAssistanceError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'AI assistance failed. Your local draft has not been changed.' }, { status: 502 });
  }
};
