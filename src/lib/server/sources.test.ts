import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { randomUUID } from 'node:crypto';
import { fetchGreenhouse, fetchLever, type SourceConfig } from './sources.js';
import { fetchAdzuna, fetchAshby, fetchBreezy, fetchCareerOneStop, fetchHimalayas, fetchJobicy, fetchJooble, fetchPersonio, fetchRecruitee, fetchRemotive, fetchRemoteOk, fetchSmartRecruiters, fetchTeamtailor, fetchUsaJobs, fetchWorkable, fetchWorkday } from './sources-additional.js';
import { countUkgSearchRows, mergeRipplingJobRows, parsePaylocityJobFeed, parseUkgSearchResults } from './sources-enterprise.js';
import { parseJazzHrXmlFeed, parseNeogovRssFeed } from './enterprise-feed-adapters.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-sources-test-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
}, 30000);

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

const greenhouse: SourceConfig = {
  id: 'greenhouse-source',
  kind: 'greenhouse',
  displayName: 'Example Employer',
  identifier: 'example',
  enabled: true
};

const lever: SourceConfig = {
  id: 'lever-source',
  kind: 'lever',
  displayName: 'Example Employer',
  identifier: 'example',
  enabled: true
};

function jsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });
}

afterEach(() => {
  getDatabase().sqlite.prepare('DELETE FROM source_http_host_limits WHERE host = ?').run('boards-api.greenhouse.io');
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('JazzHR and NEOGOV public feeds', () => {
  it('normalizes JazzHR XML CDATA records and safely upgrades tenant-local HTTP job links', () => {
    const jobs = parseJazzHrXmlFeed({
      ...greenhouse, kind: 'jazzhr', identifier: 'https://acme.applytojob.com/apply'
    }, '<jobs><job><id><![CDATA[job-123]]></id><title><![CDATA[Front Desk Coordinator]]></title><url><![CDATA[http://acme.applytojob.com/apply/job-123]]></url><city><![CDATA[New York]]></city><state><![CDATA[NY]]></state><country><![CDATA[United States]]></country><description><![CDATA[<b>Assist visitors</b>]]></description><type><![CDATA[Full Time]]></type></job></jobs>', 'acme');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'job-123',
      title: 'Front Desk Coordinator',
      locationText: 'New York, NY, United States',
      employmentType: 'fulltime',
      sourceUrl: 'https://acme.applytojob.com/apply/job-123',
      applyUrl: 'https://acme.applytojob.com/apply/job-123'
    });
  });

  it('parses the current NEOGOV GovernmentJobs RSS feed format', () => {
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const jobs = parseNeogovRssFeed({
      ...greenhouse, kind: 'neogov', identifier: 'https://www.governmentjobs.com/careers/acme'
    }, '<rss><channel><item><title><![CDATA[Library Assistant]]></title><link>https://www.governmentjobs.com/careers/acme/jobs/123</link><guid>123</guid><description><![CDATA[Help patrons find materials]]></description><pubDate>Sun, 15 Nov 2026 12:00:00 GMT</pubDate><category>Minneapolis, MN</category></item></channel></rss>', diagnostics);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '123',
      title: 'Library Assistant',
      locationText: 'Minneapolis, MN',
      postedAt: 'Sun, 15 Nov 2026 12:00:00 GMT'
    });
    expect(diagnostics.recordsSeen).toBe(1);
  });
});

describe('Paylocity official published jobs feed', () => {
  it('maps the documented Job Feed V2 JSON fields', () => {
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const jobs = parsePaylocityJobFeed({
      ...greenhouse,
      kind: 'paylocity',
      identifier: 'https://recruiting.paylocity.com/recruiting/jobs/All/abc12345'
    }, {
      displayName: 'Automation Inc',
      jobs: [{
        jobId: 13784,
        title: 'Javascript Developer',
        applyUrl: 'https://recruiting.paylocity.com/recruiting/Jobs/Apply/13784/Automation-Inc/Javascript-Dev',
        displayUrl: 'https://recruiting.paylocity.com/recruiting/Jobs/Details/13784/Automation-Inc/Javascript-Dev',
        publishedDate: '2026-11-14T12:00:00Z',
        description: '<p>Build automation tooling.</p>',
        jobLocation: { name: 'Test Office', city: 'Arlington Heights', state: 'IL', zip: '60004', locationDisplayName: 'Test Office' },
        jobTypesArray: ['Full-time', 'Temporary']
      }]
    }, diagnostics);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '13784',
      title: 'Javascript Developer',
      employerName: 'Automation Inc',
      locationText: 'Test Office — Arlington Heights, IL, 60004',
      employmentRelationship: 'temporary',
      employmentType: 'fulltime',
      sourceUrl: 'https://recruiting.paylocity.com/recruiting/Jobs/Details/13784/Automation-Inc/Javascript-Dev',
      applyUrl: 'https://recruiting.paylocity.com/recruiting/Jobs/Apply/13784/Automation-Inc/Javascript-Dev'
    });
    expect(diagnostics).toEqual({ recordsSeen: 1, recordsRejected: 0, recordsDeduplicated: 0 });
  });
});

describe('UKG Pro Recruiting public job board parser', () => {
  it('normalizes public list rows into stable detail-page URLs', () => {
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const jobs = parseUkgSearchResults({
      ...greenhouse, kind: 'ukg',
      identifier: 'https://recruiting.ultipro.com/ACM1000/JobBoard/12345678-1234-1234-1234-123456789012/Opportunity'
    }, {
      Opportunities: [
        { Id: '12345', Title: 'Warehouse Associate', PostedDate: '2026-11-14', PrimaryLocation: 'Bloomington, MN' },
        { Id: '12346', Title: 'Customer Service Representative', PostedDate: '2026-11-13', PrimaryLocation: 'Minneapolis, MN' }
      ]
    }, 'ACM1000', '12345678-1234-1234-1234-123456789012',
    'https://recruiting.ultipro.com', diagnostics);
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '12345',
      title: 'Warehouse Associate',
      locationText: 'Bloomington, MN',
      sourceUrl: 'https://recruiting.ultipro.com/ACM1000/JobBoard/12345678-1234-1234-1234-123456789012/OpportunityDetail?opportunityId=12345'
    });
    expect(diagnostics.recordsSeen).toBe(2);
    expect(countUkgSearchRows({ Opportunities: [{ Id: 1 }, null, { Id: 2 }] })).toBe(3);
  });
});

