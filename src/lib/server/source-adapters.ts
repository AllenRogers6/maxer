import type {
  RemoteJob,
  SourceConfig,
  SourceFetchDiagnostics,
  SourceKind,
  SourceSearchOptions
} from './sources.js';
import type { SourceAdapter } from './source-adapter.js';

const JOB_READ_CAPABILITIES = [
  'jobs.discover',
  'jobs.fetch_details',
  'jobs.store',
  'jobs.display'
] as const;

export const SOURCE_ADAPTERS: Readonly<Record<SourceKind, SourceAdapter>> = {
  greenhouse: {
    kind: 'greenhouse',
    label: 'Greenhouse Job Board API',
    accessType: 'employer_ats',
    endpointHost: 'boards-api.greenhouse.io',
    documentationUrl: 'https://docs.greenhouse.io/job-board',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 10,
    maxPages: 1,
    fetch: async (config, _options, diagnostics) => (await import('./sources.js')).fetchGreenhouse(config, diagnostics)
  },
  lever: {
    kind: 'lever',
    label: 'Lever Postings API',
    accessType: 'employer_ats',
    endpointHost: 'api.lever.co',
    documentationUrl: 'https://github.com/lever/postings-api',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 10,
    maxPages: 10,
    fetch: async (config, _options, diagnostics) => (await import('./sources.js')).fetchLever(config, diagnostics)
  },
  ashby: {
    kind: 'ashby',
    label: 'Ashby public job postings API',
    accessType: 'official_api',
    endpointHost: 'api.ashbyhq.com',
    documentationUrl: 'https://developers.ashbyhq.com/docs/public-job-posting-api',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 10,
    maxPages: 1,
    fetch: async (config) => (await import('./sources-additional.js')).fetchAshby(config)
  },
  smartrecruiters: {
    kind: 'smartrecruiters',
    label: 'SmartRecruiters public Posting API',
    accessType: 'official_api',
    endpointHost: 'api.smartrecruiters.com',
    documentationUrl: 'https://developers.smartrecruiters.com/docs/endpoints',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 10,
    maxPages: 5,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchSmartRecruiters(config, options, diagnostics)
  },
  jobicy: {
    kind: 'jobicy',
    label: 'Jobicy public jobs feed',
    accessType: 'public_feed',
    endpointHost: 'jobicy.com',
    documentationUrl: 'https://jobicy.com/api',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 1,
    fetch: async (config, options) => (await import('./sources-additional.js')).fetchJobicy(config, options)
  },
  himalayas: {
    kind: 'himalayas',
    label: 'Himalayas Remote Jobs API',
    accessType: 'official_api',
    endpointHost: 'himalayas.app',
    documentationUrl: 'https://himalayas.app/api',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 3,
    maxPages: 6,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchHimalayas(config, options, diagnostics)
  },
  remotive: {
    kind: 'remotive',
    label: 'Remotive Remote Jobs API',
    accessType: 'public_feed',
    endpointHost: 'remotive.com',
    documentationUrl: 'https://remotive.com/remote-jobs/api',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 1,
    maxPages: 1,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchRemotive(config, options, diagnostics)
  },
  remoteok: {
    kind: 'remoteok',
    label: 'Remote OK public jobs feed',
    accessType: 'public_feed',
    endpointHost: 'remoteok.com',
    documentationUrl: 'https://remoteok.com/api',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 1,
    fetch: async (config) => (await import('./sources-additional.js')).fetchRemoteOk(config)
  },
  adzuna: {
    kind: 'adzuna',
    label: 'Adzuna Search API',
    accessType: 'official_api',
    endpointHost: 'api.adzuna.com',
    documentationUrl: 'https://developer.adzuna.com/',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 10,
    maxPages: 10,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchAdzuna(config, options, diagnostics)
  },
  usajobs: {
    kind: 'usajobs',
    label: 'USAJOBS Search API',
    accessType: 'official_api',
    endpointHost: 'data.usajobs.gov',
    documentationUrl: 'https://developer.usajobs.gov/',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 10,
    maxPages: 10,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchUsaJobs(config, options, diagnostics)
  },
  jooble: {
    kind: 'jooble',
    label: 'Jooble Job Search API',
    accessType: 'official_api',
    endpointHost: 'jooble.org',
    documentationUrl: 'https://help.jooble.org/en/support/solutions/articles/60001448238',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 6,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchJooble(config, options, diagnostics)
  },
  careeronestop: {
    kind: 'careeronestop',
    label: 'CareerOneStop Jobs API',
    accessType: 'official_api',
    endpointHost: 'api.careeronestop.org',
    documentationUrl: 'https://api.careeronestop.org/api-explorer/home/index/JobSearchV2_GetJobsByKeywordAndOnetCode',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 6,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchCareerOneStop(config, options, diagnostics)
  },
  breezy: {
    kind: 'breezy',
    label: 'Breezy public careers feed',
    accessType: 'public_feed',
    endpointHost: '*.breezy.hr',
    documentationUrl: 'https://github.com/veresk06/open-ats-feed/blob/main/actor/src/normalize.js',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 1,
    fetch: async (config) => (await import('./sources-additional.js')).fetchBreezy(config)
  },
  recruitee: {
    kind: 'recruitee',
    label: 'Recruitee Careers Site API',
    accessType: 'public_feed',
    endpointHost: '*.recruitee.com',
    documentationUrl: 'https://github.com/veresk06/open-ats-feed/blob/main/actor/src/normalize.js',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 1,
    fetch: async (config) => (await import('./sources-additional.js')).fetchRecruitee(config)
  },
  teamtailor: {
    kind: 'teamtailor',
    label: 'Teamtailor public jobs feed',
    accessType: 'public_feed',
    endpointHost: '*.teamtailor.com',
    documentationUrl: 'https://github.com/veresk06/open-ats-feed/blob/main/actor/src/normalize.js',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 1,
    fetch: async (config) => (await import('./sources-additional.js')).fetchTeamtailor(config)
  },
  workable: {
    kind: 'workable',
    label: 'Workable public jobs widget',
    accessType: 'public_feed',
    endpointHost: 'apply.workable.com',
    documentationUrl: 'https://help.workable.com/hc/en-us/articles/115012771647-Using-the-Workable-API-to-create-a-careers-page',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4,
    maxPages: 1,
    fetch: async (config) => (await import('./sources-additional.js')).fetchWorkable(config)
  },
  personio: {
    kind: 'personio',
    label: 'Personio public XML job feed',
    accessType: 'public_feed',
    endpointHost: '*.jobs.personio.de',
    documentationUrl: 'https://developer.personio.de/v1.0/reference/get_xml',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4,
    maxPages: 1,
    fetch: async (config) => (await import('./sources-additional.js')).fetchPersonio(config)
  },
  workday: {
    kind: 'workday',
    label: 'Workday public job postings',
    accessType: 'public_feed',
    endpointHost: '*.myworkdayjobs.com',
    documentationUrl: 'https://github.com/Mersetti/ats-job-board-apis',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4,
    maxPages: 5,
    fetch: async (config, options, diagnostics) => (await import('./sources-additional.js')).fetchWorkday(config, options, diagnostics)
  },
  bamboohr: {
    kind: 'bamboohr', label: 'BambooHR public careers feed', accessType: 'employer_ats', endpointHost: 'bamboohr.com',
    documentationUrl: 'https://www.bamboohr.com/', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchBambooHR(config, options, diagnostics)
  },
  jazzhr: {
    kind: 'jazzhr', label: 'JazzHR public career board', accessType: 'employer_ats', endpointHost: 'applytojob.com',
    documentationUrl: 'https://www.jazzhr.com/', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchJazzHR(config, options, diagnostics)
  },
  rippling: {
    kind: 'rippling', label: 'Rippling public ATS board', accessType: 'employer_ats', endpointHost: 'ats.rippling.com',
    documentationUrl: 'https://www.rippling.com/', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchRippling(config, options, diagnostics)
  },
  paylocity: {
    kind: 'paylocity', label: 'Paylocity public recruiting board', accessType: 'employer_ats', endpointHost: 'recruiting.paylocity.com',
    documentationUrl: 'https://recruiting.paylocity.com/Recruiting/v2/api/feed/documentation', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchPaylocity(config, options, diagnostics)
  },
  ukg: {
    kind: 'ukg', label: 'UKG public recruiting board', accessType: 'employer_ats', endpointHost: 'ultipro.com',
    documentationUrl: 'https://www.ukg.com/', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchUKG(config, options, diagnostics)
  },
  oracle_recruiting: {
    kind: 'oracle_recruiting', label: 'Oracle Recruiting Candidate Experience', accessType: 'employer_ats', endpointHost: 'configured per employer',
    documentationUrl: 'https://docs.oracle.com/en/cloud/saas/human-resources/farws/op-recruitingcejobrequisitions-get.html', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchOracleRecruiting(config, options, diagnostics)
  },
  successfactors: {
    kind: 'successfactors', label: 'SAP SuccessFactors career site', accessType: 'employer_ats', endpointHost: 'configured per employer',
    documentationUrl: 'https://help.sap.com/docs/successfactors-recruiting/setting-up-and-maintaining-sap-successfactors-recruiting/career-sites-for-sap-successfactors-recruiting', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchSuccessFactors(config, options, diagnostics)
  },
  icims: {
    kind: 'icims', label: 'iCIMS public career site', accessType: 'employer_ats', endpointHost: 'icims.com',
    documentationUrl: 'https://www.icims.com/', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchICIMS(config, options, diagnostics)
  },
  neogov: {
    kind: 'neogov', label: 'NEOGOV GovernmentJobs career site', accessType: 'employer_ats', endpointHost: 'governmentjobs.com',
    documentationUrl: 'https://www.neogov.com/', capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 4, maxPages: 20,
    fetch: async (config, options, diagnostics) => (await import('./sources-enterprise.js')).fetchNEOGOV(config, options, diagnostics)
  },
  public_page: {
    kind: 'public_page',
    label: 'Public career page',
    accessType: 'public_page',
    endpointHost: 'configured per source',
    documentationUrl: 'https://developers.google.com/search/docs/appearance/structured-data/job-posting',
    capabilities: JOB_READ_CAPABILITIES,
    defaultRequestsPerMinute: 6,
    maxPages: 20,
    fetch: async (config, options) => (await import('./public-pages.js')).fetchPublicPageJobs(config, options)
  }
};

export function getSourceAdapter(kind: SourceKind): SourceAdapter {
  return SOURCE_ADAPTERS[kind];
}

export function listSourceAdapters(): SourceAdapter[] {
  return Object.values(SOURCE_ADAPTERS);
}

export async function fetchSourceJobs(
  config: SourceConfig,
  options: SourceSearchOptions = { searchQuery: '', targetTitles: [], locationLabel: '' },
  diagnostics: SourceFetchDiagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 }
): Promise<RemoteJob[]> {
  const jobs = await getSourceAdapter(config.kind).fetch(config, options, diagnostics);
  diagnostics.recordsSeen = Math.max(diagnostics.recordsSeen, jobs.length);
  return jobs;
}
