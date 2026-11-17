import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addManualJob, addSource } from '#lib/server/jobs.js';
import { getDatabase } from '#lib/server/db/index.js';
import { importJobPostingFromUrl } from '#lib/server/public-pages.js';
import { detectEmployerBoardFromUrl } from '#lib/server/source-discovery.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({
  url: z.string().trim().url().max(2048),
  employerName: z.string().trim().max(200).default('')
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Paste a valid HTTPS job-posting URL.' }, { status: 400 });
  try {
    const job = await importJobPostingFromUrl(parsed.data.url, parsed.data.employerName || 'User-imported employer');
    const url = job.sourceUrl ?? parsed.data.url;
    const saved = addManualJob({
      title: job.title,
      employerName: job.employerName,
      locationText: job.locationText ?? '',
      url,
      descriptionText: job.descriptionText ?? undefined
    });
    const detected = detectEmployerBoardFromUrl(job.applyUrl ?? url) ?? detectEmployerBoardFromUrl(url);
    let discoveredBoard: { kind: string; identifier: string; enabled: false } | null = null;
    if (detected) {
      const exists = getDatabase().sqlite
        .prepare('SELECT id FROM source_configurations WHERE kind = ? AND lower(identifier) = lower(?)')
        .get(detected.kind, detected.identifier);
      if (!exists) {
        try {
          addSource({ kind: detected.kind, displayName: job.employerName, identifier: detected.identifier, enabled: false });
          discoveredBoard = { ...detected, enabled: false };
        } catch {
          // The posting remains imported if the optional board discovery cannot be saved.
        }
      }
    }
    return json({ ok: true, id: saved.id, job, discoveredBoard }, { status: 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Unable to import this job posting.' }, { status: 422 });
  }
};
