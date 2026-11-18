import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { createApplication, getSearchPreferences, listApplications } from '#lib/server/jobs.js';
import { createResumeTailoring, listResumeTailorings, ResumeTailoringError } from '#lib/server/resume-tailorings.js';
import { getApplicationPreparationReview, saveApplicationPreparation } from '#lib/server/application-preparation.js';
import { trackAnalyticsEvent } from '#lib/server/analytics.js';
import type { RequestHandler } from './$types.js';

const inputSchema = z.object({ jobId: z.string().uuid() });

export const GET: RequestHandler = ({ locals }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  return json({ applications: listApplications() });
};

export const POST: RequestHandler = async ({ locals, request }) => {
  if (!locals.ownerId) return json({ error: 'Authentication required.' }, { status: 401 });
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: 'Invalid request body.' }, { status: 400 }); }
  const parsed = inputSchema.safeParse(body);
  if (!parsed.success) return json({ error: 'A valid job ID is required.' }, { status: 400 });
  try {
    const application = createApplication(parsed.data.jobId);
    if (!application.existing) trackAnalyticsEvent('job_application_created', parsed.data.jobId, { origin: 'job-tracker' });
    let autoTailoring: { id: string; status: string; generated: boolean } | undefined;
    let autoTailoringError: string | undefined;
    if (getSearchPreferences().autoTailorApplications) {
      try {
        const existingTailoring = listResumeTailorings(parsed.data.jobId).find((item) => !item.stale.isStale) ?? null;
        const tailoring = existingTailoring ?? createResumeTailoring(parsed.data.jobId);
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
