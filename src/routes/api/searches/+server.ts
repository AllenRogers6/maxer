import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { runSearch } from '#lib/server/jobs.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  searchQuery: z.string().trim().max(120).optional(),
  locationLabel: z.string().trim().max(100).optional()
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown = {};
  if (request.body) {
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid request body.' }, { status: 400 });
    }
  }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Search query or location is invalid.' }, { status: 400 });

  try {
    return json(await runSearch({
      ...(parsed.data.searchQuery !== undefined ? { searchQuery: parsed.data.searchQuery } : {}),
      ...(parsed.data.locationLabel !== undefined ? { locationLabel: parsed.data.locationLabel } : {})
    }));
  } catch {
    return json({ error: 'Search could not be completed.' }, { status: 500 });
  }
};
