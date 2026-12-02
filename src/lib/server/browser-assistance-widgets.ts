// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { parseInternationalProfilePhone, validateInternationalProfilePhone } from '../international-profile.js';
import { getSearchPreferences } from './jobs.js';
import { recordBrowserDebug } from './browser-debug.js';
import type { BrowserLocator, BrowserPage } from './browser-driver.js';
import {
  profileLocationParts,
  confirmedProfileOptionMatches,
  type ConfirmedProfileField,
  type BrowserFormField
} from './browser-assistance-profile.js';

import {
  normalizeApplicationAnswerOption,
  applicationCityOptionMatches,
  normalizeApplicationCountryOption,
  applicationCountryOptionMatches,
  applicationPhoneCountryOptionMatches,
  applicationCountrySearchVariants,
  applicationAnswerMatchesOption
} from './browser-assistance-questions.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';

interface BrowserComboboxOption {
  id: string;
  label: string;
  value: string;
  index: number;
  listboxId?: string;
  source?: 'google-places';
  sourceIndex?: number;
}

interface BrowserComboboxRead {
  options: BrowserComboboxOption[];
  visibleOptionCount: number;
  visibleListboxCount: number;
  keyboardOpenFailed: boolean;
  pointerOpenRetried: boolean;
  keyboardOpenRetried: boolean;
  scopeMode: 'controlled-listbox' | 'single-listbox' | 'single-expanded-combobox' | 'google-places' | 'ambiguous' | 'empty';
}

export function shouldRetryBrowserComboboxPointerOpen(
  expanded: boolean,
  visibleOptionCount: number,
  visibleListboxCount: number,
  scopeMode: BrowserComboboxRead['scopeMode'],
  alreadyRetried: boolean
): boolean {
  return !alreadyRetried && !expanded && visibleOptionCount === 0 &&
    visibleListboxCount <= 1 && scopeMode !== 'ambiguous';
}

export function shouldRetryBrowserComboboxKeyboardOpen(
  visibleOptionCount: number,
  visibleListboxCount: number,
  scopeMode: BrowserComboboxRead['scopeMode'],
  alreadyRetried: boolean
): boolean {
  return !alreadyRetried && visibleOptionCount === 0 &&
    visibleListboxCount <= 1 && scopeMode !== 'ambiguous';
}

async function readBrowserComboboxOptions(
  locator: BrowserLocator,
  waitForOptionsMs = 500
): Promise<BrowserComboboxRead> {
  const state = await locator.evaluate((element) => ({
    expanded: element.getAttribute('aria-expanded') === 'true'
  }));
  let keyboardOpenFailed = false;
  if (!state.expanded) {
    try { await locator.press('ArrowDown', { timeout: 1500 }); }
    catch { keyboardOpenFailed = true; }
  }

  const deadline = Date.now() + Math.max(0, Math.min(waitForOptionsMs, 5000));
  let options: BrowserComboboxOption[] = [];
  let visibleOptionCount = 0;
  let visibleListboxCount = 0;
  let scopeMode: BrowserComboboxRead['scopeMode'] = 'empty';
  let previousSnapshot = '';
  let stableSince = Date.now();
  let triedPointerOpen = false;
  let triedKeyboardOpen = false;

  do {
    const snapshot = await locator.evaluate((combobox) => {
      const visible = (element: Element) => {
        const style = getComputedStyle(element);
        return element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
          !element.closest('[aria-hidden="true"]');
      };
      const optionSelector = '[role="option"], [class*="select__option"], [data-option-index], [data-testid*="option"], [data-test*="option"], [data-qa*="option"], [data-value], [aria-selected="true"], [aria-selected="false"], button, li, div, span, p, a';
      const fallbackOptionSelector = '[class*="select__option"], [data-option-index], [data-testid*="option"], [data-test*="option"], [data-qa*="option"], [data-value], [aria-selected="true"], [aria-selected="false"], button, li, div, span, p, a';
      const controlledIds = [...new Set([
        ...(combobox.getAttribute('aria-controls') ?? '').split(/\s+/),
        ...(combobox.getAttribute('aria-owns') ?? '').split(/\s+/)
      ].filter(Boolean))].slice(0, 8);
      const controlledRoots = controlledIds.map((id) => document.getElementById(id)).filter((root): root is HTMLElement => Boolean(root));
      const listboxes = Array.from(document.querySelectorAll('[role="listbox"]')).filter(visible);
      const allOptions = Array.from(document.querySelectorAll(optionSelector));
      const visibleRoleOptions = allOptions.filter((option) => option.getAttribute('role') === 'option' && visible(option));
      const expandedComboboxes = Array.from(document.querySelectorAll('[role="combobox"][aria-expanded="true"]')).filter(visible);
      let scopedOptions: Element[] = [];
      let fallbackRoot: Element | null = null;
      let candidateScopeMode: 'controlled-listbox' | 'single-listbox' | 'single-expanded-combobox' | 'google-places' | 'ambiguous' | 'empty' = 'empty';
      const active = expandedComboboxes.includes(combobox) || document.activeElement === combobox;
      const placesContainers = Array.from(document.querySelectorAll('.pac-container')).filter(visible);
      const allGooglePlacesOptions = Array.from(document.querySelectorAll('.pac-container .pac-item'));
      const googlePlacesOptions = placesContainers.length === 1
        ? Array.from(placesContainers[0]?.querySelectorAll('.pac-item') ?? []).filter(visible)
        : [];

      if (controlledRoots.length) {
        scopedOptions = visibleRoleOptions.filter((option) => controlledRoots.some((root) =>
          root === option || root.contains(option) || root === option.closest('[role="listbox"]')
        ));
        if (scopedOptions.length) {
          candidateScopeMode = 'controlled-listbox';
        } else {
          const controlledListboxes = listboxes.filter((listbox) => controlledRoots.some((root) =>
            root === listbox || root.contains(listbox) || listbox.contains(root)
          ));
          if (active && controlledListboxes.length === 1) {
            fallbackRoot = controlledListboxes[0] ?? null;
            candidateScopeMode = 'controlled-listbox';
          } else if (active && listboxes.length === 1) {
            fallbackRoot = listboxes[0] ?? null;
            candidateScopeMode = 'single-listbox';
          } else if (active && controlledRoots.length === 1) {
            fallbackRoot = controlledRoots[0] ?? null;
            candidateScopeMode = 'controlled-listbox';
          }
        }
      } else if (listboxes.length === 1 && active) {
        scopedOptions = visibleRoleOptions.filter((option) => option.closest('[role="listbox"]') === listboxes[0]);
        fallbackRoot = listboxes[0] ?? null;
        candidateScopeMode = 'single-listbox';
      } else if (listboxes.length > 1) {
        const activeId = combobox.getAttribute('aria-activedescendant') ?? '';
        const activeOption = activeId ? document.getElementById(activeId) : null;
        const activeListbox = activeOption?.closest('[role="listbox"]');
        if (activeListbox && listboxes.includes(activeListbox)) {
          scopedOptions = visibleRoleOptions.filter((option) => option.closest('[role="listbox"]') === activeListbox);
          fallbackRoot = activeListbox;
          candidateScopeMode = 'single-listbox';
        } else {
          candidateScopeMode = 'ambiguous';
        }
      } else if (expandedComboboxes.length === 1 && expandedComboboxes[0] === combobox) {
        const container = combobox.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]');
        const localOptions = container ? visibleRoleOptions.filter((option) => container.contains(option)) : [];
        if (localOptions.length) {
          scopedOptions = localOptions;
          candidateScopeMode = 'single-expanded-combobox';
        } else if (container) {
          fallbackRoot = container;
          candidateScopeMode = 'single-expanded-combobox';
        }
      } else if (active && googlePlacesOptions.length) {
        scopedOptions = googlePlacesOptions;
        candidateScopeMode = 'google-places';
      } else if (visibleRoleOptions.length) {
        candidateScopeMode = 'ambiguous';
      }

      if (!scopedOptions.length && active && googlePlacesOptions.length) {
        scopedOptions = googlePlacesOptions;
        candidateScopeMode = 'google-places';
      }

      if (!scopedOptions.length && fallbackRoot) {
        scopedOptions = Array.from(fallbackRoot.querySelectorAll(fallbackOptionSelector))
          .filter(visible)
          .filter((option) => !Array.from(option.querySelectorAll(fallbackOptionSelector)).some(visible));
      }

      return {
        visibleOptionCount: scopedOptions.length,
        visibleListboxCount: listboxes.length,
        scopeMode: candidateScopeMode,
        options: scopedOptions.map((option) => {
          const item = option as HTMLElement;
          const googlePlacesIndex = googlePlacesOptions.indexOf(item);
          return {
            id: item.id,
            label: (item.innerText || item.textContent || '').replace(/\s+/g, ' ').trim(),
            value: item.getAttribute('data-value') ?? item.getAttribute('data-option-value') ?? item.getAttribute('value') ?? item.id,
            index: googlePlacesIndex >= 0 ? googlePlacesIndex : allOptions.indexOf(item),
            ...(googlePlacesIndex >= 0 ? {
              source: 'google-places' as const,
              sourceIndex: allGooglePlacesOptions.indexOf(item)
            } : {}),
            listboxId: item.closest('[role="listbox"]')?.id ?? ''
          };
        }).filter((option) => option.label)
      };
    });

    visibleOptionCount = snapshot.visibleOptionCount;
    visibleListboxCount = snapshot.visibleListboxCount;
    scopeMode = snapshot.scopeMode;
    if (shouldRetryBrowserComboboxPointerOpen(
      state.expanded,
      snapshot.options.length,
      snapshot.visibleListboxCount,
      snapshot.scopeMode,
      triedPointerOpen
    )) {
      triedPointerOpen = true;
      await locator.click({ timeout: 1200 }).catch(() => undefined);
      await locator.press('ArrowDown', { timeout: 1200 }).catch(() => undefined);
      previousSnapshot = '';
      stableSince = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 120));
      continue;
    }
    if (shouldRetryBrowserComboboxKeyboardOpen(
      snapshot.options.length,
      snapshot.visibleListboxCount,
      snapshot.scopeMode,
      triedKeyboardOpen
    )) {
      triedKeyboardOpen = true;
      await locator.press('ArrowDown', { timeout: 1200 }).catch(() => undefined);
      previousSnapshot = '';
      stableSince = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 160));
      continue;
    }
    const key = snapshot.options.map((option) => [option.id, option.value, option.label].join(':')).join('\u001f');
    if (key !== previousSnapshot) {
      previousSnapshot = key;
      stableSince = Date.now();
    } else if (snapshot.options.length && Date.now() - stableSince >= 250) {
      options = snapshot.options;
      break;
    }
    if (Date.now() >= deadline) {
      options = snapshot.options;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  } while (Date.now() <= deadline);

  return {
    options,
    visibleOptionCount,
    visibleListboxCount,
    keyboardOpenFailed,
    pointerOpenRetried: triedPointerOpen,
    keyboardOpenRetried: triedKeyboardOpen,
    scopeMode
  };
}

