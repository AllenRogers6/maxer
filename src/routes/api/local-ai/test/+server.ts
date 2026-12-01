import { json } from '@sveltejs/kit';
import { getLocalAiSettings, testExternalAiProvider, testLocalAi } from '#lib/server/local-ai.js';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = async ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  try {
    return json(getLocalAiSettings().provider === 'openai'
      ? await testExternalAiProvider()
      : await testLocalAi());
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'AI provider test failed.' }, { status: 503 });
  }
};
