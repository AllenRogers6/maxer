import { describe, expect, it } from 'vitest';
import { extractJobPostingStructuredData, isRobotsAllowed, parseRobots } from './public-pages.js';

const pageUrl = 'https://careers.example.test/jobs/customer-support';

describe('JobPosting structured data extraction', () => {
  it('extracts normalized fields from nested JSON-LD graphs', () => {
    const html = `<html><head><link rel="canonical" href="/jobs/customer-support"></head><body>
      <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@graph": [{
          "@type": "JobPosting",
          "identifier": { "@type": "PropertyValue", "value": "role-123" },
          "title": "Customer Support Associate",
          "description": "<p>Help customers with account questions.</p><script>alert(1)<\\/script>",
          "datePosted": "2026-11-10",
          "validThrough": "2099-12-31T23:59:00Z",
          "employmentType": ["FULL_TIME"],
          "hiringOrganization": { "@type": "Organization", "name": "Example Support" },
          "jobLocation": [{
            "@type": "Place",
            "address": { "streetAddress": "10 Main St", "addressLocality": "Minneapolis", "addressRegion": "MN", "postalCode": "55401", "addressCountry": "US" }
          }],
          "jobLocationType": "TELECOMMUTE",
          "baseSalary": { "@type": "MonetaryAmount", "currency": "USD", "value": { "@type": "QuantitativeValue", "minValue": 22, "maxValue": 27, "unitText": "HOUR" } },
          "url": "/jobs/customer-support"
        }]
      }
      </script>
    </body></html>`;

    const jobs = extractJobPostingStructuredData(html, pageUrl, 'Fallback Employer');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'role-123',
      title: 'Customer Support Associate',
      employerName: 'Example Support',
      locationText: '10 Main St, Minneapolis, MN, 55401, US',
      employmentType: 'fulltime',
      workArrangement: 'remote',
      descriptionText: 'Help customers with account questions.',
      sourceUrl: pageUrl,
      applyUrl: pageUrl,
      hourlyPayRange: { minCents: 2200, maxCents: 2700 }
    });
    expect(jobs[0]?.postedAt).toBe(new Date('2026-11-10').toISOString());
  });

  it('ignores expired jobs and non-job JSON-LD entities', () => {
    const html = `<script type="application/ld+json">
      [
        { "@type": "Organization", "name": "Example" },
        { "@type": "JobPosting", "title": "Expired Role", "validThrough": "2000-01-01" }
      ]
    </script>`;
    expect(extractJobPostingStructuredData(html, pageUrl, 'Example')).toEqual([]);
  });

  it('does not accept application links on a different host', () => {
    const html = `<script type="application/ld+json">
      { "@type": "JobPosting", "title": "Support Agent", "url": "https://other.example.test/job/1" }
    </script>`;
    const jobs = extractJobPostingStructuredData(html, pageUrl, 'Example');
    expect(jobs[0]?.sourceUrl).toBe(pageUrl);
  });
});

describe('robots.txt policy', () => {
  it('honors the longest matching rule and allow wins ties', () => {
    const robots = parseRobots(`User-agent: *
Disallow: /private
Allow: /private/public
Disallow: /jobs/draft$
Sitemap: https://careers.example.test/sitemap.xml`);
    expect(isRobotsAllowed(new URL('https://careers.example.test/private/profile'), robots)).toBe(false);
    expect(isRobotsAllowed(new URL('https://careers.example.test/private/public/role'), robots)).toBe(true);
    expect(isRobotsAllowed(new URL('https://careers.example.test/jobs/draft'), robots)).toBe(false);
    expect(isRobotsAllowed(new URL('https://careers.example.test/jobs/draft/active'), robots)).toBe(true);
    expect(robots.sitemaps).toEqual(['https://careers.example.test/sitemap.xml']);
  });

  it('uses Maxer-specific rules when the site declares them', () => {
    const robots = parseRobots(`User-agent: *
Disallow: /
User-agent: Maxer/0.1
Allow: /jobs
Disallow: /account`);
    expect(isRobotsAllowed(new URL('https://careers.example.test/jobs'), robots)).toBe(true);
    expect(isRobotsAllowed(new URL('https://careers.example.test/account'), robots)).toBe(false);
  });
});