describe('Rippling public ATS feed', () => {
  it('merges multi-location rows for a requisition and keeps distinct UUIDs', () => {
    const items = [
      { uuid: 'posting-1', name: 'Retail Account Associate', url: 'https://ats.rippling.com/rippling/jobs/posting-1', workLocation: { label: 'Boston, MA' } },
      { uuid: 'posting-1', name: 'Retail Account Associate', url: 'https://ats.rippling.com/rippling/jobs/posting-1', workLocation: { label: 'Remote (Boston, Massachusetts, US)' } },
      { uuid: 'posting-2', name: 'Customer Support Specialist', url: 'https://ats.rippling.com/rippling/jobs/posting-2', workLocation: { label: 'Minneapolis, MN' } }
    ];
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const jobs = mergeRipplingJobRows({
      ...greenhouse,
      kind: 'rippling',
      identifier: 'https://ats.rippling.com/rippling/jobs'
    }, items, 'https://ats.rippling.com/rippling/jobs', diagnostics);

    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'posting-1',
      title: 'Retail Account Associate',
      locationText: 'Boston, MA · Remote (Boston, Massachusetts, US)',
      sourceUrl: 'https://ats.rippling.com/rippling/jobs/posting-1'
    });
    expect(diagnostics).toEqual({ recordsSeen: 3, recordsRejected: 0, recordsDeduplicated: 1 });
  });
});

describe('Greenhouse source adapter', () => {
  it('normalizes job fields and strips markup from descriptions', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      jobs: [{
        id: 42,
        title: 'Warehouse Associate',
        absolute_url: 'https://boards.greenhouse.io/example/jobs/42',
        updated_at: '2026-11-10T12:00:00Z',
        content: '<p>Training provided</p><script>alert(1)</script>',
        location: { name: 'Bloomington, MN' },
        metadata: [{ name: 'Employment Type', value: 'Full-time' }]
      }]
    })));

    const jobs = await fetchGreenhouse(greenhouse);

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '42',
      title: 'Warehouse Associate',
      employerName: 'Example Employer',
      locationText: 'Bloomington, MN',
      employmentType: 'fulltime',
      descriptionText: 'Training provided',
      sourceUrl: 'https://boards.greenhouse.io/example/jobs/42'
    });
  });

  it('preserves long descriptions and paragraph/list structure beyond the old excerpt ceiling', async () => {
    const longDescription = '<p>Responsibilities</p><ul><li>Support customers</li><li>Resolve account issues</li></ul>' + 'Detailed duties. '.repeat(2400);
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      jobs: [{
        id: 48,
        title: 'Customer Support Specialist',
        absolute_url: 'https://boards.greenhouse.io/example/jobs/48',
        content: longDescription
      }]
    })));

    const jobs = await fetchGreenhouse(greenhouse);
    const description = jobs[0]?.descriptionText ?? '';
    expect(description.length).toBeGreaterThan(30000);
    expect(description).toContain('Responsibilities');
    expect(description).toContain('• Support customers');
    expect(description).toContain('• Resolve account issues');
  });

  it('retries oversized boards without descriptions and accepts documented null metadata', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('{"jobs":[]}', {
        status: 200,
        headers: { 'content-type': 'application/json', 'content-length': String(6 * 1024 * 1024) }
      }))
      .mockResolvedValueOnce(jsonResponse({
        jobs: [{
          id: 127817,
          title: 'Vault Designer',
          updated_at: '2016-01-14T10:55:28-05:00',
          location: { name: 'NYC' },
          absolute_url: 'https://boards.greenhouse.io/example/jobs/127817',
          metadata: null
        }],
        meta: { total: 1 }
      }));
    vi.stubGlobal('fetch', request);

    const jobs = await fetchGreenhouse(greenhouse);

    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0]?.[0]).toBe('https://boards-api.greenhouse.io/v1/boards/example/jobs?content=true');
    expect(request.mock.calls[1]?.[0]).toBe('https://boards-api.greenhouse.io/v1/boards/example/jobs');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '127817',
      title: 'Vault Designer',
      locationText: 'NYC',
      descriptionText: null,
      hourlyPayRange: null
    });
  });

  it('accepts nullable Greenhouse fields and skips malformed individual postings', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      jobs: [
        {
          id: 45,
          title: 'Support Specialist',
          absolute_url: null,
          updated_at: null,
          content: null,
          location: null,
          metadata: [{ id: 9, name: 'Employment Type', value: null, value_type: 'text' }, null]
        },
        { id: 46, title: 42, location: { name: 'Minneapolis, MN' } }
      ],
      meta: { total: 2 }
    })));

    const jobs = await fetchGreenhouse(greenhouse);

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '45',
      title: 'Support Specialist',
      locationText: null,
      employmentType: null,
      workArrangement: null,
      descriptionText: null,
      postedAt: null,
      sourceUrl: null,
      applyUrl: null
    });
  });

  it('extracts explicit hourly pay from compensation metadata', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      jobs: [{
        id: 43,
        title: 'Customer Service Representative',
        metadata: [
          { name: 'Employment Type', value: 'Full-time' },
          { name: 'Salary Range', value: '$18.50 to $22.75 per hour' }
        ]
      }]
    })));

    const jobs = await fetchGreenhouse(greenhouse);

    expect(jobs[0]?.hourlyPayRange).toEqual({ minCents: 1850, maxCents: 2275 });
  });

  it('does not treat annual compensation as hourly pay', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      jobs: [{
        id: 44,
        title: 'Operations Associate',
        metadata: [{ name: 'Salary Range', value: '$45,000-$55,000 per year' }]
      }]
    })));

    const jobs = await fetchGreenhouse(greenhouse);

    expect(jobs[0]?.hourlyPayRange).toBeNull();
  });

  it('rejects invalid board identifiers before making a request', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);

    await expect(fetchGreenhouse({ ...greenhouse, identifier: '../private' }))
      .rejects.toThrow('Invalid Greenhouse board identifier.');
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects malformed job-board payloads', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ jobs: 'not-an-array' })));

    await expect(fetchGreenhouse(greenhouse))
      .rejects.toThrow('Greenhouse response did not match the expected format.');
  });
});

describe('Lever source adapter', () => {
  it('normalizes postings and ignores non-HTTPS listing links', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([{
      id: 'posting-7',
      text: 'Customer Support Associate',
      hostedUrl: 'javascript:alert(1)',
      applyUrl: 'https://jobs.lever.co/example/posting-7',
      descriptionPlain: 'High school diploma accepted',
      createdAt: 1794312000000,
      workplaceType: 'hybrid',
      categories: {
        location: 'Minneapolis, MN',
        commitment: 'Full-time'
      }
    }])));

    const jobs = await fetchLever(lever);

    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'posting-7',
      title: 'Customer Support Associate',
      employmentType: 'fulltime',
      workArrangement: 'hybrid',
      locationText: 'Minneapolis, MN',
      descriptionText: 'High school diploma accepted',
      sourceUrl: null,
      applyUrl: 'https://jobs.lever.co/example/posting-7'
    });
    expect(jobs[0]?.postedAt).toBe(new Date(1794312000000).toISOString());
  });

  it('rejects invalid site identifiers before making a request', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);

    await expect(fetchLever({ ...lever, identifier: 'example site' }))
      .rejects.toThrow('Invalid Lever site identifier.');
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects HTTPS listing links containing embedded credentials', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([{
      id: 'credential-url',
      text: 'Credential URL Test',
      hostedUrl: 'https://trusted.example@evil.example/posting',
      applyUrl: 'https://user:password@jobs.lever.co/example/posting'
    }])));

    const jobs = await fetchLever(lever);

    expect(jobs[0]?.sourceUrl).toBeNull();
    expect(jobs[0]?.applyUrl).toBeNull();
  });

  it('rejects malformed postings', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([{ id: 'missing-title' }])));

    await expect(fetchLever(lever))
      .rejects.toThrow('Lever response did not match the expected format.');
  });


