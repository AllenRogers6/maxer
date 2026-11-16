import { describe, expect, it } from 'vitest';
import { isDiscoverySampleOnDomain } from './employer-discovery.js';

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
