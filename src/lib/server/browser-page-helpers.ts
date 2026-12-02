// oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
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
  getMutationVersion(): string;
  scanControls(selector: string): Element[];
  extractFieldMetadata(element: Element): BrowserPageFieldMetadata;
}

declare global {
  interface Window {
    __maxerBrowserPageHelpers?: BrowserPageHelpers;
    __name?: (target: unknown, name?: string) => unknown;
  }
}

function installPageHelpers(): void {
  // oxlint-disable-next-line eslint/no-underscore-dangle -- required external runtime or provider field name.
if (typeof window.__name !== 'function') {
    Object.defineProperty(window, '__name', {
      // esbuild can emit calls to its `__name` helper inside this serialized function.
      // Object(target) is an identity operation for functions and avoids referencing
      // the missing helper while this global compatibility shim is being installed.
      value: Object,
      configurable: true,
      enumerable: false,
      writable: true
    });
  }
  // oxlint-disable-next-line eslint/no-underscore-dangle -- stable name of the injected browser-page bridge.
  if (window.__maxerBrowserPageHelpers) return;
  let mutationVersion = 0;
  const documentToken = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  let cachedControlScan: { selector: string; version: number; elements: Element[] } | null = null;
  const metadataCache = new WeakMap<Element, { version: number; metadata: BrowserPageFieldMetadata }>();
  const relevantMutation = (record: MutationRecord): boolean =>
    record.type !== 'attributes' ||
    !['data-maxer-question-uid', 'data-maxer-reviewed-uid'].includes(record.attributeName ?? '');
  const advanceMutationVersion = (records: readonly MutationRecord[]): void => {
    if (!records.some(relevantMutation)) return;
    mutationVersion += 1;
    cachedControlScan = null;
  };
  const observer = new MutationObserver((records) => advanceMutationVersion(records));
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  const markInteractiveMutation = (): void => {
    mutationVersion += 1;
    cachedControlScan = null;
  };
  for (const eventName of ['input', 'change', 'click']) {
    document.addEventListener(eventName, markInteractiveMutation, true);
  }
  const currentMutationVersion = (): number => {
    advanceMutationVersion(observer.takeRecords());
    return mutationVersion;
  };
  const scanControls = (selector: string): Element[] => {
    if (!selector || selector.length > 4000) return [];
    const version = currentMutationVersion();
    if (cachedControlScan?.selector === selector && cachedControlScan.version === version &&
        cachedControlScan.elements.every((element) => element.isConnected)) {
      return cachedControlScan.elements;
    }
    const elements = Array.from(document.querySelectorAll(selector)).filter((element) => isVisible(element));
    cachedControlScan = { selector, version, elements };
    return elements;
  };
  const isVisible = (element: Element, minWidth = 0, minHeight = 0): boolean => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return rect.width >= minWidth && rect.height >= minHeight &&
      element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
      style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
      !element.closest('[aria-hidden="true"]');
  };
  const hasApplicationForm = (): boolean => {
    const controls = scanControls(
      'form input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), form textarea, form select, form [role="combobox"]'
    );
    const counts = new Map<HTMLFormElement, number>();
    for (const control of controls) {
      const form = control.closest('form');
      if (form) counts.set(form, (counts.get(form) ?? 0) + 1);
    }
    return [...counts.values()].some((count) => count >= 2);
  };
  const cleanLabel = (value: string) => value.replace(/\s*\*+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const uniqueLabels = (values: string[]) => [...new Map(values.map((value) => cleanLabel(value))
    .filter(Boolean).map((labelValue) => [labelValue.toLocaleLowerCase(), labelValue])).values()];
  const extractFieldMetadataUncached = (candidateElement: Element): BrowserPageFieldMetadata => {
    const control = candidateElement as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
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
      .filter((candidateElement) => isVisible(candidateElement));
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
  const extractFieldMetadata = (element: Element): BrowserPageFieldMetadata => {
    const version = currentMutationVersion();
    const cached = metadataCache.get(element);
    if (cached?.version === version) return cached.metadata;
    const metadata = extractFieldMetadataUncached(element);
    metadataCache.set(element, { version, metadata });
    return metadata;
  };
  const helpers = Object.freeze({
    isVisible,
    hasApplicationForm,
    textSnapshot: (limit: number) => (document.body?.innerText ?? '').slice(0, Math.max(0, Math.min(20_000, limit))),
    getMutationVersion: () => documentToken + ':' + currentMutationVersion(),
    scanControls,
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
