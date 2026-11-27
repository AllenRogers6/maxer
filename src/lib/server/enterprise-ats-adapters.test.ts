import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SourceConfig } from './sources.js';

const mocks = vi.hoisted(() => ({
  json: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  html: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  crawler: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  htmlPages: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  jsonPages: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  structured: vi.fn<(...args: unknown[]) => unknown[]>(() => [])
}));

vi.mock('./public-pages.js', () => ({
  fetchApprovedSourceJson: mocks.json,
  extractJobPostingStructuredData: mocks.structured,
  fetchApprovedSourceJsonPages: mocks.jsonPages,
  fetchApprovedSourceHtml: mocks.html,
  fetchApprovedSourceHtmlPages: mocks.htmlPages,
  fetchApprovedSourceText: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  fetchPublicPageJobs: mocks.crawler
}));

import {
  fetchBambooHR,
  fetchICIMS,
  fetchOracleRecruiting,
  fetchPaylocity,
  fetchSuccessFactors,
  parseICIMSSearchResults,
  parseOracleRecruitingJobs,
  parsePaylocityJobFeed,
  parseSuccessFactorsSearchResults
} from './sources-enterprise.js';

const config: SourceConfig = {
  id: 'enterprise-source',
  kind: 'oracle_recruiting',
  displayName: 'Example Employer',
  identifier: 'https://example.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/jobs',
  enabled: false
};