describe('additional public ATS adapters', () => {
  it('normalizes published Ashby postings without including unlisted jobs', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      jobs: [
        {
          title: 'Support Specialist',
          location: 'Minneapolis, MN',
          workplaceType: 'Hybrid',
          isRemote: true,
          isListed: true,
          descriptionHtml: '<p>Support customers</p>',
          descriptionPlain: 'Support customers',
          employmentType: 'FullTime',
          publishedAt: '2026-11-10T12:00:00Z',
          jobUrl: 'https://jobs.ashbyhq.com/example/support-specialist',
          applyUrl: 'https://jobs.ashbyhq.com/example/apply',
          compensation: {
            summaryComponents: [{
              compensationType: 'Salary',
              interval: '1 HOUR',
              currencyCode: 'USD',
              minValue: 24,
              maxValue: 31.5
            }]
          }
        },
        {
          title: 'Unlisted Role',
          isListed: false,
          jobUrl: 'https://jobs.ashbyhq.com/example/unlisted'
        }
      ]
    }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchAshby({ ...greenhouse, kind: 'ashby' });
    expect(new URL(String(request.mock.calls[0]?.[0])).searchParams.get('includeCompensation')).toBe('true');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'support-specialist',
      title: 'Support Specialist',
      employerName: 'Example Employer',
      locationText: 'Minneapolis, MN',
      employmentType: 'fulltime',
      workArrangement: 'hybrid',
      descriptionText: 'Support customers',
      sourceUrl: 'https://jobs.ashbyhq.com/example/support-specialist',
      applyUrl: 'https://jobs.ashbyhq.com/example/apply',
      hourlyPayRange: { minCents: 2400, maxCents: 3150 }
    });
  });

  it('uses SmartRecruiters public postings and reads full job descriptions', async () => {
    const request = vi.fn<typeof fetch>().mockImplementation(async (url) => {
      const value = String(url);
      if (value.includes('/postings?')) {
        return jsonResponse({ content: [{
          id: 'sr-905',
          name: 'Operations Associate',
          releasedDate: '2026-11-10T12:00:00Z',
          location: { city: 'Minneapolis', region: 'MN', country: 'us' },
          typeOfEmployment: { label: 'Permanent' }
        }] });
      }
      return jsonResponse({
        id: 'sr-905',
        name: 'Operations Associate',
        company: { name: 'Example Operations' },
        location: { city: 'Minneapolis', region: 'MN', country: 'us', remote: true },
        typeOfEmployment: { label: 'Permanent' },
        releasedDate: '2026-11-10T12:00:00Z',
        applyUrl: 'https://careers.smartrecruiters.com/Example/sr-905-operations-associate',
        jobAd: { sections: {
          jobDescription: { title: 'Job Description', text: 'Coordinate customer operations.' },
          qualifications: { title: 'Qualifications', text: 'Customer service experience required.' }
        } }
      });
    });
    vi.stubGlobal('fetch', request);
    const jobs = await fetchSmartRecruiters({ ...greenhouse, kind: 'smartrecruiters', identifier: 'example' }, {
      searchQuery: 'operations', targetTitles: ['Operations Associate'], locationLabel: 'Minneapolis, MN'
    });
    expect(request).toHaveBeenCalledTimes(2);
    const listUrl = new URL(String(request.mock.calls[0]?.[0]));
    expect(listUrl.searchParams.get('limit')).toBe('50');
    expect(listUrl.searchParams.get('q')).toContain('operations');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'sr-905',
      title: 'Operations Associate',
      employerName: 'Example Operations',
      employmentType: null,
      employmentRelationship: 'permanent',
      workArrangement: 'remote',
      locationText: 'Minneapolis, MN, us',
      descriptionText: 'Job Description\nCoordinate customer operations.\n\nQualifications\nCustomer service experience required.',
      applyUrl: 'https://careers.smartrecruiters.com/Example/sr-905-operations-associate'
    });
  });

  it('rejects invalid public ATS board identifiers without network access', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);
    await expect(fetchAshby({ ...greenhouse, kind: 'ashby', identifier: '../private' }))
      .rejects.toThrow('Invalid Ashby job board identifier.');
    await expect(fetchSmartRecruiters({ ...greenhouse, kind: 'smartrecruiters', identifier: 'with spaces' }, {
      searchQuery: '', targetTitles: [], locationLabel: ''
    })).rejects.toThrow('Invalid SmartRecruiters company identifier.');
    expect(request).not.toHaveBeenCalled();
  });
});

