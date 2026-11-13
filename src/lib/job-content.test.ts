import { describe, expect, it } from 'vitest';
import { normalizeJobDescription, parseJobRequirements } from './job-content.js';

describe('job description normalization', () => {
  it('turns escaped Twilio-style HTML into readable sections and bullet points', () => {
    const source = String.raw`**Job description** \<div class="content-intro">\<p>\<strong>Who we are&nbsp;\</strong>\</p>
\<p>At Twilio, we deliver solutions to\<a href="[https://customers.twilio.com/](https://customers.twilio.com/)">&nbsp;hundreds of thousands of businesses&nbsp;\</a> worldwide.\</p>
\<p>\<strong>Responsibilities\</strong>\</p>
\<ul>\<li>Design secure reference architectures\</li>\<li>Build technical guardrails\</li>\</ul>
\<span style="color: rgb(255,255,255);">.\</span>\</div>`;
    expect(normalizeJobDescription(source)).toBe(
      'Who we are\n\nAt Twilio, we deliver solutions to hundreds of thousands of businesses worldwide.\n\nResponsibilities\n\n• Design secure reference architectures\n• Build technical guardrails'
    );
  });

  it('decodes repeatedly encoded entities and removes invisible formatting', () => {
    expect(normalizeJobDescription('&amp;lt;p&amp;gt;A&nbsp;role&amp;lt;/p&amp;gt;')).toBe('A role');
  });

  it('extracts required and preferred qualifications without mixing responsibilities', () => {
    const parsed = parseJobRequirements(`About the job
Qualifications:
Required:
• 7+ years of security engineering experience
• Bachelor's degree in computer science
• Experience with Python and AWS
Desired:
• Kubernetes experience
Responsibilities:
• Design secure platforms
Benefits:
• Health insurance and 401(k)`);
    expect(parsed.required).toEqual([
      '7+ years of security engineering experience',
      "Bachelor's degree in computer science",
      'Experience with Python and AWS'
    ]);
    expect(parsed.preferred).toEqual(['Kubernetes experience']);
    expect(parsed.responsibilities).toEqual(['Design secure platforms']);
    expect(parsed.benefits).toEqual(['Health insurance and 401(k)']);
    expect(parsed.experience).toContain('7+ years of security engineering experience');
    expect(parsed.education).toContain("Bachelor's degree in computer science");
    expect(parsed.skills).toContain('Experience with Python and AWS');
  });
});
