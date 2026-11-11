import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { isAiProviderConfigured } from '#lib/server/ai-document-assistance.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { getTailoringJob, listResumeTailorings, listResumeTailoringRevisions, ResumeTailoringError } from '#lib/server/resume-tailorings.js';

export const load: PageServerLoad = ({ locals, params }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  try {
    const job = getTailoringJob(params.jobId);
    return {
      job,
      aiProviderAvailable: isAiProviderConfigured(),
      hasConfirmedProfile: Boolean(getConfirmedResumeProfile()),
      tailorings: listResumeTailorings(params.jobId),
      revisions: listResumeTailoringRevisions(params.jobId)
    };
  } catch (cause) {
    if (cause instanceof ResumeTailoringError && cause.status === 404) throw error(404, 'Job not found.');
    throw cause;
  }
};