export async function readBrowserComboboxOptionsForReview(
  locator: BrowserLocator,
  waitForOptionsMs = 1500
): Promise<Array<{ label: string; value: string }>> {
  try {
    const result = await readBrowserComboboxOptions(locator, waitForOptionsMs);
    return result.options.slice(0, 1000).map((option) => ({
      label: option.label,
      value: option.value || option.label
    }));
  } finally {
    await locator.press('Escape', { timeout: 1000 }).catch(() => undefined);
  }
}

export interface BrowserControlValidity {
  valid: boolean;
  message: string;
  invalid: boolean;
  hiddenRequiredInvalid: boolean;
  nativeFlags: {
    valueMissing: boolean;
    typeMismatch: boolean;
    patternMismatch: boolean;
    tooShort: boolean;
    tooLong: boolean;
    badInput: boolean;
    customError: boolean;
  };
  intlTelInputValid: boolean | null;
  intlTelInputErrorCode: number | null;
}

export async function waitForBrowserControlValidity(
  locator: BrowserLocator,
  attempts = 8,
  intervalMs = 100
): Promise<BrowserControlValidity> {
  let validity = await locator.evaluate(readBrowserControlValidity);
  for (let attempt = 0; !validity.valid && attempt < Math.min(12, Math.max(0, attempts)); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(250, Math.max(25, intervalMs))));
    validity = await locator.evaluate(readBrowserControlValidity);
  }
  return validity;
}

