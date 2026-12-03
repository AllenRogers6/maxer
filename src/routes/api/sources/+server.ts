import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addSource, listSources } from '#lib/server/jobs.js';
import { detectEmployerBoardFromUrl } from '#lib/server/source-discovery.js';
import type { RequestHandler } from './$types.js';

const base = {
  displayName: z.string().trim().min(1).max(100)
};
const sourceInputSchema = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('himalayas'), identifier: z.string().trim().toUpperCase().length(2).regex(/^[A-Z]{2}$/) }).strict(),
  z.object({ ...base, kind: z.literal('remotive'), identifier: z.literal('global') }).strict(),
  z.object({ ...base, kind: z.literal('lever'), identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i) }).strict(),
  z.object({ ...base, kind: z.enum(['greenhouse', 'breezy', 'recruitee', 'teamtailor', 'smartrecruiters']), identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9_-]*$/i) }).strict(),
  z.object({ ...base, kind: z.literal('ashby'), identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i) }).strict(),
  z.object({ ...base, kind: z.literal('workday'), identifier: z.string().trim().min(1).max(2048).regex(/^[a-z0-9-]+\.wd\d+\.myworkdayjobs\.com\/[a-z0-9_-]+$/i) }).strict(),
  z.object({ ...base, kind: z.enum(['workable', 'personio']), identifier: z.string().trim().min(1).max(80).regex(/^[a-z0-9][a-z0-9-]{0,79}$/i) }).strict(),
  z.object({ ...base, kind: z.literal('public_page'), identifier: z.string().trim().url().max(2048) }).strict()
]);
const inputSchema = z.union([
  sourceInputSchema,
  z.object({ kind: z.literal('detect_url'), displayName: z.string().trim().min(1).max(100), url: z.string().trim().url().max(2048) }).strict()
]);

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ sources: listSources() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Enter a valid source type, display name, and board identifier.' }, { status: 400 });
  try {
    if (parsed.data.kind === 'detect_url') {
      const detected = detectEmployerBoardFromUrl(parsed.data.url);
      if (!detected) {
        return json({ error: 'This URL is not a supported public ATS board. Use a direct ATS job URL or add a permission-reviewed career page.' }, { status: 422 });
      }
      const created = addSource({
        kind: detected.kind,
        displayName: parsed.data.displayName,
        identifier: detected.identifier,
        enabled: false
      });
      return json({ ok: true, ...created, kind: detected.kind, identifier: detected.identifier, enabled: false }, { status: 201 });
    }
    const created = addSource(parsed.data);
    const enabled = listSources().find((source) => source.id === created.id)?.enabled ?? false;
    return json({ ok: true, ...created, enabled }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to save this source.' }, { status: 409 });
  }
};
