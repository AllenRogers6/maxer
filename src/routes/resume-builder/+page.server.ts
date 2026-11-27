import { redirect } from '@sveltejs/kit';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { getDatabase } from '#lib/server/db/index.js';
import { getAiProviderInfo } from '#lib/server/ai-document-assistance.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const profile = getConfirmedResumeProfile();
  if (!profile) throw redirect(303, '/resumes');
  const ai = getAiProviderInfo();
  const jobOptions = getDatabase().sqlite.prepare(
    'SELECT j.id, j.title, j.employer_name AS employerName, a.status FROM applications a JOIN job_postings j ON j.id = a.job_posting_id ORDER BY a.updated_at DESC LIMIT 50'
  ).all() as Array<{ id: string; title: string; employerName: string; status: string }>;
  return {
    profile,
    ai: { provider: ai.label, available: ai.available },
    jobOptions
  };
};