export function readBrowserControlValidity(element: Element): BrowserControlValidity {
  const nativeControl = element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement;
  if (!nativeControl) {
    const control = element as HTMLElement;
    const rawRole = control.getAttribute('role') ?? '';
    const role = rawRole || (control.getAttribute('aria-haspopup') === 'listbox' ? 'combobox' :
      control.hasAttribute('aria-pressed') ? 'switch' : '');
    const group = control.closest('fieldset, [role="group"], [role="radiogroup"], [role="menu"], [role="menubar"]');
    const container = control.closest(
      '[data-automation-id="formField"], [data-testid*="field"], [data-testid*="question"], ' +
      '[data-test*="field"], [data-qa*="field"], [data-field], [data-field-id], .field, .form-field, .form-group'
    );
    const hiddenRequired = container?.querySelector(
      'input[type="hidden"][required], input[required][aria-hidden="true"]'
    ) as HTMLInputElement | null;
    const selectedGroupChoice = Boolean(group?.querySelector(
      '[role="radio"][aria-checked="true"], [role="menuitemradio"][aria-checked="true"], ' +
      '[role="checkbox"][aria-checked="true"], [role="menuitemcheckbox"][aria-checked="true"], ' +
      '[role="switch"][aria-checked="true"], [aria-pressed="true"], input[type="radio"]:checked, input[type="checkbox"]:checked'
    ));
    const selectedValue = control.getAttribute('aria-valuetext')?.trim() ||
      control.getAttribute('data-value')?.trim() ||
      Array.from(control.querySelectorAll('[aria-selected="true"], [aria-checked="true"]'))
        .map((item) => (item.getAttribute('aria-label') || item.textContent || '').trim())
        .filter(Boolean).join(', ') ||
      hiddenRequired?.value.trim() || '';
    const textValue = control.isContentEditable || ['textbox', 'searchbox', 'spinbutton'].includes(role)
      ? (control.getAttribute('aria-valuetext') || control.getAttribute('aria-valuenow') ||
        control.innerText || control.textContent || '').trim()
      : '';
    const choiceRole = ['radio', 'checkbox', 'menuitemradio', 'menuitemcheckbox', 'switch'].includes(role);
    const selectedChoice = control.getAttribute('aria-checked') === 'true' ||
      control.getAttribute('aria-selected') === 'true' || control.getAttribute('aria-pressed') === 'true' ||
      control.getAttribute('data-checked') === 'true' || (choiceRole && selectedGroupChoice);
    const hasValue = choiceRole ? selectedChoice :
      role === 'combobox' || role === 'listbox' ? Boolean(selectedValue) :
        Boolean(textValue || selectedValue);
    const required = control.getAttribute('aria-required') === 'true' ||
      group?.getAttribute('aria-required') === 'true' ||
      container?.getAttribute('aria-required') === 'true' ||
      Boolean(hiddenRequired?.required);
    const hiddenRequiredInvalid = Boolean(hiddenRequired && (
      hiddenRequired.getAttribute('aria-invalid') === 'true' || !hiddenRequired.checkValidity()
    ));
    const validationErrors = Array.from(container?.querySelectorAll(
      '[role="alert"], [data-field-error], .error-message, .field-error, [aria-live="assertive"], [class*="error"]'
    ) ?? []).filter((node) => {
      const style = getComputedStyle(node);
      return node.getClientRects().length > 0 && style.visibility !== 'hidden' &&
        style.display !== 'none' && node.getAttribute('aria-hidden') !== 'true' &&
        !node.closest('[aria-hidden="true"]');
    }).map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const employerValidationMessage = validationErrors.find((message) =>
      /\b(?:required|incomplete|invalid|please check|please select|must be|is required|not valid|failed validation)\b/i.test(message)
    ) ?? '';
    const invalid = control.getAttribute('aria-invalid') === 'true' ||
      group?.getAttribute('aria-invalid') === 'true' || container?.getAttribute('aria-invalid') === 'true' ||
      hiddenRequiredInvalid || Boolean(employerValidationMessage);
    const requiredMissing = required && !hasValue;
    return {
      valid: !invalid && !hiddenRequiredInvalid && !requiredMissing,
      message: employerValidationMessage || (requiredMissing ? 'Complete the required employer control.' :
        hiddenRequired?.validationMessage ?? ''),
      invalid,
      hiddenRequiredInvalid,
      nativeFlags: {
        valueMissing: false, typeMismatch: false, patternMismatch: false,
        tooShort: false, tooLong: false, badInput: false, customError: false
      },
      intlTelInputValid: null,
      intlTelInputErrorCode: null
    };
  }
  const input = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const comboboxContainer = input.closest(
    '[role="combobox"], [aria-haspopup="listbox"], [class*="select__container"], [class*="select__control"], ' +
    '[class*="select__input"], [data-testid*="select"], [data-testid*="combobox"], ' +
    '[data-automation-id*="select"], [data-automation-id*="combobox"]'
  );
  const isCombobox = input.getAttribute('role') === 'combobox' ||
    (input instanceof HTMLInputElement && input.type === 'text' && (
      Boolean(input.getAttribute('aria-controls') || input.getAttribute('aria-owns')) ||
      input.getAttribute('aria-haspopup') === 'listbox' ||
      input.hasAttribute('aria-expanded') ||
      ['list', 'both'].includes((input.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
      Boolean(comboboxContainer)
    ));
  const container = isCombobox ? comboboxContainer : null;
  const hiddenRequiredInput = container?.querySelector('input[required][type="hidden"], input[required][aria-hidden="true"]') as HTMLInputElement | null;
  const selectedLabels = Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
    .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const hiddenValue = hiddenRequiredInput?.value.trim() ?? '';
  const verifiedInputValue = isCombobox && input.getAttribute('data-maxer-option-selection-verified') === 'true'
    ? input.value.trim()
    : '';
  const selectedValue = selectedLabels.join(', ') || hiddenValue ||
    input.getAttribute('aria-valuetext')?.trim() || verifiedInputValue;
  const native = 'validity' in input ? input.validity : null;
  const phoneApi = (window as Window & {
    intlTelInputGlobals?: {
      getInstance?: (control: HTMLInputElement) => {
        isValidNumber?: () => boolean;
        getValidationError?: () => number;
      } | undefined;
    };
  }).intlTelInputGlobals;
  const phoneInstance = input instanceof HTMLInputElement && input.type === 'tel'
    ? phoneApi?.getInstance?.(input)
    : undefined;
  let intlTelInputValid: boolean | null = null;
  let intlTelInputErrorCode: number | null = null;
  try {
    if (typeof phoneInstance?.isValidNumber === 'function') intlTelInputValid = phoneInstance.isValidNumber();
    if (typeof phoneInstance?.getValidationError === 'function') {
      const code = phoneInstance.getValidationError();
      if (Number.isInteger(code) && code >= 0 && code <= 20) intlTelInputErrorCode = code;
    }
  } catch {
    intlTelInputValid = null;
    intlTelInputErrorCode = null;
  }
  const nativeValueMissingOnly = Boolean(isCombobox && selectedValue && native?.valueMissing &&
    !native.typeMismatch && !native.patternMismatch && !native.tooShort && !native.tooLong &&
    !native.badInput && !native.customError);
  const nativeValid = input.checkValidity() || nativeValueMissingOnly;
  const requiredComboboxSelectionMissing = isCombobox &&
    (input.required || input.getAttribute('aria-required') === 'true' || Boolean(hiddenRequiredInput?.required)) &&
    !selectedValue;
  const hiddenRequiredInvalid = Boolean(hiddenRequiredInput && (
    hiddenRequiredInput.getAttribute('aria-invalid') === 'true' || !hiddenRequiredInput.checkValidity()
  ));
  const fieldContainer = input.closest(
    'fieldset, [role="group"], #application_form .field, #application_form .application-field, ' +
    '[data-automation-id="formField"], [data-testid*="field"], [data-test*="field"], [data-qa*="field"], ' +
    '.field, .form-field, .form-group, .application-field, .application-question'
  );
  const validationErrors = Array.from(fieldContainer?.querySelectorAll(
    '[role="alert"], [data-field-error], .error-message, .field-error, [aria-live="assertive"], [class*="error"]'
  ) ?? []).filter((node) => {
    const style = getComputedStyle(node);
    return node.getClientRects().length > 0 && style.visibility !== 'hidden' &&
      style.display !== 'none' && node.getAttribute('aria-hidden') !== 'true' &&
      !node.closest('[aria-hidden="true"]');
  }).map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
  const employerValidationMessage = validationErrors.find((message) =>
    /\b(?:required|incomplete|invalid|please check|please select|must be|is required|not valid|failed validation)\b/i.test(message)
  ) ?? '';
  const invalid = input.getAttribute('aria-invalid') === 'true' ||
    container?.getAttribute('aria-invalid') === 'true' ||
    fieldContainer?.getAttribute('aria-invalid') === 'true' ||
    hiddenRequiredInvalid || Boolean(employerValidationMessage);
  return {
    valid: nativeValid && !requiredComboboxSelectionMissing && !hiddenRequiredInvalid && !invalid && intlTelInputValid !== false,
    message: employerValidationMessage || (requiredComboboxSelectionMissing ? 'Select an option from the employer list.' :
      nativeValueMissingOnly ? hiddenRequiredInput?.validationMessage ?? '' :
      input.validationMessage || hiddenRequiredInput?.validationMessage || ''),
    invalid,
    hiddenRequiredInvalid,
    nativeFlags: {
      valueMissing: native?.valueMissing ?? false,
      typeMismatch: native?.typeMismatch ?? false,
      patternMismatch: native?.patternMismatch ?? false,
      tooShort: native?.tooShort ?? false,
      tooLong: native?.tooLong ?? false,
      badInput: native?.badInput ?? false,
      customError: native?.customError ?? false
    },
    intlTelInputValid,
    intlTelInputErrorCode
  };
}

async function readBrowserDatalistOptions(locator: BrowserLocator): Promise<BrowserComboboxOption[]> {
  return locator.evaluate((element) => {
    if (!(element instanceof HTMLInputElement) || !element.list) return [];
    return Array.from(element.list.options).slice(0, 300).flatMap((option, index) => {
      const value = option.value.trim();
      const label = (option.label || value).replace(/\s+/g, ' ').trim();
      return value && label ? [{ id: option.id, label, value, index }] : [];
    });
  });
}

export function applicationComboboxSearchValue(
  value: string,
  prompt: string,
  profileField?: ConfirmedProfileField
): string {
  if (profileField !== 'country' && profileField !== 'phoneCountry' && !/\bcountr(?:y|ies)\b/i.test(prompt)) return value;
  return value.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s*\+\s*\d+\s*$/, ' ').trim() || value;
}

export function shouldUseConfirmedProfileComboboxFreeTextFallback(
  field: ConfirmedProfileField | undefined,
  answer: string,
  state: {
    textInput: boolean;
    customSelect: boolean;
    hasDatalist: boolean;
    hasRequiredHiddenControl: boolean;
    autocomplete: string;
  }
): boolean {
  return ['city', 'country'].includes(field ?? '') &&
    Boolean(answer.trim()) &&
    state.textInput &&
    !state.customSelect &&
    !state.hasDatalist &&
    !state.hasRequiredHiddenControl &&
    !['list', 'both'].includes(state.autocomplete.toLowerCase());
}

type BrowserComboboxStage = 'ok' | 'no_options' | 'no_match' | 'ambiguous' | 'not_retained' | 'invalid';

export interface BrowserComboboxSelection {
  stage: BrowserComboboxStage;
  selected: string;
  optionCount: number;
  matchCount: number;
  reason?: string;
}

export async function selectBrowserComboboxOption(
  page: BrowserPage,
  locator: BrowserLocator,
  prompt: string,
  answer: string,
  profileField?: ConfirmedProfileField,
  profile?: ExtractedResumeProfile,
  profileControl?: BrowserFormField,
  allowReplaceInvalid = false
): Promise<BrowserComboboxSelection> {
  const location = profile ? profileLocationParts(profile) : null;
  const originalInputValue = await locator.inputValue().catch(() => '');
  const existing = await locator.evaluate((element) => {
    const container = element.closest('[role="combobox"], [aria-haspopup="listbox"], [class*="select__container"], [class*="select__control"], [class*="select__input"], [data-testid*="select"], [data-testid*="combobox"], [data-automation-id*="select"], [data-automation-id*="combobox"]');
    const visibleLabels = Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
      .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
    const hiddenValues = Array.from(container?.querySelectorAll('input[type="hidden"], input[aria-hidden="true"]') ?? [])
      .map((item) => (item as HTMLInputElement).value.trim()).filter(Boolean);
    const verifiedValue = element instanceof HTMLInputElement &&
      element.getAttribute('data-maxer-option-selection-verified') === 'true' ? element.value.trim() : '';
    return visibleLabels.join(', ') || (hiddenValues.length === 1 ? hiddenValues[0] ?? '' : '') ||
      element.getAttribute('aria-valuetext')?.trim() || verifiedValue;
  });
  const matchesLocation = (value: string) => Boolean(
    location?.city && applicationCityOptionMatches(location.city, location.state, value)
  );
  const matchesAnswer = (label: string, value: string) => profileField === 'city' || profileField === 'location'
    ? matchesLocation(label) || matchesLocation(value) || applicationAnswerMatchesOption(prompt, answer, label, value)
    : profileField === 'phoneCountry'
      ? !/^\+?\s*\d{1,4}$/.test(answer.trim()) &&
        (applicationPhoneCountryOptionMatches(answer, label, value) ||
          confirmedProfileOptionMatches(profileField, answer, label, value, profileControl))
      : profileField === 'country'
        ? applicationCountryOptionMatches(answer, label, value) ||
          applicationAnswerMatchesOption(prompt, answer, label, value) ||
          confirmedProfileOptionMatches(profileField, answer, label, value, profileControl)
        : applicationAnswerMatchesOption(prompt, answer, label, value) ||
          (profileField ? confirmedProfileOptionMatches(profileField, answer, label, value, profileControl) : false);
  const restoreSearchValue = async () => {
    const current = await locator.inputValue().catch(() => '');
    if (current !== originalInputValue) {
      await locator.fill(originalInputValue, { timeout: 1500 }).catch(() => undefined);
    }
  };
  if (existing) {
    if (matchesAnswer(existing, existing) && !allowReplaceInvalid) {
      return { stage: 'ok', selected: existing, optionCount: 0, matchCount: 1 };
    }
    if (!allowReplaceInvalid) {
      return {
        stage: 'not_retained', selected: '', optionCount: 0, matchCount: 0,
        reason: 'The employer field already contains a selected value that does not match the confirmed profile. Maxer left it unchanged.'
      };
    }
  }
  if (originalInputValue && !existing && !allowReplaceInvalid && !matchesAnswer(originalInputValue, originalInputValue)) {
    return {
      stage: 'not_retained', selected: '', optionCount: 0, matchCount: 0,
      reason: 'The employer field contains unselected text that does not match the confirmed profile. Maxer left it unchanged.'
    };
  }
  const citySearch = (profileField === 'city' || profileField === 'location') && location?.city
    ? [location.city, location.state].filter(Boolean).join(', ')
    : answer;
  const search = applicationComboboxSearchValue(citySearch, prompt, profileField);
  const datalistOptions = await readBrowserDatalistOptions(locator);
  if (datalistOptions.length) {
    const datalistMatches = datalistOptions.filter((option) => matchesAnswer(option.label, option.value));
    if (datalistMatches.length === 1 && datalistMatches[0]) {
      await locator.fill(datalistMatches[0].value, { timeout: 2500 });
      const selected = (await locator.inputValue()).trim();
      const retained = matchesAnswer(selected, selected);
      recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'combobox datalist selection completed', {
        fieldType: profileField ?? 'screening',
        optionCount: datalistOptions.length,
        matchCount: datalistMatches.length,
        retained
      }, retained ? 'info' : 'warn');
      if (retained) {
        await locator.evaluate((element) => {
          if (element instanceof HTMLInputElement && element.value.trim()) {
            element.setAttribute('data-maxer-option-selection-verified', 'true');
            element.addEventListener('input', () => element.removeAttribute('data-maxer-option-selection-verified'), { once: true });
          }
        });
        return { stage: 'ok', selected, optionCount: datalistOptions.length, matchCount: 1 };
      }
      return {
        stage: 'not_retained', selected: '', optionCount: datalistOptions.length, matchCount: 1,
        reason: 'The employer datalist did not retain the confirmed profile option. Maxer left the field unchanged.'
      };
    }
    if (datalistMatches.length > 1) {
      return {
        stage: 'ambiguous', selected: '', optionCount: datalistOptions.length, matchCount: datalistMatches.length,
        reason: 'Multiple employer datalist options matched the confirmed profile value. Maxer left the field unchanged.'
      };
    }
  }
  try {
    await locator.click({ timeout: 1500 }).catch(() => undefined);
    await locator.fill(search, { timeout: 4000 });
  } catch (error) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'combobox search input rejected', {
      fieldType: profileField ?? 'screening',
      errorType: error instanceof Error ? error.name : 'unknown'
    }, 'warn');
    return {
      stage: 'invalid', selected: '', optionCount: 0, matchCount: 0,
      reason: 'The employer combobox could not accept the confirmed profile search. Maxer left it unchanged.'
    };
  }

  let menu = await readBrowserComboboxOptions(locator, 4000);
  const debugEnabled = getSearchPreferences().browserDebugEnabled ?? false;
  let matchingOptions = menu.options.filter((option) => matchesAnswer(option.label, option.value));

  if (matchingOptions.length !== 1 && (profileField === 'country' || profileField === 'phoneCountry')) {
    const searchVariants = applicationCountrySearchVariants(answer)
      .filter((variant) => normalizeApplicationAnswerOption(variant) !== normalizeApplicationAnswerOption(search));
    for (const [variantIndex, variant] of searchVariants.entries()) {
      try {
        await locator.fill('', { timeout: 1500 });
        await locator.fill(variant, { timeout: 2500 });
        const variantMenu = await readBrowserComboboxOptions(locator, 1600);
        const variantMatches = variantMenu.options.filter((option) => matchesAnswer(option.label, option.value));
        recordBrowserDebug(debugEnabled, 'browser', 'country combobox search variant completed', {
          fieldType: profileField,
          variantIndex: variantIndex + 1,
          optionCount: variantMenu.options.length,
          matchCount: variantMatches.length,
          scopeMode: variantMenu.scopeMode
        }, variantMatches.length === 1 ? 'info' : 'warn');
        if (variantMatches.length === 1) {
          menu = variantMenu;
          matchingOptions = variantMatches;
          break;
        }
        if (variantMatches.length > 1 || (!matchingOptions.length && variantMenu.options.length)) {
          menu = variantMenu;
          matchingOptions = variantMatches;
        }
      } catch {
        recordBrowserDebug(debugEnabled, 'browser', 'country combobox search variant failed', {
          fieldType: profileField,
          variantIndex: variantIndex + 1
        }, 'warn');
      }
    }
  }

  if (!menu.options.length) {
    const inspection = profileField === 'city' || profileField === 'location' ? await page.inspect().catch(() => null) : null;
    const diagnostics = inspection?.geocodingNetworkIssues?.slice(-5) ?? [];
    const diagnosticMessage = diagnostics.length
      ? ' Greenhouse location service diagnostics: ' + diagnostics.join(', ') + '.'
      : '';
    recordBrowserDebug(debugEnabled, 'browser', 'combobox options unavailable', {
      fieldType: profileField ?? 'screening',
      stage: 'no_options',
      optionCount: menu.visibleOptionCount,
      listboxCount: menu.visibleListboxCount,
      scopeMode: menu.scopeMode,
      keyboardOpenFailed: menu.keyboardOpenFailed,
      pointerOpenRetried: menu.pointerOpenRetried,
      keyboardOpenRetried: menu.keyboardOpenRetried,
      hasGeocodingDiagnostics: diagnostics.length > 0
    }, 'warn');
    const freeTextState = await locator.evaluate((element) => {
      const field = element.closest(
        '#application_form .field, #application_form .application-field, ' +
        '[data-automation-id="formField"], [data-testid*="field"], [data-testid*="question"], ' +
        '[data-test*="field"], [data-test*="question"], [data-field], [data-field-id]'
      );
      const requiredHiddenControl = Boolean(field?.querySelector(
        'input[type="hidden"][required], input[required][aria-hidden="true"]'
      ));
      return {
        textInput: element instanceof HTMLInputElement && element.type === 'text' &&
          element.getAttribute('role') === 'combobox',
        customSelect: Boolean(element.closest(
          '[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]'
        )),
        hasDatalist: element instanceof HTMLInputElement && Boolean(element.getAttribute('list')),
        hasRequiredHiddenControl: requiredHiddenControl,
        autocomplete: element.getAttribute('aria-autocomplete') ?? ''
      };
    });
    const keyboardFallbackState = await locator.evaluate((element) => ({
      role: element.getAttribute('role') ?? '',
      expanded: element.getAttribute('aria-expanded') === 'true',
      activeDescendant: element.getAttribute('aria-activedescendant') ?? ''
    }));
    if (['country', 'city', 'location'].includes(profileField ?? '') &&
        menu.visibleListboxCount === 1 &&
        keyboardFallbackState.role === 'combobox') {
      if (!keyboardFallbackState.expanded) {
        await locator.click({ timeout: 1500 }).catch(() => undefined);
      }
      await locator.press('ArrowDown', { timeout: 1500 }).catch(() => undefined);
      const activeSuggestion = await locator.evaluate((element) => ({
        expanded: element.getAttribute('aria-expanded') === 'true',
        activeDescendant: element.getAttribute('aria-activedescendant') ?? ''
      }));
      if (activeSuggestion.expanded && activeSuggestion.activeDescendant) {
        await locator.press('Enter', { timeout: 1500 });
        const selected = (await locator.inputValue()).trim();
        const hasMatchingFreeTextValue = Boolean(selected && matchesAnswer(selected, selected));
        if (hasMatchingFreeTextValue && selected) {
          await locator.evaluate((element) => {
            if (element instanceof HTMLInputElement && element.value.trim()) {
              element.setAttribute('data-maxer-option-selection-verified', 'true');
              element.addEventListener('input', () => element.removeAttribute('data-maxer-option-selection-verified'), { once: true });
            }
          });
        }
        await locator.evaluate((element) => (element as HTMLElement).blur());
        const validity = await locator.evaluate(readBrowserControlValidity);
        const accepted = matchingOptions && validity.valid;
        recordBrowserDebug(debugEnabled, 'browser', 'combobox keyboard selection fallback completed', {
          fieldType: profileField ?? 'unknown',
          stage: accepted ? 'verified' : 'rejected',
          hasActiveSuggestion: true,
          valid: validity.valid
        }, accepted ? 'info' : 'warn');
        if (accepted) {
          return { stage: 'ok', selected, optionCount: 1, matchCount: 1 };
        }
        const current = (await locator.inputValue()).trim();
        if (current === selected) {
          await locator.fill('', { timeout: 1500 }).catch(() => undefined);
          await locator.evaluate((element) => (element as HTMLElement).blur()).catch(() => undefined);
        }
      } else {
        await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
      }
    }
    const freeTextAnswer = profileField === 'city' && location?.city
      ? location.city
      : profileField === 'country' ? answer : '';
    if (shouldUseConfirmedProfileComboboxFreeTextFallback(profileField, freeTextAnswer, freeTextState)) {
      await locator.fill(freeTextAnswer, { timeout: 2500 });
      const retained = (await locator.inputValue()).trim();
      await locator.evaluate((element) => (element as HTMLElement).blur());
      const validity = await locator.evaluate(readBrowserControlValidity);
      const readbackMatches = profileField === 'city'
        ? confirmedProfileReadbackMatches('city', freeTextAnswer, retained)
        : confirmedProfileReadbackMatches('country', freeTextAnswer, retained) ||
          confirmedProfileOptionMatches('country', freeTextAnswer, retained, retained, profileControl);
      const accepted = readbackMatches && validity.valid;
      recordBrowserDebug(debugEnabled, 'browser', profileField === 'city'
        ? 'city free-text fallback completed' : 'country free-text fallback completed', {
        fieldType: profileField ?? 'unknown',
        stage: accepted ? 'verified' : 'rejected',
        valid: validity.valid,
        inputType: 'text',
        listboxCount: menu.visibleListboxCount
      }, accepted ? 'info' : 'warn');
      if (accepted) {
        return { stage: 'ok', selected: retained, optionCount: 0, matchCount: 1 };
      }
      if (retained === freeTextAnswer) {
        await locator.fill('', { timeout: 1500 }).catch(() => undefined);
        await locator.evaluate((element) => (element as HTMLElement).blur()).catch(() => undefined);
      }
    }
    await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
    await restoreSearchValue();
    return {
      stage: 'no_options', selected: '', optionCount: menu.visibleOptionCount, matchCount: 0,
      reason: 'The employer combobox exposed no readable options in its active listbox. Maxer left the field unchanged.' + diagnosticMessage
    };
  }

  if (matchingOptions.length !== 1) {
    if (!matchingOptions.length && profileField === 'country') {
      const freeTextState = await locator.evaluate((element) => {
        const field = element.closest(
          '#application_form .field, #application_form .application-field, ' +
          '[data-automation-id="formField"], [data-testid*="field"], [data-testid*="question"], ' +
          '[data-test*="field"], [data-test*="question"], [data-field], [data-field-id]'
        );
        return {
          textInput: element instanceof HTMLInputElement && element.type === 'text' &&
            element.getAttribute('role') === 'combobox',
          customSelect: Boolean(element.closest(
            '[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]'
          )),
          hasDatalist: element instanceof HTMLInputElement && Boolean(element.getAttribute('list')),
          hasRequiredHiddenControl: Boolean(field?.querySelector(
            'input[type="hidden"][required], input[required][aria-hidden="true"]'
          )),
          autocomplete: element.getAttribute('aria-autocomplete') ?? ''
        };
      });
      if (shouldUseConfirmedProfileComboboxFreeTextFallback(profileField, answer, freeTextState)) {
        await locator.fill(answer, { timeout: 2500 });
        const retained = (await locator.inputValue()).trim();
        await locator.evaluate((element) => (element as HTMLElement).blur());
        const validity = await locator.evaluate(readBrowserControlValidity);
        const readbackMatches = applicationCountryOptionMatches(answer, retained, retained) ||
          confirmedProfileReadbackMatches('country', answer, retained);
        const accepted = readbackMatches && validity.valid;
        recordBrowserDebug(debugEnabled, 'browser', 'country free-text fallback completed', {
          fieldType: profileField,
          stage: accepted ? 'verified' : 'rejected',
          valid: validity.valid,
          inputType: 'text'
        }, accepted ? 'info' : 'warn');
        if (accepted) {
          return { stage: 'ok', selected: retained, optionCount: menu.options.length, matchCount: 1 };
        }
        if (retained === answer) {
          await locator.fill('', { timeout: 1500 }).catch(() => undefined);
          await locator.evaluate((element) => (element as HTMLElement).blur()).catch(() => undefined);
        }
      }
    }
    await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
    await restoreSearchValue();
    const stage = matchingOptions.length ? 'ambiguous' : 'no_match';
    recordBrowserDebug(debugEnabled, 'browser', 'combobox option matching completed', {
      fieldType: profileField ?? 'screening',
      stage,
      optionCount: menu.options.length,
      matchCount: matchingOptions.length,
      scopeMode: menu.scopeMode
    }, 'warn');
    return {
      stage, selected: '', optionCount: menu.options.length, matchCount: matchingOptions.length,
      reason: matchingOptions.length
        ? 'Multiple employer suggestions matched the confirmed profile value; Maxer left the field unchanged.'
        : 'No employer suggestion matched the confirmed profile value; Maxer left the field unchanged.'
    };
  }

  const currentMenu = await readBrowserComboboxOptions(locator, 1000);
  const expectedOption = matchingOptions[0];
  if (!expectedOption) {
    await restoreSearchValue();
    return {
      stage: 'not_retained', selected: '', optionCount: menu.options.length, matchCount: 0,
      reason: 'The employer option could not be safely identified. The field was left unchanged.'
    };
  }
  const currentTargets = currentMenu.options.filter((option) =>
    option.source === expectedOption.source && (expectedOption.id
      ? option.id === expectedOption.id && option.label === expectedOption.label
      : option.label === expectedOption.label && option.value === expectedOption.value)
  );
  if (currentTargets.length !== 1) {
    await restoreSearchValue();
    recordBrowserDebug(debugEnabled, 'browser', 'combobox option identity changed before selection', {
      fieldType: profileField ?? 'screening',
      stage: currentTargets.length ? 'ambiguous' : 'not_retained',
      optionCount: currentMenu.options.length,
      matchCount: currentTargets.length,
      scopeMode: currentMenu.scopeMode
    }, 'warn');
    return {
      stage: currentTargets.length ? 'ambiguous' : 'not_retained',
      selected: '',
      optionCount: currentMenu.options.length,
      matchCount: currentTargets.length,
      reason: 'The employer option list changed before Maxer could safely select the matching option. The field was left unchanged.'
    };
  }
  const currentTarget = currentTargets[0];
  if (!currentTarget) {
    await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
    await restoreSearchValue();
    return {
      stage: 'not_retained', selected: '', optionCount: currentMenu.options.length, matchCount: 0,
      reason: 'The employer option changed before selection. The original field text was restored.'
    };
  }
  const optionLocator = currentTarget.source === 'google-places'
    ? page.locator('.pac-container .pac-item').nth(currentTarget.sourceIndex ?? currentTarget.index)
    : page.locator('[role="option"], [class*="select__option"], [data-option-index], [data-testid*="option"], [data-test*="option"], [data-qa*="option"], [data-value], [aria-selected="true"], [aria-selected="false"], button, li, div, span, p, a').nth(currentTarget.index);
  try {
    await optionLocator.click({ timeout: 2000 });
  } catch {
    await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
    await restoreSearchValue();
    return {
      stage: 'not_retained', selected: '', optionCount: currentMenu.options.length, matchCount: 0,
      reason: 'The matching employer suggestion closed or changed before it could be selected. Maxer restored the original field text.'
    };
  }
  const focusCommitted = profileField === 'phoneCountry';
  if (focusCommitted) {
    await locator.press('Tab', { timeout: 1500 }).catch(() =>
      locator.evaluate((element) => (element as HTMLElement).blur()).catch(() => undefined)
    );
  }
  const selectedDeadline = Date.now() + 1500;
  let selected = '';
  let selectedMatches = false;
  while (Date.now() < selectedDeadline) {
    const state = await locator.evaluate((element) => {
      const container = element.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]');
      const visibleLabels = Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
        .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      const hiddenValues = Array.from(container?.querySelectorAll('input[type="hidden"], input[aria-hidden="true"]') ?? [])
        .map((item) => (item as HTMLInputElement).value.trim()).filter(Boolean);
      return {
        selectedValue: visibleLabels.join(', ') || (hiddenValues.length === 1 ? hiddenValues[0] ?? '' : '') ||
          element.getAttribute('aria-valuetext')?.trim() || '',
        inputValue: element instanceof HTMLInputElement ? element.value.trim() : '',
        expanded: element.getAttribute('aria-expanded') === 'true'
      };
    });
    const typedValueIsSelectedOption = Boolean(
      state.inputValue && matchesAnswer(state.inputValue, state.inputValue) && !state.expanded
    );
    selected = state.selectedValue || (typedValueIsSelectedOption ? state.inputValue : '');
    selectedMatches = Boolean(selected && matchesAnswer(selected, selected));
    if (selectedMatches) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const stage = selected && selectedMatches ? 'ok' : 'not_retained';
  if (stage === 'ok') {
    await locator.evaluate((element) => {
      if (element instanceof HTMLInputElement && element.value.trim()) {
        element.setAttribute('data-maxer-option-selection-verified', 'true');
        element.addEventListener('input', () => element.removeAttribute('data-maxer-option-selection-verified'), { once: true });
      }
    });
    if (!focusCommitted) {
      await locator.press('Tab', { timeout: 1500 }).catch(() =>
        locator.evaluate((element) => (element as HTMLElement).blur()).catch(() => undefined)
      );
    }
  } else {
    await restoreSearchValue();
  }
  recordBrowserDebug(debugEnabled, 'browser', 'combobox selection completed', {
    fieldType: profileField ?? 'screening',
    stage,
    optionCount: menu.options.length,
    matchCount: matchingOptions.length,
    scopeMode: menu.scopeMode
  }, stage === 'ok' ? 'info' : 'warn');
  return selected && selectedMatches
    ? { stage: 'ok', selected, optionCount: menu.options.length, matchCount: matchingOptions.length }
    : {
        stage: 'not_retained', selected: '', optionCount: menu.options.length, matchCount: matchingOptions.length,
        reason: 'The employer dropdown did not retain the selected suggestion. Maxer restored the original field text.'
      };
}