describe('additional job feed adapters', () => {
  it('normalizes Jobicy public feed results and retains the original listing link', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      jobs: [{
        id: 901,
        jobTitle: 'Customer Support Associate',
        companyName: 'Example Remote',
        jobGeo: 'USA',
        jobType: ['full time'],
        jobDescription: '<p>Training provided</p>',
        pubDate: '2026-11-10T10:00:00Z',
        url: 'https://jobicy.com/jobs/901',
        salaryMin: 20,
        salaryMax: 24,
        salaryPeriod: 'hourly'
      }]
    })));
    const jobs = await fetchJobicy({ ...greenhouse, kind: 'jobicy' }, {
      searchQuery: '', targetTitles: ['Customer Support Associate'], locationLabel: 'Minneapolis, MN'
    });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '901',
      title: 'Customer Support Associate',
      employerName: 'Example Remote',
      employmentType: 'fulltime',
      descriptionText: 'Training provided',
      sourceUrl: 'https://jobicy.com/jobs/901',
      hourlyPayRange: { minCents: 2000, maxCents: 2400 }
    });
  });

  it('paginates and deduplicates Himalayas remote jobs, preserves application URLs, and caches feed pages', async () => {
    vi.stubEnv('HIMALAYAS_API_KEY', '');
    const now = Math.floor(Date.now() / 1000);
    const firstJob = {
      guid: 'himalayas-remote-support-1',
      title: 'Remote Support Specialist',
      companyName: 'Example Remote',
      employmentType: 'Full Time',
      locationRestrictions: [],
      description: '<p>Support customers remotely.</p>',
      pubDate: now - 3600,
      expiryDate: now + 86400,
      applicationLink: 'https://apply.example.com/form?id=1&utm_source=himalayas',
      minSalary: 23,
      maxSalary: 28,
      salaryPeriod: 'hourly',
      currency: 'USD'
    };
    const secondJob = {
      guid: 'himalayas-remote-operations-2',
      title: 'Remote Operations Coordinator',
      companyName: 'Example Operations',
      employmentType: 'Contractor',
      locationRestrictions: ['US'],
      description: 'Coordinate service delivery.',
      pubDate: now - 7200,
      expiryDate: now + 172800,
      applicationLink: 'https://apply.example.com/roles/2'
    };
    const request = vi.fn<typeof fetch>((input) => {
      const page = new URL(String(input)).searchParams.get('page');
      const jobs = page === '1' ? [firstJob]
        : page === '2' ? [firstJob, secondJob] : [];
      return Promise.resolve(jsonResponse({ jobs }));
    });
    vi.stubGlobal('fetch', request);
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const config = { ...greenhouse, kind: 'himalayas' as const, identifier: 'US' };
    const options = { searchQuery: 'support', targetTitles: [], locationLabel: 'Minneapolis, MN' };
    const jobs = await fetchHimalayas(config, options, diagnostics);
    expect(request.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('page'))).toEqual(['1', '2', '3']);
    expect(new URL(String(request.mock.calls[0]?.[0])).searchParams.get('q')).toBe('support');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'himalayas-remote-support-1',
      title: 'Remote Support Specialist',
      employerName: 'Example Remote',
      locationText: 'Remote · US eligible',
      workArrangement: 'remote',
      employmentType: 'fulltime',
      sourceUrl: 'https://himalayas.app',
      applyUrl: 'https://apply.example.com/form?id=1&utm_source=himalayas',
      hourlyPayRange: { minCents: 2300, maxCents: 2800 }
    });
    expect(jobs[0]?.validThrough).toBe(new Date((now + 86400) * 1000).toISOString());
    expect(jobs[1]?.employmentType).toBe('contract');
    expect(diagnostics).toEqual({ recordsSeen: 3, recordsRejected: 0, recordsDeduplicated: 1 });
    await fetchHimalayas(config, options);
    expect(request).toHaveBeenCalledTimes(3);
  });

  it('rejects expired Himalayas jobs and unsafe application URLs', async () => {
    const now = Math.floor(Date.now() / 1000);
    const invalidJobs = [
      { guid: 'expired-job', title: 'Expired', companyName: 'Example', expiryDate: now - 60, applicationLink: 'https://apply.example.com/expired' },
      { guid: 'unsafe-link-job', title: 'Unsafe', companyName: 'Example', expiryDate: now + 3600, applicationLink: 'javascript:alert(1)' }
    ];
    const request = vi.fn<typeof fetch>((input) => Promise.resolve(jsonResponse({
      jobs: new URL(String(input)).searchParams.get('page') === '1' ? invalidJobs : []
    })));
    vi.stubGlobal('fetch', request);
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const jobs = await fetchHimalayas({ ...greenhouse, kind: 'himalayas', identifier: 'US' }, {
      searchQuery: '', targetTitles: [], locationLabel: 'United States'
    }, diagnostics);
    expect(jobs).toHaveLength(0);
    expect(diagnostics).toEqual({ recordsSeen: 2, recordsRejected: 2, recordsDeduplicated: 0 });
    expect(request).toHaveBeenCalledTimes(2);
  });

  it('normalizes Remote OK entries and marks them as remote', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([
      { legal: 'feed metadata' },
      {
        id: 902, position: 'Remote Support Specialist', company: 'Example Remote',
        location: 'Worldwide', tags: ['support', 'full-time'],
        description: '<p>Customer service experience</p>', date: '2026-11-10T12:00:00Z',
        url: 'https://remoteok.com/remote-jobs/902'
      }
    ])));
    const jobs = await fetchRemoteOk({ ...lever, kind: 'remoteok' });
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '902',
      workArrangement: 'remote',
      sourceUrl: 'https://remoteok.com/remote-jobs/902',
      employmentType: 'fulltime'
    });
  });

  it('uses Adzuna credentials and normalized search preferences', async () => {
    vi.stubEnv('ADZUNA_APP_ID', 'test-id');
    vi.stubEnv('ADZUNA_APP_KEY', 'test-key');
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      results: [{
        id: '903',
        title: 'Operations Associate',
        company: { display_name: 'Example Operations' },
        location: { display_name: 'Minneapolis, MN' },
        contract_time: 'full_time',
        contract_type: 'permanent',
        description: 'Operations support and training',
        created: '2026-11-10T12:00:00Z',
        redirect_url: 'https://www.adzuna.com/details/903'
      }]
    }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchAdzuna({ ...greenhouse, kind: 'adzuna', identifier: 'us' }, {
      searchQuery: 'operations associate', targetTitles: ['Operations Associate'], locationLabel: 'Minneapolis, MN'
    });
    expect(new URL(String(request.mock.calls[0]?.[0])).searchParams.get('what')).toBe('operations associate');
    expect(jobs[0]).toMatchObject({
      sourceJobId: '903',
      title: 'Operations Associate',
      employerName: 'Example Operations',
      employmentType: 'fulltime',
      sourceUrl: 'https://www.adzuna.com/details/903'
    });
  });


  it('counts overlapping aggregator query results as provider-level duplicates', async () => {
    vi.stubEnv('ADZUNA_APP_ID', 'test-id');
    vi.stubEnv('ADZUNA_APP_KEY', 'test-key');
    const request = vi.fn<typeof fetch>((input) => {
      const query = new URL(String(input)).searchParams.get('what') ?? '';
      return Promise.resolve(jsonResponse({
        results: [{
          id: query === 'stock associate' ? 'adzuna-distinct' : 'adzuna-shared',
          title: 'Retail Associate',
          company: { display_name: 'Overlap Retailer' },
          location: { display_name: 'Minneapolis, MN' },
          redirect_url: 'https://www.adzuna.com/details/' + (query === 'stock associate' ? 'distinct' : 'shared')
        }]
      }));
    });
    vi.stubGlobal('fetch', request);
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const jobs = await fetchAdzuna({ ...greenhouse, kind: 'adzuna', identifier: 'us' }, {
      searchQuery: '',
      targetTitles: ['Retail Associate'],
      locationLabel: ''
    }, diagnostics);
    expect(jobs).toHaveLength(2);
    expect(diagnostics).toEqual({ recordsSeen: 3, recordsRejected: 0, recordsDeduplicated: 1 });
  });

  it('paginates Adzuna results beyond the first 100 postings', async () => {
    vi.stubEnv('ADZUNA_APP_ID', 'test-id');
    vi.stubEnv('ADZUNA_APP_KEY', 'test-key');
    const request = vi.fn<typeof fetch>((input) => {
      const page = Number(new URL(String(input)).pathname.split('/').at(-1));
      const count = page === 1 ? 100 : 4;
      return Promise.resolve(jsonResponse({
        results: Array.from({ length: count }, (_, index) => ({
          id: 'adzuna-' + page + '-' + index,
          title: 'Retail Associate',
          company: { display_name: 'Paged Retailer' },
          location: { display_name: 'Minneapolis, MN' },
          redirect_url: 'https://www.adzuna.com/details/' + page + '-' + index
        }))
      }));
    });
    vi.stubGlobal('fetch', request);
    const jobs = await fetchAdzuna({ ...greenhouse, kind: 'adzuna', identifier: 'us' }, {
      searchQuery: 'retail associate', targetTitles: [], locationLabel: 'Minneapolis, MN'
    });
    expect(jobs).toHaveLength(104);
    expect(request).toHaveBeenCalledTimes(2);
    expect(new URL(String(request.mock.calls[0]?.[0])).pathname).toMatch(/\/search\/1$/);
    expect(new URL(String(request.mock.calls[1]?.[0])).pathname).toMatch(/\/search\/2$/);
  });

  it('expands retail target titles into bounded distinct search variants', async () => {
    vi.stubEnv('ADZUNA_APP_ID', 'test-id');
    vi.stubEnv('ADZUNA_APP_KEY', 'test-key');
    const request = vi.fn<typeof fetch>((input) => {
      const query = new URL(String(input)).searchParams.get('what') ?? '';
      return Promise.resolve(jsonResponse({
        results: [{
          id: 'adzuna-' + query.toLowerCase().replace(/\s+/g, '-'),
          title: query,
          company: { display_name: 'Paged Retailer' },
          location: { display_name: 'Minneapolis, MN' },
          redirect_url: 'https://www.adzuna.com/details/' + encodeURIComponent(query)
        }]
      }));
    });
    vi.stubGlobal('fetch', request);
    const jobs = await fetchAdzuna({ ...greenhouse, kind: 'adzuna', identifier: 'us' }, {
      searchQuery: '',
      targetTitles: ['Retail Associate'],
      locationLabel: 'Minneapolis, MN'
    });
    const queries = request.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('what'));
    expect(queries).toEqual(['Retail Associate', 'cashier', 'stock associate']);
    expect(jobs).toHaveLength(3);
  });


  it('expands aggregator searches across nearby postal codes within a bounded request budget', async () => {
    vi.stubEnv('ADZUNA_APP_ID', 'test-id');
    vi.stubEnv('ADZUNA_APP_KEY', 'test-key');
    const request = vi.fn<typeof fetch>((input) => {
      const url = new URL(String(input));
      const location = url.searchParams.get('where') ?? 'unknown';
      const query = url.searchParams.get('what') ?? 'all';
      return Promise.resolve(jsonResponse({
        results: [{
          id: 'nearby-' + location + '-' + query,
          title: query,
          company: { display_name: 'Nearby Retailer' },
          location: { display_name: location + ', MN' },
          redirect_url: 'https://www.adzuna.com/details/' + encodeURIComponent(location + '-' + query)
        }]
      }));
    });
    vi.stubGlobal('fetch', request);
    const jobs = await fetchAdzuna({ ...greenhouse, kind: 'adzuna', identifier: 'us' }, {
      searchQuery: '',
      targetTitles: ['Retail Associate'],
      locationLabel: 'Bloomington, MN',
      nearbyPostalCodes: ['55420', '55425', '55431'], radiusMiles: 40
    });
    const locations = new Set(request.mock.calls.map(([input]) => new URL(String(input)).searchParams.get('where')));
    expect(new URL(String(request.mock.calls[0]?.[0])).searchParams.get('distance')).toBe('40');
    expect(locations).toEqual(new Set(['55420', '55425', '55431']));
    expect(request).toHaveBeenCalledTimes(9);
    expect(jobs).toHaveLength(9);
  });

  it('does not exceed ten provider requests when all aggregator pages are full', async () => {
    vi.stubEnv('ADZUNA_APP_ID', 'test-id');
    vi.stubEnv('ADZUNA_APP_KEY', 'test-key');
    const request = vi.fn<typeof fetch>((input) => {
      const url = new URL(String(input));
      const page = url.pathname.split('/').at(-1);
      const location = url.searchParams.get('where') ?? 'unknown';
      const query = url.searchParams.get('what') ?? 'all';
      return Promise.resolve(jsonResponse({
        results: Array.from({ length: 100 }, (_, index) => ({
          id: 'budget-' + location + '-' + query + '-' + page + '-' + index,
          title: 'Retail Associate',
          company: { display_name: 'Budget Retailer' },
          location: { display_name: location },
          redirect_url: 'https://www.adzuna.com/details/' + location + '-' + page + '-' + index
        }))
      }));
    });
    vi.stubGlobal('fetch', request);
    const jobs = await fetchAdzuna({ ...greenhouse, kind: 'adzuna', identifier: 'us' }, {
      searchQuery: '',
      targetTitles: ['Retail Associate'],
      locationLabel: 'Bloomington, MN',
      nearbyPostalCodes: ['55420', '55425', '55431']
    });
    expect(request).toHaveBeenCalledTimes(10);
    expect(jobs.length).toBeGreaterThan(0);
    expect(jobs.length).toBeLessThanOrEqual(1000);
  });

  it('uses the authenticated public-search USAJOBS contract', async () => {
    vi.stubEnv('USAJOBS_API_KEY', 'test-key');
    vi.stubEnv('USAJOBS_USER_AGENT_EMAIL', 'maxer@example.com');
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      SearchResult: {
        SearchResultItems: [{
          MatchedObjectId: '904',
          MatchedObjectDescriptor: {
            PositionID: '904',
            PositionTitle: 'Program Support Assistant',
            OrganizationName: 'Example Agency',
            PositionLocationDisplay: 'Minneapolis, Minnesota',
            PositionURI: 'https://www.usajobs.gov/job/904',
            PositionSchedule: [{ Name: 'Full-time' }],
            PositionOfferingType: [{ Name: 'Permanent' }],
            PublicationStartDate: '2026-11-10T12:00:00Z',
            UserArea: { Details: { JobSummary: 'Administrative support.' } }
          }
        }]
      }
    }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchUsaJobs({ ...greenhouse, kind: 'usajobs' }, {
      searchQuery: 'program support', targetTitles: [], locationLabel: 'Minneapolis, MN'
    });
    const init = request.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get('Authorization-Key')).toBe('test-key');
    expect(jobs[0]).toMatchObject({
      sourceJobId: '904',
      title: 'Program Support Assistant',
      employerName: 'Example Agency',
      employmentType: 'fulltime',
      employmentRelationship: 'permanent',
      isGovernment: true
    });
  });
});

  it('paginates USAJOBS search results and honors the API page count', async () => {
    vi.stubEnv('USAJOBS_API_KEY', 'test-key');
    vi.stubEnv('USAJOBS_USER_AGENT_EMAIL', 'maxer@example.com');
    const request = vi.fn<typeof fetch>((input) => {
      const page = Number(new URL(String(input)).searchParams.get('Page'));
      const count = page === 1 ? 100 : 3;
      return Promise.resolve(jsonResponse({
        SearchResult: {
          NumberOfPages: 2,
          SearchResultItems: Array.from({ length: count }, (_, index) => ({
            MatchedObjectId: 'usajobs-' + page + '-' + index,
            MatchedObjectDescriptor: {
              PositionID: 'usajobs-' + page + '-' + index,
              PositionTitle: 'Program Support Assistant',
              OrganizationName: 'Example Agency',
              PositionLocationDisplay: 'Minneapolis, Minnesota',
              PositionURI: 'https://www.usajobs.gov/job/' + page + '-' + index
            }
          }))
        }
      }));
    });
    vi.stubGlobal('fetch', request);
    const jobs = await fetchUsaJobs({ ...greenhouse, kind: 'usajobs' }, {
      searchQuery: 'program support', targetTitles: [], locationLabel: 'Minneapolis, MN', radiusMiles: 40
    });
    expect(new URL(String(request.mock.calls[0]?.[0])).searchParams.get('Radius')).toBe('40');
    expect(jobs).toHaveLength(103);
    expect(request).toHaveBeenCalledTimes(2);
    expect(new URL(String(request.mock.calls[0]?.[0])).searchParams.get('Page')).toBe('1');
    expect(new URL(String(request.mock.calls[1]?.[0])).searchParams.get('Page')).toBe('2');
  });

});

