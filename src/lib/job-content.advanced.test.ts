import { describe, expect, it } from 'vitest';
import { parseJobContent } from './job-content.js';

describe('structured job content parser', () => {
  it('preserves nested list context, tables, bold headings, and full HTML entities', () => {
    const parsed = parseJobContent(
      '<section><p><strong>Required qualifications:</strong></p>' +
      '<ul><li>Experience with one of:<ul><li>Python</li><li>Go</li></ul></li></ul>' +
      '<table><tr><th>Database</th><td>PostgreSQL</td></tr></table>' +
      '<p>Caf&eacute; &mdash; fully decoded.</p></section>'
    );

    expect(parsed.normalizedText).toContain('Required qualifications');
    expect(parsed.normalizedText).toContain('  • Python');
    expect(parsed.normalizedText).toContain('Database | PostgreSQL');
    expect(parsed.normalizedText).toContain('Café — fully decoded.');
    const python = parsed.items.find((item) => item.category === 'skills' && item.text === 'Python');
    expect(python).toMatchObject({ depth: 1, parentText: 'Experience with one of:' });
    expect(parsed.normalizedText.slice(python!.startOffset, python!.endOffset)).toBe('Python');
  });

  it('scores flexible headings and resets at unknown headings', () => {
    const parsed = parseJobContent([
      'Requirements (must have)',
      '- 5+ years of experience with Kubernetes.',
      'About the team',
      '- Company culture copy that is not a role requirement.'
    ].join('\n'));

    expect(parsed.required).toContain('5+ years of experience with Kubernetes.');
    expect(parsed.required).not.toContain('Company culture copy that is not a role requirement.');
    expect(parsed.unclassified).toContain('Company culture copy that is not a role requirement.');
  });

  it('handles hedging, negation, and experience ranges and units', () => {
    const parsed = parseJobContent([
      '### Required qualifications',
      '- Minimum of five (5) years of technical pre-sales experience, ideally with Open Source technologies.',
      '- No degree required.',
      '- A bachelor’s degree in Computer Science or related field preferred but not required.',
      '- 3-5 yrs of Python experience.',
      '- 6 months of Kubernetes experience.',
      '- A decade of software engineering experience.'
    ].join('\n'));

    expect(parsed.experienceRequirements).toEqual(expect.arrayContaining([
      expect.objectContaining({ min: 5, max: null, unit: 'years' }),
      expect.objectContaining({ min: 3, max: 5, unit: 'years' }),
      expect.objectContaining({ min: 6, max: null, unit: 'months' }),
      expect.objectContaining({ min: 10, max: null, unit: 'years' })
    ]));
    expect(parsed.educationRequirements).toHaveLength(0);
    expect(parsed.preferred).toContain('ideally with Open Source technologies.');
    expect(parsed.items.some((item) => item.category === 'education')).toBe(false);
  });

  it('normalizes skill aliases and rejects ambiguous lowercase word matches', () => {
    const parsed = parseJobContent([
      '### Skills',
      '- Python, Go, and SQL; Kubernetes (k8s); Postgres.',
      '- We go above and beyond, excel in communication, and return emails.'
    ].join('\n'));

    const names = parsed.extractedSkills.map((skill) => skill.name);
    expect(names).toEqual(expect.arrayContaining(['Python', 'Go', 'SQL', 'Kubernetes', 'PostgreSQL']));
    expect(parsed.extractedSkills.filter((skill) => skill.name === 'Go')).toHaveLength(1);
    expect(names).not.toContain('Excel');
    expect(names).not.toContain('RN');
  });

  it('associates years and proficiency with the relevant skill', () => {
    const parsed = parseJobContent([
      '### Skills',
      '- 5+ years of Python and 2+ years of Java; advanced SQL and beginner Kubernetes.'
    ].join('\n'));

    expect(parsed.extractedSkills).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Python', years: 5 }),
      expect.objectContaining({ name: 'Java', years: 2 }),
      expect.objectContaining({ name: 'SQL', proficiency: 'advanced' }),
      expect.objectContaining({ name: 'Kubernetes', proficiency: 'beginner' })
    ]));
  });

  it('extracts salary, job logistics, and categorized benefits', () => {
    const parsed = parseJobContent([
      'Annual OTE salary range: CAD 120k–150k plus bonus and equity.',
      'Hourly pay range: £40–£55 per hour.',
      'Day rate: $220–$260 per day.',
      'Weekly compensation: $1,200–$1,400 per week.',
      'Ambiguous dollar rate: $30–$35 per hour.',
      'This is a full-time remote role, with up to 25% travel.',
      'No visa sponsorship is available. No on-call duties.',
      '### Benefits',
      '- Health insurance, 401(k) matching, 30 days paid time off, and professional development.'
    ].join('\n'));

    expect(parsed.salaries).toEqual(expect.arrayContaining([
      expect.objectContaining({ min: 120000, max: 150000, currency: 'CAD', period: 'year', bonus: true, equity: true }),
      expect.objectContaining({ min: 40, max: 55, currency: 'GBP', period: 'hour' }),
      expect.objectContaining({ min: 220, max: 260, currency: 'USD', period: 'day' }),
      expect.objectContaining({ min: 1200, max: 1400, currency: 'USD', period: 'week' }),
      expect.objectContaining({ min: 30, max: 35, currency: 'USD', currencyExplicit: false, period: 'hour' })
    ]));
    expect(parsed.logistics).toMatchObject({
      workArrangement: 'remote',
      employmentTypes: ['full-time'],
      travelPercent: 25,
      visaSponsorship: 'unavailable',
      onCall: false
    });
    expect(parsed.benefitDetails[0]?.tags).toEqual(expect.arrayContaining([
      'health', 'retirement', 'paid-time-off', 'development'
    ]));
    expect(parsed.items.find((item) => item.category === 'visaSponsorship')?.hardKnockout).toBe(true);
  });

  it('does not turn available sponsorship or preferred clearance into hard knockouts', () => {
    const parsed = parseJobContent([
      '### Visa sponsorship',
      '- Visa sponsorship is available.',
      '### Clearance',
      '- Active security clearance preferred.',
      '- Active security clearance required.'
    ].join('\n'));

    const items = parsed.items.filter((item) => item.category === 'visaSponsorship' || item.category === 'clearance');
    expect(items.map((item) => item.hardKnockout)).toEqual([false, false, true]);
  });

  it('uses JSON-LD metadata without adding requirements absent from visible text', () => {
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      baseSalary: {
        '@type': 'MonetaryAmount',
        currency: 'USD',
        value: { minValue: 120000, maxValue: 150000, unitText: 'YEAR' }
      },
      employmentType: 'FULL_TIME',
      jobLocationType: 'TELECOMMUTE',
      jobLocation: { address: { addressLocality: 'Denver', addressRegion: 'CO', addressCountry: 'US' } },
      qualifications: ['This sentence does not appear in the description.']
    };
    const parsed = parseJobContent(
      '<script type="application/ld+json">' + JSON.stringify(jsonLd) + '</script>' +
      '<h2>Qualifications</h2><ul><li>Experience with Python.</li></ul>'
    );

    expect(parsed.salaries).toContainEqual(expect.objectContaining({
      min: 120000, max: 150000, currency: 'USD', period: 'year'
    }));
    expect(parsed.logistics).toMatchObject({
      workArrangement: 'remote',
      employmentTypes: ['full-time'],
      locations: ['Denver, CO, US']
    });
    expect(parsed.items.some((item) => item.text === 'This sentence does not appear in the description.')).toBe(false);
  });

  it('keeps all distinct requirements and reports oversized source text', () => {
    const bullets = Array.from({ length: 24 }, (_, index) =>
      `- Requirement ${index + 1}: distinct capability ${index + 1}`
    );
    const parsed = parseJobContent(['### Required qualifications', ...bullets].join('\n'));
    const oversized = parseJobContent('A'.repeat(1_000_001));

    expect(parsed.required).toHaveLength(24);
    expect(oversized.diagnostics).toContainEqual(expect.objectContaining({ code: 'input-truncated' }));
  });
  it('recognizes ISO currency codes outside the common USD, CAD, EUR, and GBP set', () => {
    const parsed = parseJobContent('Compensation: JPY 6,000,000–8,000,000 per year.');
    expect(parsed.salaries).toContainEqual(expect.objectContaining({
      min: 6_000_000,
      max: 8_000_000,
      currency: 'JPY',
      period: 'year'
    }));
  });

  it('preserves repeated numeric ranges when their periods differ', () => {
    const parsed = parseJobContent([
      'Weekly rate: USD 1,000–1,200 per week.',
      'Daily consulting rate: USD 1,000–1,200 per day.'
    ].join('\n'));
    expect(parsed.salaries).toEqual(expect.arrayContaining([
      expect.objectContaining({ min: 1000, max: 1200, currency: 'USD', period: 'week' }),
      expect.objectContaining({ min: 1000, max: 1200, currency: 'USD', period: 'day' })
    ]));
  });

  it('keeps JSON-LD salary period unknown when unitText is absent', () => {
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'JobPosting',
      baseSalary: {
        '@type': 'MonetaryAmount',
        currency: 'USD',
        value: { minValue: 50000, maxValue: 60000 }
      }
    };
    const parsed = parseJobContent(
      '<script type="application/ld+json">' + JSON.stringify(jsonLd) + '</script>' +
      '<p>Compensation details are provided by the employer.</p>'
    );
    expect(parsed.salaries).toContainEqual(expect.objectContaining({
      min: 50000,
      max: 60000,
      currency: 'USD',
      period: 'unknown'
    }));
  });

  it('normalizes JSON-LD daily and weekly salary units', () => {
    for (const [unitText, period] of [['DAY', 'day'], ['WEEK', 'week']] as const) {
      const jsonLd = {
        '@context': 'https://schema.org',
        '@type': 'JobPosting',
        baseSalary: {
          '@type': 'MonetaryAmount',
          currency: 'USD',
          value: { minValue: 200, maxValue: 250, unitText }
        }
      };
      const parsed = parseJobContent(
        '<script type="application/ld+json">' + JSON.stringify(jsonLd) + '</script>' +
        '<p>Compensation details are provided by the employer.</p>'
      );
      expect(parsed.salaries).toContainEqual(expect.objectContaining({
        min: 200,
        max: 250,
        currency: 'USD',
        period
      }));
    }
  });

});