export function resolveConfirmedPhoneCountryPreference(
  phoneCountry: string,
  phoneNumber: string,
  residenceCountry: string
): string {
  const configured = phoneCountry.trim();
  if (configured && !/^\+?\s*\d{1,4}$/.test(configured)) return configured;
  const parsed = parseInternationalProfilePhone(phoneNumber);
  return parsed?.country ?? residenceCountry.trim();
}

export function shouldSelectConfirmedPhoneCountry(
  currentCountryCode: string,
  confirmedCountryCode: string,
  allowReplaceExisting: boolean
): boolean {
  return !currentCountryCode || currentCountryCode === confirmedCountryCode || allowReplaceExisting;
}

export function resolveSelectedInternationalPhoneCountry(
  selected: { code: string; label: string; dialCode: string },
  confirmedCountry: string,
  allowReplaceExisting: boolean
): { code: string; dialCode: string } | null {
  const code = selected.code.trim().toLowerCase();
  const dialCode = selected.dialCode.trim();
  if (!/^[a-z]{2}$/.test(code) || !/^\d{1,4}$/.test(dialCode)) return null;
  const expected = normalizeApplicationCountryOption(confirmedCountry);
  const current = normalizeApplicationCountryOption(selected.label);
  return !expected || !allowReplaceExisting || current === expected
    ? { code, dialCode }
    : null;
}

