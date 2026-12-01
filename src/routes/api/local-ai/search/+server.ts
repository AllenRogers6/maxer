import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { detectLocalAiHardware, estimateLocalAiModelResources, getLocalAiSettings, listHuggingFaceGgufFiles, searchHuggingFaceModels } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({
  query: z.string().max(80).default(''),
  includeAbliterated: z.boolean().default(false),
  cursor: z.string().max(4096).optional(),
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
      const [repositoryFiles, hardware] = await Promise.all([
        listHuggingFaceGgufFiles(parsed.data.repository),
        detectLocalAiHardware()
      ]);
      return json({
        repositoryFiles: {
          ...repositoryFiles,
          files: repositoryFiles.files.map((file) => ({
            ...file,
            ...estimateLocalAiModelResources(file.sizeBytes, hardware)
          }))
        }
      });
    }
    const page = await searchHuggingFaceModels(parsed.data.query, parsed.data.includeAbliterated, parsed.data.cursor);
    return json(page);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Model search could not be completed.' }, { status: 503 });
  }
};
