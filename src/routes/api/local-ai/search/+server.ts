import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { getLocalAiSettings, listHuggingFaceGgufFiles, searchHuggingFaceModels } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  query: z.string().max(80).default(''),
  includeAbliterated: z.boolean().default(false),
  repository: z.string().max(200).optional()
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid model search request.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Check the model search query and discovery options.' }, { status: 400 });

  const settings = getLocalAiSettings();
  if (parsed.data.includeAbliterated && !settings.abliteratedSearchEnabled) {
    return json({ error: 'Enable abliterated model discovery in AI Settings before searching for those models.' }, { status: 403 });
  }

  try {
    if (parsed.data.repository) {
      const repositoryFiles = await listHuggingFaceGgufFiles(parsed.data.repository);
      return json({ repositoryFiles });
    }
    const models = await searchHuggingFaceModels(parsed.data.query, parsed.data.includeAbliterated);
    return json({ models });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Model search could not be completed.' }, { status: 503 });
  }
};