export async function ensureInternationalPhoneCountry(
  page: BrowserPage,
  locator: BrowserLocator,
  confirmedCountry: string,
  allowReplaceExisting = false
): Promise<{ code: string; dialCode: string } | null> {
  const widgetSelector = await locator.evaluate((element) => {
    const id = element.getAttribute('data-intl-tel-input-id') ?? '';
    return /^\d{1,4}$/.test(id)
      ? '.iti:has(input[data-intl-tel-input-id="' + id + '"]) .iti__selected-country'
      : '';
  });
  if (!widgetSelector) return null;
  const countryButton = page.locator(widgetSelector);
  if (await countryButton.count() !== 1) return null;
  const readSelectedCountry = () => locator.evaluate((element) => {
    const widget = element.closest('.iti');
    const button = widget?.querySelector('.iti__selected-country');
    const flag = button?.querySelector('.iti__flag');
    const countryClass = Array.from(flag?.classList ?? []).find((name) => /^iti__[a-z]{2}$/.test(name));
    const code = countryClass?.slice(5) ?? '';
    const country = /^[a-z]{2}$/.test(code)
      ? widget?.querySelector('.iti__country[data-country-code="' + code + '"]')
      : null;
    const buttonLabel = button?.getAttribute('aria-label') ?? button?.getAttribute('title') ?? '';
    return {
      hasButton: Boolean(button),
      code,
      label: country?.querySelector('.iti__country-name')?.textContent?.trim() ??
        buttonLabel.split(':')[0]?.trim() ?? '',
      dialCode: country?.getAttribute('data-dial-code') ??
        /\+(\d{1,4})\b/.exec(buttonLabel)?.[1] ?? ''
    };
  });
  let selected = await readSelectedCountry();
  if (!selected.hasButton) return null;

  const existingSelection = resolveSelectedInternationalPhoneCountry(selected, confirmedCountry, allowReplaceExisting);
  if (existingSelection) return existingSelection;

  const expectedCountry = normalizeApplicationCountryOption(confirmedCountry);
  let countries: Array<{ label: string; code: string; dialCode: string }> = [];
  if (expectedCountry) {
    const list = page.locator('.iti__country-list:visible');
    if (!(await list.count())) {
      try {
        await countryButton.click({ timeout: 1500 });
      } catch {
        return null;
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    countries = await page.locator('.iti__country[data-country-code]').evaluateAll((elements) =>
      elements.flatMap((element) => {
        const option = element as HTMLElement;
        if (option.getClientRects().length === 0 || getComputedStyle(option).visibility === 'hidden' ||
            getComputedStyle(option).display === 'none' || option.closest('[aria-hidden="true"]')) return [];
        const label = option.querySelector('.iti__country-name')?.textContent?.trim() ?? '';
        const code = option.getAttribute('data-country-code') ?? '';
        const dialCode = option.getAttribute('data-dial-code') ?? '';
        return label && /^[a-z]{2}$/.test(code) && /^\d{1,4}$/.test(dialCode)
          ? [{ label, code, dialCode }]
          : [];
      }).slice(0, 300)
    );
    const matches = countries.filter((country) => normalizeApplicationCountryOption(country.label) === expectedCountry);
    if (matches.length !== 1) {
      await countryButton.click({ timeout: 1500 }).catch(() => undefined);
      return null;
    }
    const target = matches[0];
    if (!target) {
      await countryButton.click({ timeout: 1500 }).catch(() => undefined);
      return null;
    }
    if (!shouldSelectConfirmedPhoneCountry(selected.code, target.code, allowReplaceExisting)) {
      await countryButton.click({ timeout: 1500 }).catch(() => undefined);
      const currentDialCode = countries.find((country) => country.code === selected.code)?.dialCode ??
        await page.locator('.iti__country[data-country-code="' + selected.code + '"]')
          .evaluate((element) => element.getAttribute('data-dial-code') ?? '').catch(() => '');
      return /^\d{1,4}$/.test(currentDialCode)
        ? { code: selected.code, dialCode: currentDialCode }
        : null;
    }
    if (selected.code !== target.code) {
      const countryOption = page.locator('.iti__country[data-country-code="' + target.code + '"]');
      if (await countryOption.count() !== 1 || !(await countryOption.isVisible())) {
        await countryButton.click({ timeout: 1500 }).catch(() => undefined);
        return null;
      }
      await countryOption.click({ timeout: 1500 });
      await new Promise((resolve) => setTimeout(resolve, 100));
      selected = await readSelectedCountry();
    } else {
      await countryButton.click({ timeout: 1500 }).catch(() => undefined);
    }
    if (selected.code !== target.code) return null;
  }

  if (!selected.code) return null;
  const dialCode = countries.find((country) => country.code === selected.code)?.dialCode ??
    await page.locator('.iti__country[data-country-code="' + selected.code + '"]')
      .evaluate((element) => element.getAttribute('data-dial-code') ?? '').catch(() => '');
  return /^\d{1,4}$/.test(dialCode) ? { code: selected.code, dialCode } : null;
}
function parsePhoneExtension(value: string): string {
  return /(?:\s|(?<=\d))(?:ext\.?|extension|x|#)\s*(\d{1,32})$/i.exec(value.trim())?.[1] ?? '';
}

function phoneNumberWithoutExtension(value: string): string {
  return value.trim().replace(/\s*(?:ext\.?|extension|x|#)\s*\d{1,32}$/i, '').trim();
}

export function parseInternationalPhoneValue(value: string, selectedDialCode: string): {
  e164: string;
  nationalNumber: string;
  extension?: string;
} | null {
  const extension = parsePhoneExtension(value);
  if (extension.length > 10) return null;
  const parsed = validateInternationalProfilePhone(phoneNumberWithoutExtension(value), selectedDialCode);
  return parsed ? { e164: parsed.e164, nationalNumber: parsed.nationalNumber, ...(extension ? { extension } : {}) } : null;
}

export function validateInternationalPhoneValue(value: string, selectedDialCode: string): boolean {
  return parseInternationalProfilePhone(phoneNumberWithoutExtension(value), selectedDialCode)?.valid === true;
}
export function phoneWidgetNationalValue(value: string, dialCode: string): string | null {
  return parseInternationalPhoneValue(value, dialCode)?.nationalNumber ?? null;
}

export function confirmedProfileReadbackMatches(field: ConfirmedProfileField, expected: string, actual: string): boolean {
  const normalizedExpected = expected.trim();
  const normalizedActual = actual.trim();
  if (!normalizedExpected || !normalizedActual) return false;
  if (field === 'phone') return normalizedExpected.replace(/\D/g, '') === normalizedActual.replace(/\D/g, '');
  if (field === 'email') return normalizedExpected.toLowerCase() === normalizedActual.toLowerCase();
  return normalizedExpected === normalizedActual;
}

