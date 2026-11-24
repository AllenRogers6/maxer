import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { createCoverLetter, CoverLetterError } from '#lib/server/cover-letters.js';

const optionsSchema = z.object({
  tone: z.enum(['formal', 'conversational']).default('formal'),
  targetWords: z.union([z.literal(250), z.literal(300), z.literal(350)]).default(300),
  evidenceEntryIds: z.array(z.string().min(1).max(128)).min(2).max(3).optional()
}).strict();

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown = {};
  const raw = await request.text();
  if (raw.trim()) {
    try { body = JSON.parse(raw); }
    catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  }
  const parsed = optionsSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Choose a supported cover-letter tone and length.' }, { status: 400 });
  try {
    return json({ coverLetter: createCoverLetter(params.id, {
      tone: parsed.data.tone,
      targetWords: parsed.data.targetWords,
      ...(parsed.data.evidenceEntryIds === undefined ? {} : { evidenceEntryIds: parsed.data.evidenceEntryIds })
    }) }, { status: 201, headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof CoverLetterError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Cover letter could not be generated.' }, { status: 500 });
  }
};
