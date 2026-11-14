import { describe, expect, it } from 'vitest';
import { normalizeJobDescription, parseJobRequirements } from './job-content.js';

describe('job description normalization', () => {
  it('turns escaped Twilio-style HTML into readable sections and bullet points', () => {
    const source = [
      '**Job description** \\<div class="content-intro">',
      '\\<p>\\<strong>Who we are&nbsp;\\</strong>\\</p>',
      '\\<p>At Twilio, we deliver solutions to\\<a href="[https://customers.twilio.com/](https://customers.twilio.com/)">&nbsp;hundreds of thousands of businesses&nbsp;\\</a> worldwide.\\</p>',
      '\\<p>\\<strong>Responsibilities\\</strong>\\</p>',
      '\\<ul>\\<li>Design secure reference architectures\\</li>\\<li>Build technical guardrails\\</li>\\</ul>',
      '\\<span style="color: rgb(255,255,255);">.\\</span>\\</div>'
    ].join('\n');
    expect(normalizeJobDescription(source)).toBe(
      'Who we are\n\nAt Twilio, we deliver solutions to hundreds of thousands of businesses worldwide.\n\nResponsibilities\n\n• Design secure reference architectures\n• Build technical guardrails'
    );
  });

  it('decodes repeatedly encoded entities and removes invisible formatting', () => {
    expect(normalizeJobDescription('&amp;lt;p&amp;gt;A&nbsp;role&amp;lt;/p&amp;gt;')).toBe('A role');
  });

  it('extracts required and preferred qualifications without mixing responsibilities', () => {
    const parsed = parseJobRequirements([
      'About the job',
      'Qualifications:',
      'Required:',
      '• 7+ years of security engineering experience',
      "• Bachelor's degree in computer science",
      '• Experience with Python and AWS',
      'Desired:',
      '• Kubernetes experience',
      'Responsibilities:',
      '• Design secure platforms',
      'Benefits:',
      '• Health insurance and 401(k)'
    ].join('\n'));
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

  it('recognizes Markdown headings and keeps company and culture copy out of qualifications', () => {
    const parsed = parseJobRequirements([
      '### **Overview**',
      'Grafana Labs is the company behind Grafana Cloud, trusted by Anthropic, Bloomberg, NVIDIA, Microsoft, and Salesforce.',
      '### **The Opportunity**',
      'Our Enterprise Solutions Engineering team are in-house, customer-facing product experts who partner with Sales.',
      '### **What You’ll Be Doing**',
      '- Deliver product and technical presentations to potential and existing customers',
      '- Proactively communicate with customers and internal teams',
      '### **What Makes You a Great Fit**',
      '- Ideally located in Atlanta, Orlando, Miami, and/or Tampa',
      '- 5+ years of technical pre-sales experience, ideally with Open Source technologies or in the Metrics/Monitoring space',
      '- You will need first class written and oral communication skills to collaborate with our remote-first teams and worldwide customers',
      '- You will love solving technical challenges and thrive on bringing creative solutions to our customers',
      '### **Compensation & Rewards**',
      '- In the United States the OTE range for this role is $204,000 - $254,000.',
      '### **Why You’ll Thrive at Grafana Labs**',
      '- Transparent Communication – Expect open decision-making and regular company-wide updates.',
      '### **Equal Opportunity Employer**',
      'Grafana Labs welcomes applicants regardless of protected characteristics.'
    ].join('\n'));

    expect(parsed.required).toEqual([
      'Ideally located in Atlanta, Orlando, Miami, and/or Tampa',
      '5+ years of technical pre-sales experience, ideally with Open Source technologies or in the Metrics/Monitoring space',
      'You will need first class written and oral communication skills to collaborate with our remote-first teams and worldwide customers',
      'You will love solving technical challenges and thrive on bringing creative solutions to our customers'
    ]);
    expect(parsed.preferred).toEqual(['Ideally located in Atlanta, Orlando, Miami, and/or Tampa']);
    expect(parsed.responsibilities).toEqual([
      'Deliver product and technical presentations to potential and existing customers',
      'Proactively communicate with customers and internal teams'
    ]);
    expect(parsed.compensation).toEqual([
      'In the United States the OTE range for this role is $204,000 - $254,000.'
    ]);
    expect(parsed.experience).toContain(
      '5+ years of technical pre-sales experience, ideally with Open Source technologies or in the Metrics/Monitoring space'
    );
    expect(parsed.skills).toContain(
      'You will need first class written and oral communication skills to collaborate with our remote-first teams and worldwide customers'
    );
    expect(parsed.skills).not.toContain(
      'Grafana Labs is the company behind Grafana Cloud, trusted by Anthropic, Bloomberg, NVIDIA, Microsoft, and Salesforce.'
    );
    expect(parsed.skills).not.toContain(
      'Transparent Communication – Expect open decision-making and regular company-wide updates.'
    );
  });

  it('extracts explicitly grouped skills and credentials without treating section prose as a skill', () => {
    const parsed = parseJobRequirements([
      '## Skills and credentials',
      '- Written and oral communication',
      '- Kubernetes administration',
      '- PMP certification',
      'A paragraph describing the company and its products.'
    ].join('\n'));
    expect(parsed.skills).toEqual([
      'Written and oral communication',
      'Kubernetes administration',
      'PMP certification'
    ]);
    expect(parsed.certifications).toContain('PMP certification');
  });
});
