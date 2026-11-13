import { describe, expect, it } from 'vitest';
import { validateResumeExperienceRewrite } from './ai-document-assistance.js';

describe('AI resume rewrite integrity', () => {
  it('allows job-targeted bullet rewrites and reordering within the same role', () => {
    const original = [
      'Retail Associate - Northstar Market',
      '2023 - Present',
      '• Assisted customers and processed transactions.',
      '• Updated inventory and restocked merchandise.'
    ].join('\\n');
    const revised = [
      'Retail Associate - Northstar Market',
      '2023 - Present',
      '• Restocked merchandise and updated inventory records.',
      '• Processed customer transactions while assisting shoppers.'
    ].join('\\n');
    expect(validateResumeExperienceRewrite(original, revised)).toBe(true);
  });

  it('rejects changed metrics and unsupported replacement claims', () => {
    const original = [
      'Support Specialist - Example Co',
      '2022 - 2024',
      '• Resolved 40 customer tickets per shift.'
    ].join('\\n');
    expect(validateResumeExperienceRewrite(original, [
      'Support Specialist - Example Co',
      '2022 - 2024',
      '• Resolved 60 customer tickets per shift.'
    ].join('\\n'))).toBe(false);
    expect(validateResumeExperienceRewrite(original, [
      'Support Specialist - Example Co',
      '2022 - 2024',
      '• Led global engineering teams and launched cloud platforms.'
    ].join('\\n'))).toBe(false);
  });

  it('rejects moving achievement bullets between employers or changing role dates', () => {
    const original = [
      'Retail Associate - Northstar Market',
      '2023 - Present',
      '• Assisted customers and processed transactions.',
      'Warehouse Associate - Example Logistics',
      '2021 - 2023',
      '• Restocked merchandise and updated inventory.'
    ].join('\\n');
    const moved = [
      'Retail Associate - Northstar Market',
      '2023 - Present',
      '• Restocked merchandise and updated inventory.',
      'Warehouse Associate - Example Logistics',
      '2021 - 2023',
      '• Assisted customers and processed transactions.'
    ].join('\\n');
    const changedDates = original.replace('2023 - Present', '2022 - Present');
    expect(validateResumeExperienceRewrite(original, moved)).toBe(false);
    expect(validateResumeExperienceRewrite(original, changedDates)).toBe(false);
  });
});