function diagnostics() {
  return { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
}

afterEach(() => {
  mocks.json.mockReset();
  mocks.html.mockReset();
  mocks.crawler.mockReset();
  mocks.htmlPages.mockReset();
  mocks.jsonPages.mockReset();
  mocks.structured.mockClear();
});


describe('BambooHR careers adapter', () => {
  const bambooConfig: SourceConfig = {
    ...config,
    kind: 'bamboohr',
    identifier: 'https://retailco.bamboohr.com/careers/list'
  };

  it('maps valid postings and records malformed rows', async () => {
    mocks.json.mockResolvedValue([
      { id: 77, jobOpeningName: 'Store Associate', location: 'Bloomington, MN', jobDescription: '<p>Help customers.</p>' },
      { id: 78, jobOpeningName: '', location: 'Minneapolis, MN' },
      null
    ]);
    const stats = diagnostics();
    const jobs = await fetchBambooHR(bambooConfig, { searchQuery: '', targetTitles: [], locationLabel: '' }, stats);
    expect(mocks.json).toHaveBeenCalledWith(bambooConfig, 'https://retailco.bamboohr.com/careers/list');
    expect(jobs).toMatchObject([{
      sourceJobId: '77',
      title: 'Store Associate',
      locationText: 'Bloomington, MN',
      descriptionText: 'Help customers.'
    }]);
    expect(stats).toEqual({ recordsSeen: 3, recordsRejected: 2, recordsDeduplicated: 0 });
  });

  it('returns an empty posting list for empty boards and propagates unexpected responses', async () => {
    mocks.json.mockResolvedValue([]);
    await expect(fetchBambooHR(bambooConfig, { searchQuery: '', targetTitles: [], locationLabel: '' })).resolves.toEqual([]);
    mocks.json.mockRejectedValueOnce(new Error('Unexpected API response.'));
    await expect(fetchBambooHR(bambooConfig, { searchQuery: '', targetTitles: [], locationLabel: '' })).rejects.toThrow('Unexpected API response.');
  });

  it('rejects invalid BambooHR tenant identifiers before network access', async () => {
    await expect(fetchBambooHR({ ...bambooConfig, identifier: 'https://example.com/careers/list' }, {
      searchQuery: '', targetTitles: [], locationLabel: ''
    })).rejects.toThrow(/BambooHR source must use/);
    expect(mocks.json).not.toHaveBeenCalled();
  });
});

describe('Oracle Recruiting Candidate Experience adapter', () => {
  it('queries the requisition feed and maps the published posting fields', async () => {
    mocks.jsonPages.mockResolvedValue([{
      hasMore: false,
      limit: 100,
      items: [{
        TotalJobsCount: 1,
        requisitionList: [{
          Id: 4321,
          Title: 'Retail Operations Associate',
          PrimaryLocation: 'Bloomington, MN',
          WorkplaceType: 'ORA_HYBRID',
          EmploymentType: 'Full-Time',
          PostedDate: '2026-11-14T12:00:00Z',
          ExternalDescriptionStr: '<p>Support store operations.</p>'
        }]
      }]
    }]);
    const jobs = await fetchOracleRecruiting(config, {
      searchQuery: 'retail associate',
      targetTitles: [],
      locationLabel: 'Bloomington, MN'
    });
    const endpoint = new URL(String(mocks.jsonPages.mock.calls[0]?.[1]));
    expect(endpoint.hostname).toBe('example.fa.us2.oraclecloud.com');
    expect(endpoint.pathname).toBe('/hcmRestApi/resources/latest/recruitingCEJobRequisitions');
    expect(endpoint.searchParams.get('expand')).toBe('requisitionList.secondaryLocations');
    expect(endpoint.searchParams.get('finder')).toContain('siteNumber=CX_1');
    expect(endpoint.searchParams.get('finder')).toContain('keyword="retail associate"');
    expect(endpoint.searchParams.get('finder')).toContain('location="Bloomington MN"');
    expect(jobs).toMatchObject([{
      sourceJobId: '4321',
      title: 'Retail Operations Associate',
      locationText: 'Bloomington, MN',
      workArrangement: 'hybrid',
      employmentType: 'fulltime',
      descriptionText: 'Support store operations.',
      sourceUrl: 'https://example.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/4321'
    }]);
    expect(mocks.crawler).not.toHaveBeenCalled();
  });

  it('paginates using Oracle collection metadata and merges repeated requisition locations', async () => {
    mocks.jsonPages.mockResolvedValue([
      {
        hasMore: true,
        limit: 100,
        items: [{
          TotalJobsCount: 101,
          requisitionList: [{ Id: 1, Title: 'Store Associate', PrimaryLocation: 'Bloomington, MN' }]
        }]
      },
      {
        hasMore: false,
        limit: 100,
        items: [{
          TotalJobsCount: 101,
          requisitionList: [
            { Id: 1, Title: 'Store Associate', PrimaryLocation: 'Minneapolis, MN' },
            { Id: 2, Title: 'Customer Support Associate' }
          ]
        }]
      }
    ]);
    const stats = diagnostics();
    const jobs = await fetchOracleRecruiting(config, {
      searchQuery: '',
      targetTitles: [],
      locationLabel: ''
    }, stats);
    const nextPage = mocks.jsonPages.mock.calls[0]?.[2] as (pageIndex: number, payload: unknown) => string | null;
    expect(new URL(nextPage(0, {
      hasMore: true,
      limit: 100,
      items: [{ TotalJobsCount: 101, requisitionList: [{ Id: 1, Title: 'Store Associate' }] }]
    }) ?? '').searchParams.get('finder')).toContain('offset=100');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]?.locationText).toBe('Bloomington, MN · Minneapolis, MN');
    expect(stats.recordsDeduplicated).toBe(1);
  });

  it('parses and rejects individual malformed Oracle requisitions', () => {
    const stats = diagnostics();
    const jobs = parseOracleRecruitingJobs({
      ...config,
      kind: 'oracle_recruiting'
    }, {
      items: [{
        requisitionList: [
          { Id: 1, Title: 'Store Associate' },
          { Id: 2 },
          { Id: 1, Title: 'Store Associate', PrimaryLocation: 'Minneapolis, MN' }
        ]
      }]
    }, 'CX_1', 'en', 'https://example.fa.us2.oraclecloud.com', stats);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]?.locationText).toBe('Minneapolis, MN');
    expect(stats).toEqual({ recordsSeen: 3, recordsRejected: 1, recordsDeduplicated: 1 });
  });

  it('rejects invalid Oracle tenant URLs before making a request', async () => {
    mocks.jsonPages.mockClear();
    await expect(fetchOracleRecruiting({
      ...config,
      identifier: 'https://oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/requisitions'
    }, { searchQuery: '', targetTitles: [], locationLabel: '' })).rejects.toThrow(/Oracle Cloud Candidate Experience host/);
    expect(mocks.jsonPages).not.toHaveBeenCalled();
  });
});
describe('SuccessFactors career-site adapter', () => {
  const board = 'https://careers.example.com/search-jobs/?q=';
  const html = '<ul>' +
    '<li class="job-result"><a href="/job/Bloomington-Retail-Associate/123456-en_US">Retail Associate</a>' +
    '<span class="job-location">Bloomington, MN</span><span class="employment-type">Part Time</span></li>' +
    '<li class="job-result"><a href="/job/Minneapolis-Store-Supervisor/123457-en_US">Store Supervisor</a>' +
    '<span class="job-location">Minneapolis, MN</span></li></ul>';

  it('uses search parameters and maps public listing cards', async () => {
    mocks.htmlPages.mockResolvedValue([html]);
    const jobs = await fetchSuccessFactors({
      ...config,
      kind: 'successfactors',
      identifier: board
    }, {
      searchQuery: 'retail',
      targetTitles: [],
      locationLabel: 'Bloomington, MN'
    });
    const endpoint = new URL(String(mocks.htmlPages.mock.calls[0]?.[1]));
    expect(endpoint.pathname).toBe('/search-jobs/');
    expect(endpoint.searchParams.get('q')).toBe('retail');
    expect(endpoint.searchParams.get('locationsearch')).toBe('Bloomington, MN');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '123456',
      title: 'Retail Associate',
      locationText: 'Bloomington, MN',
      employmentType: 'parttime'
    });
  });

  it('preserves the classic SuccessFactors company identifier query', async () => {
    mocks.htmlPages.mockResolvedValue(['<a href="?career_ns=job_listing&company=ACME&career_job_req_id=40121">Analyst</a>']);
    await fetchSuccessFactors({
      ...config,
      kind: 'successfactors',
      identifier: 'https://career4.successfactors.com/career?company=ACME'
    }, { searchQuery: '', targetTitles: [], locationLabel: '' });
    const endpoint = new URL(String(mocks.htmlPages.mock.calls[0]?.[1]));
    expect(endpoint.searchParams.get('company')).toBe('ACME');
    expect(endpoint.searchParams.get('career_ns')).toBe('job_listing');
    expect(endpoint.searchParams.get('navBarLevel')).toBe('JOB_SEARCH');
  });

  it('parses query-based requisition links', () => {
    const jobs = parseSuccessFactorsSearchResults(config,
      '<a href="/career?career_ns=job_listing&company=ACME&career_job_req_id=40121">Human Resources Coordinator</a>',
      board);
    expect(jobs).toMatchObject([{ sourceJobId: '40121', title: 'Human Resources Coordinator' }]);
  });
});

