export interface EmployerApplicationFieldSelectors {
  containerSelector: string;
  providerLabelSelector: string;
}

const GENERIC_CONTAINER_SELECTORS = [
  '[data-automation-id="formField"]',
  '[data-testid*="field"]',
  '[data-testid*="question"]',
  '[data-test*="field"]',
  '[data-test*="question"]',
  '[data-qa*="field"]',
  '[data-qa*="question"]',
  '[data-field]',
  '[data-field-id]',
  '.field',
  '.form-field',
  '.form-group',
  '.application-field',
  '.application-question'
];

export function getEmployerApplicationFieldSelectors(hostname: string): EmployerApplicationFieldSelectors {
  const host = hostname.toLowerCase();
  const providerContainerSelector = host.endsWith('.lever.co')
    ? '.application-field, .application-question, .application-field__container'
    : host === 'jobs.ashbyhq.com' || host.endsWith('.ashbyhq.com')
      ? '[data-testid*="application-form-field"], [data-testid*="application-field"], [data-testid*="question"]'
      : host.endsWith('.myworkdayjobs.com') || host.endsWith('.myworkdaysite.com')
        ? '[data-automation-id="formField"]'
        : host.endsWith('.icims.com')
          ? '.iCIMS_JobAppFormField, .iCIMS_JobApplication_FormField, #jobapp .form-group, #icims_form .form-group'
          : host === 'jobs.smartrecruiters.com' || host.endsWith('.smartrecruiters.com')
            ? '[data-test*="field"], [data-test*="question"]'
            : host.endsWith('.greenhouse.io')
              ? '#application_form .field, #application_form .application-field'
              : '';
  const providerLabelSelector = host.endsWith('.lever.co')
    ? '.application-field__label, .application-question__label'
    : host.endsWith('.icims.com')
      ? '.iCIMS_JobAppFormFieldLabel, .iCIMS_JobApplication_FormFieldLabel'
      : '[data-automation-id="prompt"], [data-testid*="label"], [data-test*="label"], [data-qa*="label"]';

  return {
    containerSelector: [...new Set([providerContainerSelector, ...GENERIC_CONTAINER_SELECTORS].filter(Boolean))]
      .join(', '),
    providerLabelSelector
  };
}
