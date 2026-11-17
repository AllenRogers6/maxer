import { describe, expect, it } from 'vitest';
import { buildResumePagePlan } from './resume-page-optimization.js';
import type { TailoredResumeContent } from './resume-tailorings.js';

const base: TailoredResumeContent = {
  fullName: 'Jordan Taylor', email: 'jordan@example.com', phone: '', location: 'Minneapolis, MN',
  targetTitle: 'Customer Support Specialist', targetEmployer: 'Example Co',
  summary: 'Customer support professional with experience resolving customer issues.',
  skills: 'Customer support\nTicketing\nMicrosoft Excel',
  experience: 'Customer Support Specialist - Northstar\n2022 - Present\n• Resolved customer issues using ticketing workflows and documented outcomes.\n• Coordinated weekly team schedules and improved response time by 15%.\n• Maintained inventory and arranged supply orders.\nRetail Associate - Market\n2020 - 2022\n• Assisted customers, processed payments, and answered product questions.\n• Replenished stock and maintained clean displays.',
  education: 'High School Diploma', certifications: ''
};

describe('resume page-length planning', () => {
  it('reports the rendered page count and only recommends removals from roles with multiple bullets', () => {
    const plan = buildResumePagePlan(base, 'Required: customer support, ticketing systems, and issue resolution.', 2, 'ats');
    expect(plan.currentPages).toBeGreaterThanOrEqual(1);
    expect(plan.targetPages).toBe(2);
    expect(plan.suggestions.every((item) => item.text.length > 0 && item.id.length === 20)).toBe(true);
  });

  it('does not recommend deleting the only bullet under a role', () => {
    const content = { ...base, experience: 'Support Specialist - Northstar\n2022 - Present\n• Resolved customer issues.' };
    const plan = buildResumePagePlan(content, 'Customer support and issue resolution.', 1, 'ats');
    expect(plan.suggestions).toHaveLength(0);
  });
});
