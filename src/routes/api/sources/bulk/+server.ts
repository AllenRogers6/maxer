import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { listSources, updateSourceEnabled } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const schema = z.object({ enabled: z.boolean() }).strict();

export const POST: RequestHandler = ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return request.json().then((body: unknown) => {
    const parsed = schema.safeParse(body);
    if (!parsed.success) return json({ error: 'A boolean enabled state is required.' }, { status: 400 });
    const sources = listSources();
    let updated = 0;
    for (const source of sources) {
      if (source.enabled !== parsed.data.enabled && updateSourceEnabled(source.id, parsed.data.enabled)) updated += 1;
    }
    return json({ ok: true, enabled: parsed.data.enabled, updated, total: sources.length });
  }).catch(() => json({ error: 'Invalid source update request.' }, { status: 400 }));
};
