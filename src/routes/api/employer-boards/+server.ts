import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { searchEmployerBoardDirectory } from '#lib/server/employer-boards.js';
import type { RequestHandler } from './$types.js';

const querySchema = z.object({
  q: z.string().trim().max(100).optional(),
  provider: z.enum(['all', 'greenhouse', 'lever', 'ashby', 'breezy', 'recruitee', 'teamtailor', 'workday', 'workable', 'personio', 'bamboohr', 'jazzhr', 'rippling', 'paylocity', 'ukg', 'oracle_recruiting', 'successfactors', 'icims', 'neogov', 'career_page']).default('all'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(30),
  verification: z.enum(['all', 'live', 'empty', 'unreachable', 'unverified', 'configured', 'not_configured']).default('all')
}).strict();

export const GET: RequestHandler = ({ locals, url }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  const parsed = querySchema.safeParse(Object.fromEntries(url.searchParams));
  if (!parsed.success) return json({ error: 'Invalid employer board search.' }, { status: 400 });
  return json(searchEmployerBoardDirectory({
    ...(parsed.data.q !== undefined ? { query: parsed.data.q } : {}),
    provider: parsed.data.provider,
    page: parsed.data.page,
    pageSize: parsed.data.pageSize,
    verification: parsed.data.verification
  }));
};
