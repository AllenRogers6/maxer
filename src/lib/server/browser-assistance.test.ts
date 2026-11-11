import { describe, expect, it } from 'vitest';
import { isPermittedBrowserRequestUrl, resolveSupportedApplicationUrl } from './browser-assistance.js';

describe('supported browser-assistance URLs', () => {
  it('accepts direct Greenhouse application pages', () => {
    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme/jobs/12345?gh_src=source#apply', 'greenhouse')).toEqual({
      provider: 'greenhouse',
      url: 'https://boards.greenhouse.io/acme/jobs/12345?gh_src=source',
      host: 'boards.greenhouse.io'
    });
  });

  it('accepts direct Lever application pages', () => {
    expect(resolveSupportedApplicationUrl('https://jobs.lever.co/acme/7d1f6a5e-1a2b-4c3d-8e9f-123456789abc', 'lever')).toMatchObject({
      provider: 'lever',
      host: 'jobs.lever.co'
    });
  });

  it('rejects unsupported, mismatched, non-HTTPS, and malformed destinations', () => {
    for (const value of [
      'http://boards.greenhouse.io/acme/jobs/12345',
      'https://boards.greenhouse.io.attacker.example/acme/jobs/12345',
      'https://boards.greenhouse.io:8443/acme/jobs/12345',
      'https://user:pass@boards.greenhouse.io/acme/jobs/12345',
      'https://example.com/acme/jobs/12345',
      'not a URL'
    ]) {
      expect(resolveSupportedApplicationUrl(value, null)).toBeNull();
    }

    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme/jobs/12345', 'lever')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://boards.greenhouse.io/acme')).toBeNull();
    expect(resolveSupportedApplicationUrl('https://jobs.lever.co/acme')).toBeNull();
  });

  it('limits browser requests to the selected provider and supported challenge resources', () => {
    expect(isPermittedBrowserRequestUrl('https://boards.greenhouse.io/acme/jobs/12345', 'greenhouse')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://www.google.com/recaptcha/api.js', 'greenhouse')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://jobs.lever.co/acme/role', 'lever')).toBe(true);
    expect(isPermittedBrowserRequestUrl('https://example.com/script.js', 'lever')).toBe(false);
    expect(isPermittedBrowserRequestUrl('http://127.0.0.1:4173/api', 'greenhouse')).toBe(false);
    expect(isPermittedBrowserRequestUrl('https://boards.greenhouse.io:8443/acme/jobs/12345', 'greenhouse')).toBe(false);
  });
});