describe('iCIMS hosted career-site adapter', () => {
  const listing = '<ul>' +
    '<li class="iCIMS_JobCardItem"><a class="iCIMS_JobTitle" href="/jobs/2891447/store-operations-manager/job">Store Operations Manager</a>' +
    '<dl><dt>Location</dt><dd>Bloomington, MN</dd><dt>Employment Type</dt><dd>Full-Time</dd></dl></li>' +
    '<li class="iCIMS_JobCardItem"><a class="iCIMS_JobTitle" href="/jobs/2891448/customer-service-associate/job">Customer Service Associate</a>' +
    '<dl><dt>Location</dt><dd>Minneapolis, MN</dd></dl></li></ul>';

  it('requests the hosted search HTML and extracts requisition cards', async () => {
    mocks.htmlPages.mockResolvedValue([listing]);
    const jobs = await fetchICIMS({
      ...config,
      kind: 'icims',
      identifier: 'https://careers-example.icims.com/jobs/search'
    }, { searchQuery: '', targetTitles: [], locationLabel: '' });
    const endpoint = new URL(String(mocks.htmlPages.mock.calls[0]?.[1]));
    expect(endpoint.hostname).toBe('careers-example.icims.com');
    expect(endpoint.pathname).toBe('/jobs/search');
    expect(endpoint.searchParams.get('ss')).toBe('1');
    expect(endpoint.searchParams.get('in_iframe')).toBe('1');
    expect(endpoint.searchParams.get('pr')).toBe('0');
    expect(jobs).toMatchObject([
      { sourceJobId: '2891447', title: 'Store Operations Manager', locationText: 'Bloomington, MN', employmentType: 'fulltime' },
      { sourceJobId: '2891448', title: 'Customer Service Associate', locationText: 'Minneapolis, MN' }
    ]);
  });

  it('follows public zero-based next-page links and combines results', async () => {
    const first = '<a href="/jobs/2891447/store-operations-manager/job">Store Operations Manager</a>' +
      '<a rel="next" href="/jobs/search?ss=1&in_iframe=1&pr=1">Next</a>';
    const second = '<a href="/jobs/2891448/customer-service-associate/job">Customer Service Associate</a>';
    mocks.htmlPages.mockResolvedValue([first, second]);
    const jobs = await fetchICIMS({
      ...config,
      kind: 'icims',
      identifier: 'https://careers-example.icims.com/jobs/search'
    }, { searchQuery: '', targetTitles: [], locationLabel: '' });
    const nextPage = mocks.htmlPages.mock.calls[0]?.[3] as (pageIndex: number, html: string) => string | null;
    expect(new URL(nextPage(0, first) ?? '').searchParams.get('pr')).toBe('1');
    expect(jobs.map((job) => job.sourceJobId)).toEqual(['2891447', '2891448']);
  });

  it('rejects non-iCIMS hosts before making a request', async () => {
    await expect(fetchICIMS({
      ...config,
      kind: 'icims',
      identifier: 'https://example.com/jobs/search'
    }, { searchQuery: '', targetTitles: [], locationLabel: '' })).rejects.toThrow('iCIMS source must use an HTTPS employer icims.com career host.');
    expect(mocks.html).not.toHaveBeenCalled();
  });

  it('parses job cards without requiring detail-page crawling', () => {
    const jobs = parseICIMSSearchResults({ ...config, kind: 'icims' }, listing, 'https://careers-example.icims.com/jobs/search');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]?.sourceUrl).toBe('https://careers-example.icims.com/jobs/2891447/store-operations-manager/job');
  });
});

