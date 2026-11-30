import { redirect } from '@sveltejs/kit';
import { listJobDecisionWorkspace } from '#lib/server/job-decisions.js';
import { findExactBlsOccupation } from '#lib/job-pay-context.js';
import { getCachedBlsLaborMarketSnapshot } from '#lib/server/labor-market.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const marketSnapshot = getCachedBlsLaborMarketSnapshot();
  const occupations = marketSnapshot?.occupations ?? [];
  const items = listJobDecisionWorkspace().map((job) => {
    const occupation = findExactBlsOccupation(job.title, occupations);
    return {
      ...job,
      marketDataAvailable: marketSnapshot !== null,
      marketBenchmark: marketSnapshot && occupation ? {
        title: occupation.title,
        soc: occupation.soc,
        medianAnnualWage: occupation.medianAnnualWage,
        annualOpenings: occupation.annualOpenings,
        growthPercent: occupation.growthPercent,
        publishedAt: marketSnapshot.projectionsPublishedAt,
        employmentReferencePeriod: marketSnapshot.employmentReferencePeriod,
        sourceUrl: marketSnapshot.projectionsSourceUrl,
        stale: marketSnapshot.stale
      } : null
    };
  });
  return { items };
};
