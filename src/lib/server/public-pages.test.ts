import { describe, expect, it } from 'vitest';
import { extractJobPostingStructuredData, importJobPostingFromUrl, isAccessChallengePage, isAutomatedScrapingRestrictedHost, isPublicAddress, isRobotsAllowed, parseRobots } from './public-pages.js';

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

  it('decodes HTML entities and escaped tags into readable job descriptions', () => {
    const description = '&lt;div class="content-intro"&gt;&lt;p&gt;&lt;strong&gt;Who we are&lt;/strong&gt;&lt;/p&gt;&lt;p&gt;We build secure products.&lt;/p&gt;&lt;p&gt;&lt;strong&gt;Responsibilities&lt;/strong&gt;&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Build guardrails&lt;/li&gt;&lt;li&gt;Review risks&lt;/li&gt;&lt;/ul&gt;&lt;/div&gt;';
    const html = '<script type="application/ld+json">' + JSON.stringify({
      '@type': 'JobPosting',
      title: 'Staff Security Engineer',
      hiringOrganization: { name: 'Example Employer' },
      description
    }) + '</script>';
    const extracted = extractJobPostingStructuredData(html, pageUrl, 'Example')[0]?.descriptionText ?? '';
    expect(extracted).toContain('Who we are');
    expect(extracted).toContain('Responsibilities');
    expect(extracted).toContain('• Build guardrails');
    expect(extracted).toContain('• Review risks');
    expect(extracted).not.toContain('&lt;');
    expect(extracted).not.toContain('<p>');
  });

  it('preserves long formatted JobPosting descriptions', () => {
    const description = '<p>Role overview</p><ul><li>Support customers</li><li>Document resolutions</li></ul>' + 'Detailed responsibilities. '.repeat(1400);
    const html = '<script type="application/ld+json">' + JSON.stringify({
      '@type': 'JobPosting',
      title: 'Support Specialist',
      hiringOrganization: { name: 'Example Employer' },
      description
    }) + '</script>';

    const jobs = extractJobPostingStructuredData(html, pageUrl, 'Fallback Employer');
    const extracted = jobs[0]?.descriptionText ?? '';
    expect(extracted.length).toBeGreaterThan(30000);
    expect(extracted).toContain('Role overview');
    expect(extracted).toContain('• Support customers');
    expect(extracted).toContain('• Document resolutions');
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

  it('extracts normalized fields from Schema.org HTML microdata', () => {
    const html = `<article itemscope itemtype="https://schema.org/JobPosting">
      <h1 itemprop="title">Seasonal Store Associate</h1>
      <meta itemprop="validThrough" content="2099-12-31T23:59:00Z">
      <span itemprop="identifier" itemscope itemtype="https://schema.org/PropertyValue">
        <meta itemprop="value" content="retail-req-42">
      </span>
      <time itemprop="datePosted" datetime="2026-11-12">November 12, 2026</time>
      <div itemprop="hiringOrganization" itemscope itemtype="https://schema.org/Organization">
        <span itemprop="name">Example Retailer</span>
      </div>
      <div itemprop="jobLocation" itemscope itemtype="https://schema.org/Place">
        <div itemprop="address" itemscope itemtype="https://schema.org/PostalAddress">
          <span itemprop="addressLocality">Bloomington</span>
          <span itemprop="addressRegion">MN</span>
          <span itemprop="postalCode">55425</span>
          <meta itemprop="addressCountry" content="US">
        </div>
      </div>
      <span itemprop="employmentType">PART_TIME</span>
      <meta itemprop="jobLocationType" content="TELECOMMUTE">
      <div itemprop="description"><p>Assist customers and restock shelves.</p></div>
      <a itemprop="url" href="/jobs/retail-req-42">View job</a>
    </article>`;

    const jobs = extractJobPostingStructuredData(html, pageUrl, 'Fallback Employer');
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      sourceJobId: 'retail-req-42',
      title: 'Seasonal Store Associate',
      employerName: 'Example Retailer',
      locationText: 'Bloomington, MN, 55425, US',
      employmentType: 'parttime',
      workArrangement: 'remote',
      descriptionText: 'Assist customers and restock shelves.',
      sourceUrl: 'https://careers.example.test/jobs/retail-req-42',
      applyUrl: 'https://careers.example.test/jobs/retail-req-42'
    });
    expect(jobs[0]?.postedAt).toBe(new Date('2026-11-12').toISOString());
  });

  it('ignores expired Schema.org HTML microdata job postings', () => {
    const html = `<div itemscope itemtype="https://schema.org/JobPosting">
      <span itemprop="title">Expired Retail Role</span>
      <meta itemprop="validThrough" content="2000-01-01">
    </div>`;
    expect(extractJobPostingStructuredData(html, pageUrl, 'Example')).toEqual([]);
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


describe('public network destination validation', () => {
  it('accepts global addresses and rejects private, reserved, mapped, and link-local ranges', () => {
    expect(isPublicAddress('8.8.8.8')).toBe(true);
    expect(isPublicAddress('2606:4700:4700::1111')).toBe(true);
    for (const address of ['127.0.0.1', '10.0.0.1', '169.254.169.254', '192.0.2.10', '198.51.100.12', '224.0.0.1', '::1', 'fc00::1', 'fe80::1', '2001:db8::1', '::ffff:8.8.8.8']) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });
});


describe('restricted automated job board access', () => {
  it('blocks platforms that prohibit unauthorized scraping', () => {
    for (const host of ['indeed.com', 'careers.indeed.com', 'linkedin.com', 'www.linkedin.com', 'ziprecruiter.com', 'www.ziprecruiter.com']) {
      expect(isAutomatedScrapingRestrictedHost(host), host).toBe(true);
    }
    expect(isAutomatedScrapingRestrictedHost('careers.example.test')).toBe(false);
  });
});

describe('public page challenge handling', () => {
  it('recognizes common anti-bot challenge pages without executing them', () => {
    expect(isAccessChallengePage('<html><title>Just a moment...</title></html>')).toBe(true);
    expect(isAccessChallengePage('<script src="/cdn-cgi/challenge-platform/"></script>')).toBe(true);
    expect(isAccessChallengePage('<html><title>Careers</title><body>Open roles available</body></html>')).toBe(false);
  });
});

describe('user-directed single-posting import', () => {
  it('rejects non-HTTPS, restricted, and credentialed URLs before fetching', async () => {
    await expect(importJobPostingFromUrl('http://careers.example.test/jobs/1')).rejects.toThrow('public HTTPS');
    await expect(importJobPostingFromUrl('https://www.linkedin.com/jobs/view/1')).rejects.toThrow('unauthorized scraping');
    await expect(importJobPostingFromUrl('https://user:pass@careers.example.test/jobs/1')).rejects.toThrow('public HTTPS');
  });
});
