import { error, redirect } from '@sveltejs/kit';
import { parseJobRequirements } from '#lib/job-content.js';
import type { PageServerLoad } from './$types.js';
import { getAiProviderInfo } from '#lib/server/ai-document-assistance.js';
import { getLocalAiSettings } from '#lib/server/local-ai.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { listRepeatedUnknownSkills, listResumeEvidenceSnippets } from '#lib/server/resume-preparation.js';
import { getTailoringJob, listResumeTailorings, listResumeTailoringRevisions, ResumeTailoringError } from '#lib/server/resume-tailorings.js';

export const load: PageServerLoad = ({ locals, params, url }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  try {
    const job = getTailoringJob(params.jobId);
    return {
      job,
      requirements: parseJobRequirements(job.descriptionText),
      ...(() => {
        const ai = getAiProviderInfo();
        const settings = getLocalAiSettings();
        return {
          aiProviderAvailable: ai.available,
          aiProviderLabel: ai.label,
          aiRequiresConsent: ai.requiresConsent,
          aiSearchEnabled: ai.searchEnabled,
          aiSectionPermissions: {
            summary: settings.includeExperience && settings.allowResumeSummaryEditing,
            experience: settings.includeExperience && settings.allowResumeExperienceEditing,
            skills: settings.includeSkills && settings.allowResumeSkillsEditing,
            education: settings.includeEducation,
            certifications: settings.includeCertifications,
            projects: settings.includeProjects,
            volunteer: settings.includeVolunteerExperience,
            awards: settings.includeAwards,
            languages: settings.includeLanguages
          }
        };
      })(),
      hasConfirmedProfile: Boolean(getConfirmedResumeProfile()),
      unknownSkillSuggestions: listRepeatedUnknownSkills(),
      evidenceSnippets: listResumeEvidenceSnippets(),
      tailorings: listResumeTailorings(params.jobId),
      selectedTailoringId: url.searchParams.get('tailoring'),
      revisions: listResumeTailoringRevisions(params.jobId)
    };
  } catch (cause) {
    if (cause instanceof ResumeTailoringError && cause.status === 404) throw error(404, 'Job not found.');
    throw cause;
  }
};
