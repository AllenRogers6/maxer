import { redirect } from '@sveltejs/kit';
import { searchJobs, type JobSearchFilters } from '#lib/server/jobs.js';
import { CAREER_CATEGORIES, getCareerAssessmentHistory, getCareerDataStatus, searchCareerCatalog, type CareerCatalogFilters } from '#lib/server/career-discovery.js';
import { getNationalLaborMarketData } from '#lib/server/labor-market.js';
import type { PageServerLoad } from './$types.js';

export const load: PageServerLoad = async ({ locals, url }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  await getNationalLaborMarketData();
  const rawPay = Number(url.searchParams.get('pay') ?? 0);
  const rawGrowth = url.searchParams.get('growth')?.trim() ?? '';
  const rawEducation = url.searchParams.get('education');
  const rawPage = Number(url.searchParams.get('page') ?? 1);
  const sort = url.searchParams.get('sort') ?? 'title';
  const jobPosted = Number(url.searchParams.get('jobPosted') ?? 0);
  const rawJobPage = Number(url.searchParams.get('jobPage') ?? 1);
  const rawJobScore = Number(url.searchParams.get('jobScore') ?? 0);
  const jobSort = url.searchParams.get('jobSort') ?? 'relevance';
  const jobFilters: JobSearchFilters = {
    query: (url.searchParams.get('jobQ') ?? '').trim().slice(0, 120),
    location: (url.searchParams.get('jobLocation') ?? '').trim().slice(0, 100),
    employmentType: ['fulltime','parttime','internship','contract','temporary'].includes(url.searchParams.get('jobType') ?? '') ? url.searchParams.get('jobType') ?? '' : '',
    workArrangement: ['remote','hybrid','onsite'].includes(url.searchParams.get('jobWork') ?? '') ? url.searchParams.get('jobWork') ?? '' : '',
    sourceId: '',
    postedWithinDays: [7,14,30,90].includes(jobPosted) ? jobPosted : null,
    sort: ['relevance','newest','oldest','company','recently_seen'].includes(jobSort) ? jobSort as JobSearchFilters['sort'] : 'relevance',
    page: Number.isSafeInteger(rawJobPage) && rawJobPage > 0 ? Math.min(rawJobPage, 10000) : 1,
    pageSize: 10,
    minScore: [0, 40, 60, 75, 90].includes(rawJobScore) ? rawJobScore : 0,
    hasDescription: url.searchParams.get('jobDescription') === '1',
    categoryIds: []
  };
  const jobResults = locals.ownerId ? searchJobs(jobFilters, false) : { jobs: [], total: 0, page: 1, pageSize: 10, pageCount: 1 };
  const filters: CareerCatalogFilters = {
    query: (url.searchParams.get('q') ?? '').trim().slice(0, 100),
    category: CAREER_CATEGORIES.some((item) => item.value === url.searchParams.get('group')) ? url.searchParams.get('group') ?? '' : '',
    minimumAnnualPay: Number.isFinite(rawPay) ? Math.max(0, Math.min(500000, rawPay)) : 0,
    minimumGrowth: rawGrowth.length > 0 && Number.isFinite(Number(rawGrowth)) ? Math.max(-100, Math.min(500, Number(rawGrowth))) : null,
    maximumEducation: rawEducation !== null && /^\d$/.test(rawEducation) ? Number(rawEducation) : null,
    sort: ['title','pay','growth','openings'].includes(sort) ? sort as CareerCatalogFilters['sort'] : 'title',
    page: Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1,
    pageSize: 12
  };
  return {
    assessment: getCareerAssessmentHistory(1)[0] ?? null,
    assessments: getCareerAssessmentHistory(100),
    dataStatus: getCareerDataStatus(),
    catalog: searchCareerCatalog(filters),
    catalogFilters: filters,
    careerCategories: CAREER_CATEGORIES,
    jobResults,
    jobFilters
  };
};
