import type { Page } from 'playwright';

interface BrowserPageFieldMetadata {
  label: string;
  groupLabel: string;
  required: boolean;
}

interface BrowserPageHelpers {
  isVisible(element: Element, minWidth?: number, minHeight?: number): boolean;
  hasApplicationForm(): boolean;
  textSnapshot(limit: number): string;
  extractFieldMetadata(element: Element): BrowserPageFieldMetadata;
}

declare global {
  interface Window {
    __maxerBrowserPageHelpers?: BrowserPageHelpers;
    __name?: (target: unknown, name?: string) => unknown;
  }
}

function installPageHelpers(): void {
  if (typeof window.__name !== 'function') {
    Object.defineProperty(window, '__name', {
      value: (target: unknown) => target,
      configurable: true,
      enumerable: false,
      writable: true
    });
  }
  if (window.__maxerBrowserPageHelpers) return;
  const isVisible = (element: Element, minWidth = 0, minHeight = 0): boolean => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return rect.width >= minWidth && rect.height >= minHeight &&
      element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
      style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
      !element.closest('[aria-hidden="true"]');
  };
  const hasApplicationForm = (): boolean => Array.from(document.querySelectorAll('form')).some((form) =>
    Array.from(form.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [role="combobox"]'
    )).filter((element) => isVisible(element)).length >= 2
  );
  const cleanLabel = (value: string) => value.replace(/\s*\*+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const uniqueLabels = (values: string[]) => [...new Map(values.map((value) => cleanLabel(value))
    .filter(Boolean).map((value) => [value.toLocaleLowerCase(), value])).values()];
  const extractFieldMetadata = (element: Element): BrowserPageFieldMetadata => {
    const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
    const tagName = control.tagName.toLowerCase();
    if (!['input', 'textarea', 'select'].includes(tagName)) return { label: '', groupLabel: '', required: false };
    const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
    const host = location.hostname.toLowerCase();
    const providerContainer = host.endsWith('.lever.co')
      ? '.application-field, .application-question, .application-field__container'
      : host === 'jobs.ashbyhq.com' || host.endsWith('.ashbyhq.com')
        ? '[data-testid*="application-form-field"], [data-testid*="application-field"], [data-testid*="question"]'
        : host.endsWith('.myworkdayjobs.com') || host.endsWith('.myworkdaysite.com')
          ? '[data-automation-id="formField"]'
          : host.endsWith('.icims.com')
            ? '.iCIMS_JobAppFormField, .iCIMS_JobApplication_FormField, #jobapp .form-group, #icims_form .form-group'
            : host.endsWith('.smartrecruiters.com')
              ? '[data-test*="field"], [data-test*="question"]'
              : host.endsWith('.greenhouse.io')
                ? '#application_form .field, #application_form .application-field'
                : '';
    const selector = [
      providerContainer, '[data-automation-id="formField"]', '[data-testid*="field"]',
      '[data-testid*="question"]', '[data-test*="field"]', '[data-test*="question"]',
      '[data-qa*="field"]', '[data-qa*="question"]', '[data-field]', '[data-field-id]',
      '.field', '.form-field', '.form-group', '.application-field', '.application-question'
    ].filter(Boolean).join(', ');
    const container = control.closest(selector);
    const group = control.closest('fieldset, [role="group"]');
    const groupLabel = group?.querySelector('legend')?.textContent ??
      group?.getAttribute('aria-label') ??
      (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    const name = control.getAttribute('name') ?? '';
    const visibleControls = Array.from(container?.querySelectorAll('input:not([type="hidden"]), textarea, select') ?? [])
      .filter((element) => isVisible(element));
    const isChoice = type === 'radio' || type === 'checkbox';
    const choiceGroup = isChoice && visibleControls.length > 1 && visibleControls.every((item) => {
      const candidate = item as HTMLInputElement;
      return candidate.type === type && candidate.name === name;
    });
    const providerLabelSelector = host.endsWith('.lever.co')
      ? '.application-field__label, .application-question__label'
      : host.endsWith('.icims.com')
        ? '.iCIMS_JobAppFormFieldLabel, .iCIMS_JobApplication_FormFieldLabel'
        : '[data-automation-id="prompt"], [data-testid*="label"], [data-test*="label"], [data-qa*="label"]';
    const containerLabel = container && (visibleControls.length === 1 || choiceGroup)
      ? container.querySelector(providerLabelSelector + ', label, legend, [data-automation-id="label"]')?.textContent ?? ''
      : '';
    const associatedLabel = control.id
      ? Array.from(document.querySelectorAll('label')).find((label) => label.htmlFor === control.id)?.textContent ?? ''
      : '';
    const labelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
    const explicitLabels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
    const label = uniqueLabels([
      isChoice ? groupLabel || containerLabel : '',
      ...explicitLabels, associatedLabel, labelledBy, containerLabel,
      control.getAttribute('aria-label') ?? '', control.getAttribute('placeholder') ?? '',
      control.getAttribute('name') ?? '', control.id
    ])[0] ?? '';
    const requiredIndicator = Boolean(container?.querySelector(
      '[data-automation-id="requiredIndicator"], [data-testid*="required"], [data-test*="required"], [data-qa*="required"], .required-indicator, .field-required, [aria-label="required"]'
    ));
    const selectContainer = control.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]');
    const hiddenRequiredInput = selectContainer?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null;
    const labelRequired = [...explicitLabels, associatedLabel, labelledBy, containerLabel]
      .some((value) => /\*\s*$/.test(value.trim()));
    return {
      label: cleanLabel(label).slice(0, 200),
      groupLabel: cleanLabel(groupLabel || (isChoice ? containerLabel : '')).slice(0, 200),
      required: control.required || control.getAttribute('aria-required') === 'true' ||
        control.getAttribute('data-required') === 'true' ||
        container?.getAttribute('aria-required') === 'true' ||
        Boolean(hiddenRequiredInput?.required) || requiredIndicator || labelRequired
    };
  };
  const helpers = Object.freeze({
    isVisible,
    hasApplicationForm,
    textSnapshot: (limit: number) => (document.body?.innerText ?? '').slice(0, Math.max(0, Math.min(20_000, limit))),
    extractFieldMetadata
  });
  Object.defineProperty(window, '__maxerBrowserPageHelpers', {
    value: helpers,
    configurable: false,
    enumerable: false,
    writable: false
  });
}

export async function installBrowserPageHelpers(page: Page): Promise<void> {
  await page.addInitScript(installPageHelpers);
  await page.evaluate(installPageHelpers);
}
