// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { getDatabase } from '#lib/server/db/index.js';
import { getConfirmedResumeProfile } from '#lib/server/resumes.js';
import { getAiProviderInfo } from '#lib/server/ai-document-assistance.js';

interface TailoringHubJob {
  id: string;
  title: string;
  employerName: string;
  locationText: string | null;
  descriptionText: string | null;
  manualUrl: string | null;
  lastSeenAt: string;
  disposition: 'saved' | 'applied' | null;
  hasApplication: boolean;
}

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');

  const jobs = getDatabase().sqlite.prepare(
    `SELECT
       j.id,
       j.title,
       j.employer_name AS employerName,
       j.location_text AS locationText,
       j.description_text AS descriptionText,
       j.manual_url AS manualUrl,
       j.last_seen_at AS lastSeenAt,
       (
         SELECT d.state
         FROM job_dispositions d
         WHERE d.job_posting_id = j.id AND d.state IN ('saved', 'applied')
         ORDER BY d.updated_at DESC, d.id DESC
         LIMIT 1
       ) AS disposition,
       EXISTS(SELECT 1 FROM applications a WHERE a.job_posting_id = j.id) AS hasApplication
     FROM job_postings j
     WHERE
       EXISTS(
         SELECT 1 FROM job_dispositions d
         WHERE d.job_posting_id = j.id AND d.state IN ('saved', 'applied')
       )
       OR EXISTS(SELECT 1 FROM applications a WHERE a.job_posting_id = j.id)
     ORDER BY j.last_seen_at DESC, j.id DESC
     LIMIT 100`
  ).all() as Array<Omit<TailoringHubJob, 'hasApplication'> & { hasApplication: number }>;

  const ai = getAiProviderInfo();
  return {
    jobs: jobs.map((job) => ({ ...job, hasApplication: job.hasApplication === 1 })),
    hasConfirmedProfile: Boolean(getConfirmedResumeProfile()),
    aiProviderAvailable: ai.available,
    aiProviderLabel: ai.label
  };
};
