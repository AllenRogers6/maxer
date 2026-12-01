import { describe, expect, it } from 'vitest';
import { employerDiscoveryImportSchema, isDiscoverySampleOnDomain, resolveEmployerDiscovery } from './employer-discovery.js';

describe('WDC employer discovery import schema', () => {
  it('validates bounded discovery imports through the shared route schema', () => {
    const valid = employerDiscoveryImportSchema.safeParse({
      candidates: [{
        domain: 'CAREERS.EXAMPLE.COM',
        jobPostingRecords: 12,
        samples: ['https://careers.example.com/jobs/1'],
        files: ['part-0001.gz']
      }]
    });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data).toMatchObject({
        sourceRelease: 'wdc-jobposting',
        candidates: [{ domain: 'careers.example.com', samples: ['https://careers.example.com/jobs/1'] }]
      });
    }
    expect(employerDiscoveryImportSchema.safeParse({
      candidates: [{ domain: 'example.com', jobPostingRecords: 1, samples: ['https://evil.example/jobs/1'] }]
    }).success).toBe(false);
    expect(employerDiscoveryImportSchema.safeParse({ candidates: [] }).success).toBe(false);
  });
});

describe('WDC employer discovery sample validation', () => {
  it('accepts the canonical domain and its www host', () => {
    expect(isDiscoverySampleOnDomain('https://careers.example.com/jobs/1', 'careers.example.com')).toBe(true);
    expect(isDiscoverySampleOnDomain('https://www.example.com/jobs/1', 'example.com')).toBe(true);
  });

  it('rejects non-HTTPS, credentials, ports, and unrelated subdomains', () => {
    expect(isDiscoverySampleOnDomain('http://example.com/jobs/1', 'example.com')).toBe(false);
    expect(isDiscoverySampleOnDomain('https://user@example.com/jobs/1', 'example.com')).toBe(false);
    expect(isDiscoverySampleOnDomain('https://example.com:8443/jobs/1', 'example.com')).toBe(false);
    expect(isDiscoverySampleOnDomain('https://jobs.example.com/jobs/1', 'example.com')).toBe(false);
  });
});

describe('WDC employer board resolution', () => {
  it('resolves ATS posting URLs into provider-specific source identifiers', () => {
    expect(resolveEmployerDiscovery('https://kohls.wd504.myworkdayjobs.com/en-US/kohlscareers/job/123', 'kohls.wd504.myworkdayjobs.com'))
      .toMatchObject({ kind: 'workday', identifier: 'kohls.wd504.myworkdayjobs.com/kohlscareers', providerDetected: true });
    expect(resolveEmployerDiscovery('https://acme.bamboohr.com/careers/42', 'acme.bamboohr.com'))
      .toMatchObject({ kind: 'bamboohr', identifier: 'https://acme.bamboohr.com/careers/list', providerDetected: true });
  });

  it('preserves the discovered sample URL for generic career-page sources', () => {
    expect(resolveEmployerDiscovery('https://careers.example.com/positions/retail-associate', 'careers.example.com'))
      .toMatchObject({
        kind: 'career_page',
        identifier: 'https://careers.example.com/positions/retail-associate',
        listingUrl: 'https://careers.example.com/positions/retail-associate',
        providerDetected: false
      });
  });

  it('rejects sample URLs outside the discovered host', () => {
    expect(resolveEmployerDiscovery('https://evil.example/jobs/1', 'careers.example.com')).toBeNull();
  });
});