describe('expanded public employer board adapters', () => {
  it('reads Breezy public JSON feeds and normalizes published roles', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse([{
      id: 'breezy-101',
      name: 'Customer Support Associate',
      url: 'https://example.breezy.hr/p/breezy-101',
      location: { name: 'Remote - United States' },
      type: { name: 'Full-time' },
      published_date: '2026-11-10T12:00:00Z'
    }]));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchBreezy({ ...greenhouse, kind: 'breezy', identifier: 'example' });
    expect(String(request.mock.calls[0]?.[0])).toBe('https://example.breezy.hr/json');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'breezy-101',
      title: 'Customer Support Associate',
      employerName: 'Example Employer',
      locationText: 'Remote - United States',
      employmentType: 'fulltime',
      workArrangement: 'remote',
      postedAt: '2026-11-10T12:00:00.000Z',
      sourceUrl: 'https://example.breezy.hr/p/breezy-101'
    });
  });

  it('reads Recruitee public offers and preserves structured location and description', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ offers: [{
      id: 202,
      title: 'Operations Coordinator',
      location: 'Minneapolis, MN',
      employment_type_code: 'fulltime',
      published_at: '2026-11-11T09:30:00Z',
      description: '<p>Coordinate daily operations.</p>',
      careers_url: 'https://example.recruitee.com/o/operations-coordinator'
    }] }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchRecruitee({ ...greenhouse, kind: 'recruitee', identifier: 'example' });
    expect(String(request.mock.calls[0]?.[0])).toBe('https://example.recruitee.com/api/offers/');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '202',
      title: 'Operations Coordinator',
      employmentType: 'fulltime',
      locationText: 'Minneapolis, MN',
      descriptionText: 'Coordinate daily operations.',
      sourceUrl: 'https://example.recruitee.com/o/operations-coordinator',
      postedAt: '2026-11-11T09:30:00.000Z'
    });
  });

  it('reads Teamtailor jobs.json and uses schema.org location fields', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ items: [{
      id: 'teamtailor-303',
      title: 'Technical Support Engineer',
      url: 'https://example.teamtailor.com/jobs/303',
      date_published: '2026-11-12T08:00:00Z',
      content_html: '<p>Resolve technical support issues.</p>',
      _jobposting: {
        employmentType: 'FULL_TIME',
        jobLocation: [{ address: {
          addressLocality: 'Minneapolis',
          addressRegion: 'MN',
          addressCountry: 'US'
        } }]
      }
    }] }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchTeamtailor({ ...greenhouse, kind: 'teamtailor', identifier: 'example' });
    expect(String(request.mock.calls[0]?.[0])).toBe('https://example.teamtailor.com/jobs.json');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'teamtailor-303',
      title: 'Technical Support Engineer',
      employmentType: 'fulltime',
      locationText: 'Minneapolis, MN, US',
      descriptionText: 'Resolve technical support issues.',
      sourceUrl: 'https://example.teamtailor.com/jobs/303'
    });
  });

  it('accepts dotted Ashby board slugs from the complete directory', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({ jobs: [] }));
    vi.stubGlobal('fetch', request);
    await expect(fetchAshby({ ...greenhouse, kind: 'ashby', identifier: 'mistral.ai' })).resolves.toEqual([]);
    expect(String(request.mock.calls[0]?.[0])).toContain('/job-board/mistral.ai?');
  });

  it('rejects invalid added-provider identifiers without network access', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);
    await expect(fetchBreezy({ ...greenhouse, kind: 'breezy', identifier: '../private' }))
      .rejects.toThrow('Invalid Breezy board identifier.');
    await expect(fetchRecruitee({ ...greenhouse, kind: 'recruitee', identifier: 'company name' }))
      .rejects.toThrow('Invalid Recruitee board identifier.');
    await expect(fetchTeamtailor({ ...greenhouse, kind: 'teamtailor', identifier: 'bad/url' }))
      .rejects.toThrow('Invalid Teamtailor board identifier.');
    expect(request).not.toHaveBeenCalled();
  });
});


