import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchGreenhouse, fetchLever, type SourceConfig } from './sources.js';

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
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Greenhouse source adapter', () => {
  it('normalizes job fields and strips markup from descriptions', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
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

  it('retries oversized boards without descriptions and accepts documented null metadata', async () => {
    const request = vi.fn()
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
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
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
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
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
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({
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
    const request = vi.fn();
    vi.stubGlobal('fetch', request);

    await expect(fetchGreenhouse({ ...greenhouse, identifier: '../private' }))
      .rejects.toThrow('Invalid Greenhouse board identifier.');
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects malformed job-board payloads', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ jobs: 'not-an-array' })));

    await expect(fetchGreenhouse(greenhouse))
      .rejects.toThrow('Greenhouse response did not match the expected format.');
  });
});

describe('Lever source adapter', () => {
  it('normalizes postings and ignores non-HTTPS listing links', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse([{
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
    const request = vi.fn();
    vi.stubGlobal('fetch', request);

    await expect(fetchLever({ ...lever, identifier: 'example site' }))
      .rejects.toThrow('Invalid Lever site identifier.');
    expect(request).not.toHaveBeenCalled();
  });

  it('rejects HTTPS listing links containing embedded credentials', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse([{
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
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse([{ id: 'missing-title' }])));

    await expect(fetchLever(lever))
      .rejects.toThrow('Lever response did not match the expected format.');
  });
});
