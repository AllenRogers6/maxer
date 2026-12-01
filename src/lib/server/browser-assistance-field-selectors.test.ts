import { describe, expect, it } from 'vitest';
import { getEmployerApplicationFieldSelectors } from './browser-assistance-field-selectors.js';

describe('employer application field selectors', () => {
  it.each([
    ['careers.lever.co', '.application-field__container'],
    ['jobs.ashbyhq.com', '[data-testid*="application-form-field"]'],
    ['acme.myworkdayjobs.com', '[data-automation-id="formField"]'],
    ['acme.myworkdaysite.com', '[data-automation-id="formField"]'],
    ['acme.icims.com', '.iCIMS_JobAppFormField'],
    ['jobs.smartrecruiters.com', '[data-test*="field"]'],
    ['acme.greenhouse.io', '#application_form .field']
  ])('retains the %s provider container selector', (hostname, expected) => {
    const selectors = getEmployerApplicationFieldSelectors(hostname);
    expect(selectors.containerSelector).toContain(expected);
    expect(selectors.containerSelector).toContain('[data-testid*="question"]');
    expect(selectors.providerLabelSelector.length).toBeGreaterThan(0);
  });

  it('normalizes host casing and keeps generic field selectors for unknown providers', () => {
    const selectors = getEmployerApplicationFieldSelectors('CAREERS.EXAMPLE.TEST');
    expect(selectors.containerSelector).toContain('[data-automation-id="formField"]');
    expect(selectors.containerSelector).toContain('.application-question');
    expect(selectors.providerLabelSelector).toContain('[data-testid*="label"]');
  });
});