describe('Workable and Personio public job adapters', () => {
  it('normalizes the Workable public jobs widget, description, dates and destination links', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, {
        status: 302,
        headers: { location: 'https://apply.workable.com/api/v1/widget/accounts/example-retail?details=true' }
      }))
      .mockResolvedValueOnce(jsonResponse({
      name: 'Example Retail',
      jobs: [{
        title: 'Store Associate',
        shortcode: 'STOR123',
        code: 'R-123',
        city: 'Bloomington',
        state: 'MN',
        country: 'United States',
        employment_type: 'Part-time',
        workplace_type: 'on_site',
        telecommuting: false,
        published_on: '2026-11-13',
        created_at: '2026-11-12T08:00:00Z',
        description: '<p>Assist customers and restock shelves.</p>',
        url: 'https://www.workable.com/jobs/123',
        application_url: 'https://www.workable.com/jobs/123/candidates/new',
        shortlink: 'https://apply.workable.com/j/STOR123'
      }]
    }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchWorkable({ ...greenhouse, kind: 'workable', identifier: 'example-retail' });
    expect(String(request.mock.calls[0]?.[0])).toBe('https://www.workable.com/api/accounts/example-retail?details=true');
    expect(String(request.mock.calls[1]?.[0])).toBe('https://apply.workable.com/api/v1/widget/accounts/example-retail?details=true');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'example-retail:STOR123',
      title: 'Store Associate',
      employerName: 'Example Retail',
      locationText: 'Bloomington, MN, United States',
      employmentType: 'parttime',
      workArrangement: 'onsite',
      descriptionText: 'Assist customers and restock shelves.',
      postedAt: new Date('2026-11-13').toISOString(),
      sourceUrl: 'https://www.workable.com/jobs/123',
      applyUrl: 'https://www.workable.com/jobs/123/candidates/new'
    });
  });

  it('rejects Workable redirects to hosts outside the public widget endpoint', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, {
      status: 302,
      headers: { location: 'https://attacker.example/api/v1/widget/accounts/example-retail?details=true' }
    }));
    vi.stubGlobal('fetch', request);
    await expect(fetchWorkable({ ...greenhouse, kind: 'workable', identifier: 'example-retail' }))
      .rejects.toThrow('Workable redirected outside its documented public job feed.');
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('rejects invalid Workable account names before making a request', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);
    await expect(fetchWorkable({ ...greenhouse, kind: 'workable', identifier: '../private' }))
      .rejects.toThrow('Invalid Workable account identifier.');
    expect(request).not.toHaveBeenCalled();
  });

  it('normalizes Personio XML career feeds without credentials', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <workzag-jobs>
        <position>
          <id>98765</id>
          <subcompany>Example Retail Stores</subcompany>
          <office>Bloomington, MN</office>
          <department>Retail Operations</department>
          <name>Retail Team Member</name>
          <jobDescriptions>
            <jobDescription>
              <name>Responsibilities</name>
              <value><![CDATA[<p>Help customers and maintain store standards.</p>]]></value>
            </jobDescription>
            <jobDescription>
              <name>Requirements</name>
              <value><![CDATA[<p>Customer service experience is helpful.</p>]]></value>
            </jobDescription>
          </jobDescriptions>
          <employmentType>permanent</employmentType>
          <schedule>part-time</schedule>
          <createdAt>2026-11-12T10:00:00Z</createdAt>
        </position>
      </workzag-jobs>`;
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(xml, {
      status: 200,
      headers: { 'content-type': 'application/xml; charset=utf-8' }
    }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchPersonio({ ...greenhouse, kind: 'personio', identifier: 'example-retail' });
    expect(String(request.mock.calls[0]?.[0])).toBe('https://example-retail.jobs.personio.de/xml?language=en');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '98765',
      title: 'Retail Team Member',
      employerName: 'Example Retail Stores',
      locationText: 'Bloomington, MN',
      employmentType: 'parttime',
      employmentRelationship: 'permanent',
      descriptionText: 'Responsibilities\nHelp customers and maintain store standards.\n\nRequirements\nCustomer service experience is helpful.',
      postedAt: new Date('2026-11-12T10:00:00Z').toISOString(),
      sourceUrl: 'https://example-retail.jobs.personio.de/job/98765?language=en'
    });
  });

  it('rejects Personio XML entity declarations and invalid account names', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response('<!DOCTYPE x [<!ENTITY secret "x">]><workzag-jobs/>', {
      status: 200,
      headers: { 'content-type': 'application/xml' }
    }));
    vi.stubGlobal('fetch', request);
    await expect(fetchPersonio({ ...greenhouse, kind: 'personio', identifier: 'example-retail' }))
      .rejects.toThrow(/document type or entity declarations/i);
    await expect(fetchPersonio({ ...greenhouse, kind: 'personio', identifier: '../private' }))
      .rejects.toThrow('Invalid Personio account identifier.');
  });
});


describe('retail ATS adapters', () => {
  it('queries Workday and normalizes its public job posting feed', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({
        total: 1,
        jobPostings: [{
          title: 'Retail Store Associate',
          externalPath: '/job/Bloomington-MN/Retail-Store-Associate_R000123',
          locationsText: 'Bloomington, MN',
          postedOn: 'Posted 2 Days Ago',
          bulletFields: ['Part time']
        }]
      }))
      .mockResolvedValueOnce(jsonResponse({
        jobPostingInfo: {
          title: 'Retail Store Associate',
          jobReqId: 'R000123',
          timeType: 'Part time',
          location: { descriptor: 'Bloomington, MN' },
          jobDescription: '<p>Help customers and maintain store operations.</p>',
          externalUrl: 'https://target.wd5.myworkdayjobs.com/targetcareers/job/R000123'
        }
      }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchWorkday({
      ...greenhouse,
      kind: 'workday',
      identifier: 'target.wd5.myworkdayjobs.com/targetcareers'
    }, { searchQuery: 'retail associate', targetTitles: [], locationLabel: 'Minneapolis, MN' });
    const listInit = request.mock.calls[0]?.[1] as RequestInit;
    expect(listInit.method).toBe('POST');
    expect(JSON.parse(String(listInit.body))).toMatchObject({ limit: 20, searchText: 'retail associate' });
    expect(String(request.mock.calls[0]?.[0])).toBe('https://target.wd5.myworkdayjobs.com/wday/cxs/target/targetcareers/jobs');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'R000123',
      title: 'Retail Store Associate',
      locationText: 'Bloomington, MN',
      employmentType: 'parttime',
      descriptionText: 'Help customers and maintain store operations.',
      sourceUrl: 'https://target.wd5.myworkdayjobs.com/job/Bloomington-MN/Retail-Store-Associate_R000123'
    });
  });

  it('rejects invalid tenant hosts before making network requests', async () => {
    const request = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', request);
    await expect(fetchWorkday({ ...greenhouse, kind: 'workday', identifier: '127.0.0.1/internal' }, {
      searchQuery: '', targetTitles: [], locationLabel: ''
    })).rejects.toThrow('Invalid Workday board host and site identifier.');
    expect(request).not.toHaveBeenCalled();
  });
});

 
describe('CareerOneStop official Jobs V2 adapter', () => {
  it('uses Bearer auth and tags clearly identified public employers', async () => {
    vi.stubEnv('CAREERONESTOP_API_TOKEN', 'test-token');
    vi.stubEnv('CAREERONESTOP_USER_ID', 'maxer-test');
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      TotalJobCount: 1,
      Jobs: [{
        JvId: 'cos-123', JobTitle: 'Library Assistant', Company: 'City of Bloomington',
        DescriptionSnippet: 'Assist library visitors.', AcquisitionDate: '2026-11-13',
        URL: 'https://example.gov/jobs/123', Location: 'Bloomington, MN'
      }]
    }));
    vi.stubGlobal('fetch', request);
    const jobs = await fetchCareerOneStop({ ...greenhouse, kind: 'careeronestop' }, {
      searchQuery: 'library assistant', targetTitles: [], locationLabel: 'Bloomington, MN'
    });
    const init = request.mock.calls[0]?.[1] as RequestInit;
    expect(new Headers(init.headers).get('Authorization')).toBe('Bearer test-token');
    expect(String(request.mock.calls[0]?.[0])).toContain('/v2/jobsearch/maxer-test/library%20assistant/');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'cos-123', title: 'Library Assistant',
      employerName: 'City of Bloomington', isGovernment: true
    });
  });

  it('does not tag a private employer as government', async () => {
    vi.stubEnv('CAREERONESTOP_API_TOKEN', 'test-token');
    vi.stubEnv('CAREERONESTOP_USER_ID', 'maxer-test');
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      TotalJobCount: 1,
      Jobs: [{ JvId: 'cos-456', JobTitle: 'Sales Associate', Company: 'State Farm', URL: 'https://jobs.example.com/456' }]
    })));
    const jobs = await fetchCareerOneStop({ ...greenhouse, kind: 'careeronestop' }, {
      searchQuery: 'sales associate', targetTitles: [], locationLabel: 'Bloomington, MN'
    });
    expect(jobs[0]?.isGovernment).toBe(false);
  });
});

 
describe('Jooble public search API', () => {
  it('sends the documented POST request and normalizes job results', async () => {
    vi.stubEnv('JOOBLE_API_KEY', 'test-jooble-key');
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      totalCount: 1,
      jobs: [{
        id: 12345,
        title: 'Retail Store Associate',
        company: 'Example Retail',
        location: 'Bloomington, MN',
        type: 'Full-time',
        snippet: 'Assist customers and maintain store operations.',
        updated: '2026-11-14T12:00:00Z',
        link: 'https://jobs.example.test/12345'
      }]
    }));
    vi.stubGlobal('fetch', request);
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const jobs = await fetchJooble({ ...greenhouse, kind: 'jooble', identifier: 'us' }, {
      searchQuery: 'retail associate',
      targetTitles: [],
      locationLabel: 'Bloomington, MN',
      radiusMiles: 25
    }, diagnostics);
    expect(String(request.mock.calls[0]?.[0])).toBe('https://jooble.org/api/test-jooble-key');
    const init = request.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toMatchObject({
      keywords: 'retail associate',
      location: 'Bloomington, MN',
      ResultOnPage: 50,
      companysearch: false
    });
    expect(jobs).toMatchObject([{
      sourceJobId: '12345',
      title: 'Retail Store Associate',
      employerName: 'Example Retail',
      employmentType: 'fulltime',
      employmentRelationship: 'permanent',
      sourceUrl: 'https://jobs.example.test/12345'
    }]);
    expect(diagnostics).toEqual({ recordsSeen: 1, recordsRejected: 0, recordsDeduplicated: 0 });
  });

  it('requires a configured API key', async () => {
    vi.stubEnv('JOOBLE_API_KEY', '');
    await expect(fetchJooble({ ...greenhouse, kind: 'jooble', identifier: 'us' }, {
      searchQuery: '', targetTitles: [], locationLabel: 'United States'
    })).rejects.toThrow('Set JOOBLE_API_KEY');
  });
});


describe('deterministic provider outage handling', () => {
  it.each([429, 503])('surfaces HTTP %s and records a host cooldown', async (status) => {
    const config = { ...greenhouse, identifier: 'outage-' + randomUUID().replaceAll('-', '') };
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response('{"error":"temporarily unavailable"}', {
      status,
      headers: { 'content-type': 'application/json', 'retry-after': '1' }
    }));
    vi.stubGlobal('fetch', request);

    await expect(fetchGreenhouse(config)).rejects.toThrow('Source returned HTTP ' + status + '.');
    expect(request).toHaveBeenCalledOnce();

    const throttle = getDatabase().sqlite.prepare(
      'SELECT throttle_streak AS streak, cooldown_until AS cooldownUntil FROM source_http_host_limits WHERE host = ?'
    ).get('boards-api.greenhouse.io') as { streak: number; cooldownUntil: string | null } | undefined;
    expect(throttle?.streak).toBe(1);
    expect(Date.parse(throttle?.cooldownUntil ?? '')).toBeGreaterThan(Date.now());
  });

  it('preserves transport failures instead of reporting an empty result', async () => {
    const config = { ...greenhouse, identifier: 'transport-' + randomUUID().replaceAll('-', '') };
    const request = vi.fn<typeof fetch>().mockRejectedValue(new Error('Simulated provider connection reset.'));
    vi.stubGlobal('fetch', request);

    await expect(fetchGreenhouse(config)).rejects.toThrow('Simulated provider connection reset.');
    expect(request).toHaveBeenCalledOnce();
    const throttle = getDatabase().sqlite.prepare(
      'SELECT throttle_streak AS streak FROM source_http_host_limits WHERE host = ?'
    ).get('boards-api.greenhouse.io') as { streak: number } | undefined;
    expect(throttle?.streak ?? 0).toBe(0);
  });

  it('distinguishes a provider maintenance page from a valid empty jobs response', async () => {
    const config = { ...greenhouse, identifier: 'invalid-json-' + randomUUID().replaceAll('-', '') };
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>Maintenance</html>', {
      status: 200,
      headers: { 'content-type': 'text/html' }
    }));
    vi.stubGlobal('fetch', request);

    await expect(fetchGreenhouse(config)).rejects.toThrow('Source returned invalid JSON.');
    expect(request).toHaveBeenCalledOnce();
  });
});


describe('Remotive public remote-jobs API', () => {
  it('normalizes listings, preserves attribution, rejects non-Remotive links, and caches for six hours', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse({
      '0-legal-notice': 'Remotive API legal notice',
      'job-count': 2,
      jobs: [
        {
          id: 41,
          title: 'Support Engineer',
          company_name: 'Example Labs',
          url: 'https://remotive.com/remote-jobs/product/support-engineer-41',
          job_type: 'full_time',
          publication_date: '2026-11-30T10:00:00+02:00',
          candidate_required_location: 'United States',
          description: '<p>Provide <strong>technical support</strong> to customers.</p>'
        },
        {
          id: 42,
          title: 'Untrusted listing',
          company_name: 'Unknown',
          url: 'https://remotive.com.evil.test/remote-jobs/42',
          job_type: 'contract'
        }
      ]
    }));
    vi.stubGlobal('fetch', request);
    const diagnostics = { recordsSeen: 0, recordsRejected: 0, recordsDeduplicated: 0 };
    const config: SourceConfig = { ...greenhouse, kind: 'remotive', identifier: 'global' };
    const options = { searchQuery: '', targetTitles: [], locationLabel: '' };

    const jobs = await fetchRemotive(config, options, diagnostics);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: '41',
      title: 'Support Engineer',
      employerName: 'Example Labs',
      locationText: 'United States',
      employmentType: 'fulltime',
      workArrangement: 'remote',
      postedAt: '2026-11-30T08:00:00.000Z',
      sourceUrl: 'https://remotive.com/remote-jobs/product/support-engineer-41',
      applyUrl: 'https://remotive.com/remote-jobs/product/support-engineer-41'
    });
    expect(jobs[0]?.descriptionText).toContain('technical support');
    expect(diagnostics).toEqual({ recordsSeen: 2, recordsRejected: 1, recordsDeduplicated: 0 });

    const requestInput = request.mock.calls[0]?.[0];
    const requestUrl = requestInput instanceof Request ? requestInput.url : String(requestInput);
    expect(new URL(requestUrl).toString()).toBe('https://remotive.com/api/remote-jobs?limit=20');
    expect((await fetchRemotive(config, options)).map((job) => job.sourceJobId)).toEqual(['41']);
    expect(request).toHaveBeenCalledTimes(1);
  });
});
