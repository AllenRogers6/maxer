import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createApplication, createApplications, getSearchPreferences, listApplications } from '#lib/server/jobs.js';
import { createResumeTailoring, listResumeTailorings, ResumeTailoringError } from '#lib/server/resume-tailorings.js';
import { getApplicationPreparationReview, saveApplicationPreparation } from '#lib/server/application-preparation.js';
import { trackAnalyticsEvent } from '#lib/server/analytics.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.union([
  z.object({ jobId: z.string().uuid() }).strict(),
  z.object({ jobIds: z.array(z.string().uuid()).min(1).max(25).refine((ids) => new Set(ids).size === ids.length, 'Duplicate job IDs are not allowed.') }).strict()
]);

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ applications: listApplications() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'Provide a valid job ID or select between 1 and 25 unique jobs.' }, { status: 400 });
  try {
    if ('jobIds' in parsed.data) {
      const created = createApplications(parsed.data.jobIds);
      const autoTailor = getSearchPreferences().autoTailorApplications;
      const applications: Array<{
        id: string; jobId: string; existing: boolean;
        autoTailoring?: { id: string; status: string; generated: boolean };
        autoTailoringError?: string;
      }> = [];
      for (const application of created) {
        if (!application.existing) trackAnalyticsEvent('job_application_created', application.jobId, { origin: 'bulk-job-tracker' });
        let autoTailoring: { id: string; status: string; generated: boolean } | undefined;
        let autoTailoringError: string | undefined;
        if (autoTailor && !application.existing) {
          try {
            const existingTailoring = listResumeTailorings(application.jobId).find((item) => !item.stale.isStale && item.status === 'confirmed') ?? null;
            const tailoring = existingTailoring ?? createResumeTailoring(application.jobId, 'standard', 'confirmed');
            const preparation = getApplicationPreparationReview(application.id);
            if (!preparation.selection.resumeId && !preparation.selection.tailoringId) {
              saveApplicationPreparation(application.id, {
                resumeId: null,
                tailoringId: tailoring.id,
                coverLetterId: preparation.selection.coverLetterId,
                attachmentIds: preparation.selection.attachmentIds
              });
            }
            autoTailoring = { id: tailoring.id, status: tailoring.status, generated: existingTailoring === null };
          } catch (error) {
            autoTailoringError = error instanceof ResumeTailoringError
              ? error.message
              : 'Automatic resume tailoring could not be completed. Confirm your profile and review the job posting.';
          }
        }
        applications.push({ ...application, ...(autoTailoring ? { autoTailoring } : {}), ...(autoTailoringError ? { autoTailoringError } : {}) });
      }
      const createdCount = applications.filter((application) => !application.existing).length;
      return json({ ok: true, applications, createdCount, existingCount: applications.length - createdCount }, { status: createdCount ? 201 : 200 });
    }
    const application = createApplication(parsed.data.jobId);
    if (!application.existing) trackAnalyticsEvent('job_application_created', parsed.data.jobId, { origin: 'job-tracker' });
    let autoTailoring: { id: string; status: string; generated: boolean } | undefined;
    let autoTailoringError: string | undefined;
    if (getSearchPreferences().autoTailorApplications) {
      try {
        const existingTailoring = listResumeTailorings(parsed.data.jobId).find((item) => !item.stale.isStale && item.status === 'confirmed') ?? null;
        const tailoring = existingTailoring ?? createResumeTailoring(parsed.data.jobId, 'standard', 'confirmed');
        const preparation = getApplicationPreparationReview(application.id);
        if (!preparation.selection.resumeId && !preparation.selection.tailoringId) {
          saveApplicationPreparation(application.id, {
            resumeId: null,
            tailoringId: tailoring.id,
            coverLetterId: preparation.selection.coverLetterId,
            attachmentIds: preparation.selection.attachmentIds
          });
        }
        autoTailoring = { id: tailoring.id, status: tailoring.status, generated: existingTailoring === null };
      } catch (error) {
        autoTailoringError = error instanceof ResumeTailoringError
          ? error.message
          : 'Automatic resume tailoring could not be completed. Confirm your profile and review the job posting.';
      }
    }
    return json({ ok: true, ...application, ...(autoTailoring ? { autoTailoring } : {}), ...(autoTailoringError ? { autoTailoringError } : {}) }, { status: application.existing ? 200 : 201 });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : 'Application could not be created.' }, { status: 409 });
  }
};
