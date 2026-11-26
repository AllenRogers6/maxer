import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types.js';

export const POST: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({
    error: 'Maxer no longer downloads or installs model/runtime binaries. Select an existing GGUF model and llama-server executable from Preferences.'
  }, { status: 410 });
};