describe('Paylocity Job Feed V2 adapter', () => {
  it('requests the published feed endpoint and normalizes the API payload', async () => {
    mocks.json.mockResolvedValue({
      displayName: 'Example Logistics',
      jobs: [{
        jobId: 5001,
        title: 'Warehouse Associate',
        publishedDate: '2026-11-14',
        applyUrl: 'https://recruiting.paylocity.com/recruiting/Jobs/Apply/5001',
        displayUrl: 'https://recruiting.paylocity.com/recruiting/Jobs/Details/5001'
      }]
    });
    const jobs = await fetchPaylocity({
      ...config,
      kind: 'paylocity',
      identifier: 'https://recruiting.paylocity.com/recruiting/jobs/All/abc12345'
    }, { searchQuery: '', targetTitles: [], locationLabel: '' });
    const endpoint = new URL(String(mocks.json.mock.calls[0]?.[1]));
    expect(endpoint.pathname).toBe('/recruiting/v2/api/feed/jobs/abc12345');
    expect(jobs).toMatchObject([{ sourceJobId: '5001', title: 'Warehouse Associate', employerName: 'Example Logistics' }]);
  });

  it('keeps the Paylocity parser independently testable', () => {
    const jobs = parsePaylocityJobFeed({ ...config, kind: 'paylocity' }, {
      jobs: [{ jobId: 42, title: 'Customer Support Agent' }]
    });
    expect(jobs).toMatchObject([{ sourceJobId: '42', title: 'Customer Support Agent' }]);
  });
});
