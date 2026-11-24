import { error, redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { getAiProviderInfo } from '#lib/server/ai-document-assistance.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { CoverLetterError, getCoverLetterEvidenceCards, getCoverLetterJob, listCoverLetters, listCoverLetterRevisions } from '#lib/server/cover-letters.js';

export const load: PageServerLoad = ({ locals, params }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  try {
    const hasConfirmedProfile = Boolean(getConfirmedResumeProfile());
    return {
      job: getCoverLetterJob(params.jobId),
      ...(() => { const ai = getAiProviderInfo(); return { aiProviderAvailable: ai.available, aiProviderLabel: ai.label, aiRequiresConsent: ai.requiresConsent, aiSearchEnabled: ai.searchEnabled }; })(),
      hasConfirmedProfile,
      evidenceCards: hasConfirmedProfile ? getCoverLetterEvidenceCards(params.jobId) : [],
      coverLetters: listCoverLetters(params.jobId),
      revisions: listCoverLetterRevisions(params.jobId)
    };
  } catch (cause) {
    if (cause instanceof CoverLetterError && cause.status === 404) throw error(404, 'Job not found.');
    throw cause;
  }
};
