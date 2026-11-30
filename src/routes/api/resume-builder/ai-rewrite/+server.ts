import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { AiAssistanceError, rewriteResumeBuilderSection } from '#lib/server/ai-document-assistance.js';
import { getDatabase } from '#lib/server/db/index.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';

const schema = z.object({
  sectionId: z.string().regex(/^(summary|skills|experience|education|certifications|projects|volunteer|awards|languages|custom-[a-z0-9-]{1,40})$/),
  sectionTitle: z.string().trim().min(1).max(80),
  content: z.string().trim().min(1).max(12000),
  instruction: z.string().trim().min(5).max(1500),
  jobPostingId: z.string().trim().min(1).max(128).optional(),
  selectionOnly: z.boolean().optional(),
  consent: z.literal(true)
}).strict();

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({ error: 'Select a section, describe the change, and explicitly consent before sending it to AI.' }, { status: 400 });
  const profile = getConfirmedResumeProfile();
  if (!profile) return json({ error: 'A confirmed resume profile is required for fact-checked AI editing.' }, { status: 409 });

  let job: { title: string; employerName: string; description: string } | null = null;
  if (parsed.data.jobPostingId) {
    const row = getDatabase().sqlite.prepare(
      'SELECT j.title, j.employer_name AS employerName, j.description_text AS description ' +
      'FROM job_postings j LEFT JOIN applications a ON a.job_posting_id = j.id ' +
      'LEFT JOIN job_dispositions d ON d.job_posting_id = j.id ' +
      'WHERE j.id = ? AND (a.id IS NOT NULL OR d.state IN (\'saved\', \'applied\')) LIMIT 1'
    ).get(parsed.data.jobPostingId) as { title: string; employerName: string; description: string | null } | undefined;
    if (!row) return json({ error: 'That job is not in your saved or application history.' }, { status: 404 });
    job = { title: row.title, employerName: row.employerName, description: row.description ?? '' };
  }

  try {
    const result = await rewriteResumeBuilderSection({
      sectionId: parsed.data.sectionId,
      sectionTitle: parsed.data.sectionTitle,
      content: parsed.data.content,
      instruction: parsed.data.instruction,
      ...(parsed.data.selectionOnly !== undefined ? { selectionOnly: parsed.data.selectionOnly } : {}),
      profile: profile as unknown as Record<string, unknown>,
      job
    });
    return json({ ...result, changed: true });
  } catch (error) {
    if (error instanceof AiAssistanceError) return json({
      error: error.message,
      ...(error.code ? { code: error.code } : {})
    }, { status: error.status });
    return json({ error: 'AI assistance failed. Your local resume draft has not been changed.' }, { status: 502 });
  }
};
