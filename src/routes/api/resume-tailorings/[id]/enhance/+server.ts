import { json } from '@sveltejs/kit';
import { z } from 'zod';
import type { RequestHandler } from './$types.js';
import { AiAssistanceError, rewriteResumeBuilderSection } from '#lib/server/ai-document-assistance.js';
import { getDatabase } from '#lib/server/db/index.js';

const sectionIds = [
  'summary', 'experience', 'skills', 'education', 'certifications',
  'projects', 'volunteer', 'awards', 'languages'
] as const;

const sectionMap = {
  summary: { field: 'summary', title: 'Professional summary' },
  experience: { field: 'experience', title: 'Work experience' },
  skills: { field: 'skills', title: 'Skills' },
  education: { field: 'education', title: 'Education' },
  certifications: { field: 'certifications', title: 'Certifications and licenses' },
  projects: { field: 'projects', title: 'Projects and selected work' },
  volunteer: { field: 'volunteerExperience', title: 'Volunteer experience' },
  awards: { field: 'awards', title: 'Awards and honors' },
  languages: { field: 'languages', title: 'Languages' }
} satisfies Record<(typeof sectionIds)[number], { field: string; title: string }>;

const schema = z.object({
  sections: z.array(z.enum(sectionIds)).min(1).max(sectionIds.length)
    .refine((sections) => new Set(sections).size === sections.length, 'Select each section only once.'),
  instruction: z.string().trim().min(5).max(1200),
  consent: z.literal(true)
}).strict();

interface TailoringRow {
  status: 'draft' | 'confirmed';
  source_profile_json: string;
  job_snapshot_json: string;
  content_json: string;
}

interface TailoringJobSnapshot {
  title: string;
  employerName: string;
  descriptionText?: string | null;
}

export const POST: RequestHandler = async ({ locals, params, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });

  let body: unknown;
  try { body = await request.json(); }
  catch { return json({ error: 'Choose at least one resume section and explicitly approve the AI request.' }, { status: 400 }); }

  const parsed = schema.safeParse(body);
  if (!parsed.success) return json({
    error: 'Choose one or more sections, enter an editing direction, and explicitly approve the AI request.'
  }, { status: 400 });

  const row = getDatabase().sqlite.prepare(
    'SELECT status, source_profile_json, job_snapshot_json, content_json FROM resume_tailorings WHERE id = ?'
  ).get(params.id) as TailoringRow | undefined;
  if (!row) return json({ error: 'Tailored resume not found.' }, { status: 404 });
  if (row.status !== 'draft') return json({ error: 'Only a draft can receive AI suggestions. Create a new draft to continue.' }, { status: 409 });
  if (!row.source_profile_json || row.source_profile_json === '{}') {
    return json({ error: 'The saved source profile was removed by your retention settings. Generate a new draft from your current confirmed profile before using AI.' }, { status: 409 });
  }

  let profile: Record<string, unknown>;
  let job: TailoringJobSnapshot;
  let content: Record<string, unknown>;
  try {
    profile = JSON.parse(row.source_profile_json) as Record<string, unknown>;
    job = JSON.parse(row.job_snapshot_json) as TailoringJobSnapshot;
    content = JSON.parse(row.content_json) as Record<string, unknown>;
  } catch {
    return json({ error: 'The saved resume source snapshot is invalid. Reload or generate a new draft.' }, { status: 409 });
  }
  if (!profile || typeof profile !== 'object' || !String(profile.fullName ?? '').trim()) {
    return json({ error: 'The saved source profile is incomplete. Generate a new draft from your confirmed profile.' }, { status: 409 });
  }
  if (!job || typeof job.title !== 'string' || typeof job.employerName !== 'string') {
    return json({ error: 'The saved job snapshot is incomplete. Generate a new draft from the job posting.' }, { status: 409 });
  }

  const suggestions: Array<{
    section: (typeof sectionIds)[number];
    field: string;
    title: string;
    before: string;
    after: string;
    provider: string;
  }> = [];

  const failures: Array<{ section: (typeof sectionIds)[number]; error: string; code?: string }> = [];
  const statuses: number[] = [];

  for (const section of parsed.data.sections) {
    const definition = sectionMap[section];
    const before = String(content[definition.field] ?? '');
    try {
      if (!before.trim()) {
        throw new AiAssistanceError('This section has no source content. Add details to the confirmed profile before enhancing it.', 400, 'empty_source_section');
      }
      // oxlint-disable-next-line eslint/no-await-in-loop -- keep provider calls sequential and bound concurrent AI work.
      const result = await rewriteResumeBuilderSection({
        sectionId: section,
        sectionTitle: definition.title,
        content: before,
        instruction: parsed.data.instruction,
        profile,
        job: {
          title: job.title,
          employerName: job.employerName,
          description: job.descriptionText ?? ''
        }
      });
      suggestions.push({
        section,
        field: definition.field,
        title: definition.title,
        before,
        after: result.content,
        provider: result.provider
      });
    } catch (cause) {
      const failure = cause instanceof AiAssistanceError
        ? cause
        : new AiAssistanceError('AI could not enhance this section. Your original content is unchanged.', 502, 'section_enhancement_failed');
      failures.push({ section, error: failure.message, ...(failure.code ? { code: failure.code } : {}) });
      statuses.push(failure.status);
    }
  }

  const completedSections = suggestions.map((item) => item.section);
  if (suggestions.length) {
    return json({ suggestions, failures, completedSections }, { headers: { 'cache-control': 'private, no-store' } });
  }
  const status = statuses.some((value) => value >= 500)
    ? Math.max(...statuses.filter((value) => value >= 500))
    : statuses[0] ?? 422;
  return json({
    error: failures[0]?.error ?? 'No selected section could be enhanced.',
    failures,
    completedSections
  }, { status, headers: { 'cache-control': 'private, no-store' } });
};
