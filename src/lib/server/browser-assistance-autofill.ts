import { createHash } from 'node:crypto';
import { APPLICATION_PROFILE_FIELDS, resolveConfiguredProfileField, type ApplicationProfileField } from '../application-adapter-config.js';
import type { ConfirmedProfileField } from './application-profile-fields.js';
import { parsePhoneExtension, phoneNumberWithoutExtension } from '../international-profile.js';
import { readBrowserControlValidity, waitForBrowserControlValidity, selectBrowserComboboxOption, ensureInternationalPhoneCountry, resolveConfirmedPhoneCountryPreference, phoneWidgetNationalValue, confirmedProfileReadbackMatches } from './browser-assistance-widgets.js';
import { cleanBrowserLabel, fieldSignal, isCurrentEmploymentCheckbox, isExplicitManualEmploymentQuestion, classifyConfirmedProfileField, isConfirmedPhoneCountryControl, isConfirmedCurrentResidenceCountry, isConfirmedLocationAutocompleteControl, formatProfileDateForControl, profileCollectionValues, confirmedProfileOptionMatches, confirmedProfileFieldValueForControl, resolveConfirmedProfileControlIndex } from './browser-assistance-profile.js';
import type { BrowserFormField } from './browser-assistance-profile.js';
import { normalizeApplicationAnswerOption, confirmedProfileValueForMaxLength, browserTextValueFitsMaxLength, applicationAnswerMatchesOption, resolveApplicationFormFieldSelector } from './browser-assistance-questions.js';
import { isPermittedBrowserRequestUrl } from './browser-assistance-page.js';
import { loadGreenhouseApplicationSchema } from './browser-assistance-greenhouse.js';
import { buildApplicationFormModel, classifyApplicationFormWidget } from './application-form-model.js';
import { buildApplicationFillPlan } from './application-fill-plan.js';
import { buildBrowserFieldIdentitySignals, scoreBrowserFieldIdentitySignals, createBrowserFieldEvidenceRecord, mayWriteBrowserField, type BrowserFieldEvidenceRecord, type BrowserFieldMappingRule } from './application-field-evidence.js';
import { BrowserAssistanceError } from './browser-assistance-errors.js';
import { buildStructuredResumeEntries } from './structured-resume.js';
import { getConfirmedResumeProfile } from './resumes.js';
import { recordBrowserDebug } from './browser-debug.js';
import type { BrowserAutofillRuntime } from './browser-assistance-runtime.js';
import type { BrowserLocator } from './browser-driver.js';
import {
  JUNKIE_CUSTOM_CONTROL_SELECTOR,
  classifyJunkieControl,
  evaluateJunkieFillPolicy,
  inferJunkieProfileField,
  resolveJunkieAnswer,
  selectJunkieAriaOptions
} from './junkie/index.js';

export interface EmployerResumeAutofillResult {
  triggered: boolean;
  reason: string;
}

export function isConfirmedProfileRepairAllowed(
  field: ConfirmedProfileField,
  repairFields: readonly ConfirmedProfileField[],
  currentValueIsValid: boolean
): boolean {
  const explicitlyApproved = repairFields.includes(field) ||
    (field === 'phone' && repairFields.includes('phoneCountry'));
  return explicitlyApproved && !currentValueIsValid;
}


const RESUME_AUTOFILL_LABEL = /^(?:autofill(?: my| your)? application(?: (?:with|using|from) (?:my |your )?resume)?|autofill application(?: (?:with|using|from) (?:my |your )?resume)?|autofill(?: with| using| from) (?:my |your )?resume|use (?:my |your )?resume to autofill|(?:fill|populate) (?:the )?application (?:from|using|with) (?:my |your )?resume)$/i;

export function countVerifiedEmployerResumeAttachments(
  attachments: readonly { label: string; files: readonly { name: string }[] }[]
): number {
  return attachments.filter((attachment) =>
    attachment.files.length > 0 && /\b(?:resume|cv|curriculum vitae)\b/i.test(attachment.label)
  ).length;
}

export function isEmployerResumeAutofillControlLabel(value: string): boolean {
  const label = value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ').trim().replace(/[.!?]+$/, '');
  return RESUME_AUTOFILL_LABEL.test(label);
}

export async function triggerEmployerResumeAutofillForSession(
  applicationId: string,
  runtime: BrowserAutofillRuntime
): Promise<EmployerResumeAutofillResult> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId ||
      (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    return { triggered: false, reason: 'The assisted employer browser is not available.' };
  }
  try { runtime.requireApplicationCapability(applicationId, 'autofill'); }
  catch {
    return { triggered: false, reason: 'Employer autofill permission is disabled.' };
  }
  await runtime.requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    return { triggered: false, reason: 'The employer page is outside the permitted application host.' };
  }

  const selectedResumeInputCount = await session.page.locator('input[type="file"]').evaluateAll((elements) =>
    elements.filter((element) => {
      const input = element as HTMLInputElement;
      if (!input.files?.length) return false;
      const field = input.closest(
        '#application_form .field, #application_form .application-field, ' +
        '[data-automation-id="formField"], [data-testid*="field"], [data-test*="field"], ' +
        '[data-qa*="field"], [data-field], [data-field-id], .application-field, .form-field, .field, .form-group'
      );
      const fieldLabel = field?.querySelector(
        'label, legend, [data-automation-id="label"], [data-testid*="label"], [data-test*="label"], [data-qa*="label"]'
      )?.textContent ?? field?.getAttribute('aria-label') ?? '';
      const labels = [
        input.name, input.id, input.getAttribute('aria-label') ?? '',
        input.getAttribute('data-testid') ?? '', input.getAttribute('data-automation-id') ?? '',
        ...Array.from(input.labels ?? []).map((label) => label.textContent ?? ''),
        fieldLabel
      ].join(' ').replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/[._[\]-]+/g, ' ').replace(/\s+/g, ' ').slice(0, 1200);
      return /\b(?:resume|cv|curriculum vitae)\b/i.test(labels);
    }).length
  );
  const verifiedResumeAttachmentCount = countVerifiedEmployerResumeAttachments(session.verifiedAttachments ?? []);
  if (verifiedResumeAttachmentCount !== 1 || selectedResumeInputCount > 1) {
    recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'employer native resume autofill skipped without one verified resume attachment', {
      provider: session.details.provider,
      selectedResumeInputCount,
      verifiedResumeAttachmentCount
    }, 'warn');
    return {
      triggered: false,
      reason: verifiedResumeAttachmentCount > 1 || selectedResumeInputCount > 1
        ? 'More than one resume attachment or resume input is present; Maxer did not choose one.'
        : 'Maxer has not verified a resume attachment in the employer form yet.'
    };
  }

  const selector = 'button[type="button"], input[type="button"], [role="button"]';
  const candidates = await session.page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLElement | HTMLInputElement;
      const style = getComputedStyle(control);
      if (control.getClientRects().length === 0 || style.visibility === 'hidden' ||
          style.display === 'none' || control.getAttribute('aria-hidden') === 'true' ||
          control.getAttribute('aria-disabled') === 'true' ||
          (control instanceof HTMLButtonElement && (control.disabled || control.type !== 'button')) ||
          (control instanceof HTMLInputElement && control.disabled)) return [];
      const label = control instanceof HTMLInputElement
        ? control.value
        : [control.innerText, control.getAttribute('aria-label'), control.getAttribute('title')]
            .filter(Boolean).join(' ');
      return [{ index, label: label.replace(/\s+/g, ' ').trim() }];
    })
  );
  const matches = candidates.filter((candidate) => isEmployerResumeAutofillControlLabel(candidate.label));
  if (matches.length !== 1) {
    const reason = matches.length
      ? 'More than one native resume-autofill action was found; none was clicked.'
      : 'The employer does not expose a supported native resume-autofill action.';
    recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'employer native resume autofill unavailable', {
      provider: session.details.provider,
      selectedResumeInputCount,
      candidateCount: matches.length
    }, 'info');
    return { triggered: false, reason };
  }

  const matchedControl = matches[0];
  if (!matchedControl) return { triggered: false, reason: 'The employer resume-autofill action could not be safely identified.' };
  await session.page.locator(selector).nth(matchedControl.index).click({ timeout: 2000 });
  session.questionCache = null;
  await new Promise((resolve) => setTimeout(resolve, 500));
  recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'employer native resume autofill triggered', {
    provider: session.details.provider,
    selectedResumeInputCount,
    candidateCount: matches.length
  });
  return { triggered: true, reason: 'The employer native resume-autofill action ran before Maxer profile autofill.' };
}

export interface BrowserAutofillResult {
  filledCount: number;
  fields: ConfirmedProfileField[];
  verifiedFields: string[];
  skipped: Array<{ field: string; reason: string }>;
  evidence: BrowserFieldEvidenceRecord[];
}


export async function autofillConfirmedProfileForSession(
  applicationId: string,
  runtime: BrowserAutofillRuntime,
  repairFields: readonly ConfirmedProfileField[] = []
): Promise<BrowserAutofillResult> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before autofilling.', 409);
  }
  try { runtime.requireApplicationCapability(applicationId, 'autofill'); }
  catch (error) { throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Autofill is not permitted.', 403); }
  await runtime.requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Autofill was stopped.', 409);
  }

  const profile = getConfirmedResumeProfile();
  if (!profile) {
    throw new BrowserAssistanceError('Confirm your resume profile before using autofill.', 409);
  }

  const debugEnabled = runtime.isBrowserDebugEnabled();
  const mappingConfig = runtime.getMappingConfig(applicationId);
  const baseSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const selector = [...new Set([baseSelector, ...mappingConfig.landingPage.applicationFormSelectors])].join(', ');
  const currentPageUrl = new URL(await session.page.url());
  const pageUrl = currentPageUrl.origin + currentPageUrl.pathname;
  const greenhouseSchema = await loadGreenhouseApplicationSchema(session.page, session.details.provider);
  session.questionCache = null;
  const rawControls = await session.page.locator(selector).evaluateAll((elements) =>
    elements.map((element, index) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const uid = 'maxer-control-' + index;
      control.setAttribute('data-maxer-uid', uid);
      const labelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const describedBy = (control.getAttribute('aria-describedby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const rawRole = control.getAttribute('role') ?? '';
      const locationAutocomplete = [control.getAttribute('name'), control.id, control.getAttribute('data-automation-id'),
        control.getAttribute('data-testid'), control.getAttribute('aria-label'), control.getAttribute('placeholder')]
        .some((value) => Boolean(value && /^(?:location(?:[._-]label)?|locationlabel)$/i.test(value.trim())));
      const phoneCountryAutocomplete = control instanceof HTMLInputElement && control.type === 'text' &&
        /\bcountry\b/i.test([control.getAttribute('name'), control.id, labelledBy].filter(Boolean).join(' ')) &&
        /\bphone\b/i.test(groupLabel ?? '');
      const hasComboboxSignals = control instanceof HTMLInputElement && control.type === 'text' && (
        Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
        ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
        locationAutocomplete || phoneCountryAutocomplete ||
        Boolean(control.closest('[class*="select__container"], [class*="select__control"], [class*="select__input"], [data-testid*="select"], [data-automation-id*="select"]'))
      );
      const role = rawRole === 'combobox' || (!rawRole && hasComboboxSignals) ? 'combobox' : rawRole;
      const comboboxContainer = role === 'combobox'
        ? control.closest('[class*="select__container"], [class*="select__control"], [data-testid*="select"], [data-automation-id*="select"]')
        : null;
      const selectedLabels = Array.from(comboboxContainer?.querySelectorAll(
        '[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]'
      ) ?? []).map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
      const selectedHiddenValues = Array.from(comboboxContainer?.querySelectorAll(
        'input[type="hidden"], input[aria-hidden="true"]'
      ) ?? []).map((item) => (item as HTMLInputElement).value.trim()).filter(Boolean);
      const verifiedInputValue = control instanceof HTMLInputElement &&
        control.getAttribute('data-maxer-option-selection-verified') === 'true' ? control.value.trim() : '';
      const selectedValue = role === 'combobox' || verifiedInputValue
        ? selectedLabels.join(', ') || selectedHiddenValues.join(', ') || control.getAttribute('aria-valuetext')?.trim() || verifiedInputValue
        : '';
        const host = location.hostname.toLowerCase();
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
        const containerSelector = [
          providerContainerSelector,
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
        ].filter(Boolean).join(', ');
        const container = control.closest(containerSelector);
      const containerControls = container
        ? Array.from(container.querySelectorAll('input:not([type="hidden"]), textarea, select')).filter((item) =>
            item.getClientRects().length > 0 &&
            getComputedStyle(item).visibility !== 'hidden' &&
            getComputedStyle(item).display !== 'none' &&
            item.getAttribute('aria-hidden') !== 'true' && !item.closest('[aria-hidden="true"]'))
        : [];
      const associatedLabel = control.id
        ? Array.from(document.querySelectorAll('label')).find((label) => label.htmlFor === control.id)?.textContent ?? ''
        : '';
      const providerLabelSelector = host.endsWith('.lever.co')
        ? '.application-field__label, .application-question__label'
        : host.endsWith('.icims.com')
          ? '.iCIMS_JobAppFormFieldLabel, .iCIMS_JobApplication_FormFieldLabel'
          : '[data-automation-id="prompt"], [data-testid*="label"], [data-test*="label"], [data-qa*="label"]';
      const containerLabel = container?.querySelector(
        providerLabelSelector + ', label, legend, [data-automation-id="label"]'
      )?.textContent ?? '';
      const containerDescription = container?.querySelector(
        '[data-automation-id="hint"], [data-automation-id="helpText"], [data-testid*="description"], [data-test*="description"], [data-qa*="description"], .application-field__description, .application-question__description, .help-text, .field-hint'
      )?.textContent ?? '';
      const ariaDescription = control.getAttribute('aria-description') ?? '';
      const fieldMetadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      const fieldLabel = [
        ...Array.from(control.labels ?? []).map((label) => label.textContent ?? ''),
        associatedLabel,
        labelledBy,
        containerControls.length === 1 ? containerLabel : ''
      ].filter(Boolean).join(' ');
      const fieldDescription = [
        describedBy,
        ariaDescription,
        containerControls.length === 1 ? containerDescription : ''
      ].filter(Boolean).join(' ');
      return {
        index,
        uid,
        maxLength: control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ? control.maxLength : -1,
        tagName: control.tagName.toLowerCase(),
        type: control instanceof HTMLInputElement ? control.type.toLowerCase() : control.tagName.toLowerCase(),
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        inputMode: control.getAttribute('inputmode') ?? '',
        role,
        groupLabel: fieldMetadata?.groupLabel || groupLabel,
        groupName: control.getAttribute('name') ?? control.id,
        selectedValue,
        label: fieldMetadata?.label || [...new Set([
          fieldLabel.replace(/\s+/g, ' ').trim(),
          groupLabel.replace(/\s+/g, ' ').trim()
        ].filter(Boolean))].join(' '),
        description: fieldDescription.replace(/\s+/g, ' ').trim(),
        ariaLabel: control.getAttribute('aria-label') ?? labelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        title: control.getAttribute('title') ?? '',
        dataTestId: control.getAttribute('data-testid') ?? container?.getAttribute('data-testid') ?? '',
        dataAutomationId: control.getAttribute('data-automation-id') ?? container?.getAttribute('data-automation-id') ?? '',
        dataTest: control.getAttribute('data-test') ?? container?.getAttribute('data-test') ?? '',
        dataQa: control.getAttribute('data-qa') ?? container?.getAttribute('data-qa') ?? '',
        dataFieldId: control.getAttribute('data-field-id') ?? container?.getAttribute('data-field-id') ?? '',
        ariaLabelledBy: control.getAttribute('aria-labelledby') ?? '',
        dataIntlTelInputId: control.getAttribute('data-intl-tel-input-id') ?? '',
        value: control.value,
        isInternationalPhoneCountrySearch: control instanceof HTMLInputElement &&
          control.type === 'text' &&
          Boolean(control.closest('.iti__country-list, .iti__dropdown-content, .iti__search-input')),
        checked: control instanceof HTMLInputElement ? control.checked : false,
        multiple: control instanceof HTMLSelectElement ? control.multiple :
          role === 'combobox' && control.getAttribute('aria-multiselectable') === 'true',
        visible: control.getClientRects().length > 0 &&
          getComputedStyle(control).visibility !== 'hidden' &&
          getComputedStyle(control).display !== 'none' &&
          control.getAttribute('aria-hidden') !== 'true' && !control.closest('[aria-hidden="true"]'),
        required: fieldMetadata?.required || control.required || control.getAttribute('aria-required') === 'true' ||
          container?.getAttribute('aria-required') === 'true' ||
          Boolean(container?.querySelector('[data-automation-id="requiredIndicator"], [data-testid*="required"], [data-test*="required"], [data-qa*="required"], .required-indicator, .field-required')),
        valid: control.checkValidity(),
        disabled: control.disabled,
        readOnly: control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ? control.readOnly : false
      };
    })
  );

  const controls = await Promise.all(rawControls.filter((control) => !control.isInternationalPhoneCountrySearch).map(async (control) => {
    let valid = control.valid;
    try {
      const locator = session.page.locator('[data-maxer-uid="' + control.uid + '"]');
      if (await locator.count() === 1) {
        valid = (await locator.evaluate(readBrowserControlValidity)).valid;
      }
    } catch {
      valid = false;
    }
    return {
      ...control,
      valid,
      label: cleanBrowserLabel(control.label),
      groupLabel: cleanBrowserLabel(control.groupLabel),
      ariaLabel: cleanBrowserLabel(control.ariaLabel),
      placeholder: cleanBrowserLabel(control.placeholder)
    };
  }));
  for (const control of controls) {
    if (control.tagName.toLowerCase() === 'input' && control.type.toLowerCase() === 'text' &&
        (isConfirmedLocationAutocompleteControl(control) ||
          isConfirmedPhoneCountryControl({ ...control, role: 'combobox' }))) {
      control.role = 'combobox';
    }
  }
  const profileFieldForControl = (control: BrowserFormField): ApplicationProfileField | null => {
    if (isExplicitManualEmploymentQuestion(control)) return null;
    const configured = resolveConfiguredProfileField(
      control as unknown as Readonly<Record<string, unknown>>,
      mappingConfig,
      fieldSignal(control)
    );
    if (configured) return configured;
    if (isCurrentEmploymentCheckbox(control)) return 'experienceCurrent';
    const classified = classifyConfirmedProfileField(control);
    return classified && APPLICATION_PROFILE_FIELDS.includes(classified as ApplicationProfileField)
      ? classified as ApplicationProfileField
      : null;
  };
  const modelFields = controls.map((control) => {
    const schemaMatches = greenhouseSchema?.fields.filter((field) =>
      field.name === control.name || field.name === control.id
    ) ?? [];
    const exactSchemaName = schemaMatches.length === 1 ? schemaMatches[0]?.name : undefined;
    const signals = buildBrowserFieldIdentitySignals(control, exactSchemaName);
    const profileField = profileFieldForControl(control);
    const explicitlyApprovedRepair = Boolean(profileField && (
      repairFields.includes(profileField) ||
      (profileField === 'phone' && repairFields.includes('phoneCountry'))
    ));
    const controlValue = control.type === 'checkbox' || control.type === 'radio'
      ? control.checked ? 'checked' : ''
      : control.role === 'combobox' ? control.selectedValue ?? '' : control.value ?? '';
    const state = control.disabled ? 'disabled' as const
      : control.readOnly ? 'readonly' as const
      : controlValue.trim() ? (control.valid ? 'populated' as const : explicitlyApprovedRepair ? 'blank' as const : 'invalid' as const)
      : 'blank' as const;
    return {
      id: control.uid,
      label: cleanBrowserLabel(control.label || control.ariaLabel || control.placeholder || '').slice(0, 160),
      tagName: control.tagName as 'input' | 'textarea' | 'select',
      type: control.type,
      role: control.role ?? '',
      widget: classifyApplicationFormWidget(control),
      classification: profileField,
      required: control.required,
      state,
      confidence: scoreBrowserFieldIdentitySignals(signals),
      evidence: signals,
      optionCount: 0,
      maxLength: control.maxLength
    };
  });
  const formModel = buildApplicationFormModel({
    version: 1,
    provider: session.details.provider,
    pageUrl,
    scannedAt: new Date().toISOString(),
    mutationVersion: null,
    fields: modelFields
  });
  const fillPlan = buildApplicationFillPlan(formModel, controls.flatMap((control) => {
    const profileField = profileFieldForControl(control);
    if (!profileField) return [];
    const schemaMatches = greenhouseSchema?.fields.filter((field) =>
      field.name === control.name || field.name === control.id
    ) ?? [];
    const exactSchemaName = schemaMatches.length === 1 ? schemaMatches[0]!.name : undefined;
    const evidence = buildBrowserFieldIdentitySignals(control, exactSchemaName);
    const configuredMapping = mappingConfig.fieldMappings.some((mapping) => {
      const value = (control as unknown as Record<string, unknown>)[mapping.attribute];
      return typeof value === 'string' && value.trim().toLowerCase() === mapping.value.toLowerCase();
    });
    return [{
      fieldId: control.uid,
      profileField,
      valueSource: 'confirmed_profile' as const,
      mappingRule: configuredMapping ? 'reviewed_mapping' as const : 'profile_field' as const,
      evidence
    }];
  }));
  session.formModelSnapshot = formModel;
  session.fillPlanSnapshot = fillPlan;
  const fillActions = new Map(fillPlan.actions.map((action) => [action.fieldId, action]));
  recordBrowserDebug(debugEnabled, 'browser', 'validated application FormModel and FillPlan', {
    provider: session.details.provider,
    modelFieldCount: formModel.fields.length,
    plannedActionCount: fillPlan.actions.length,
    blockerCount: fillPlan.blockers.length
  });
  const fields = new Set<ConfirmedProfileField>();
  const verifiedFields = new Set<string>();
  const skipped: Array<{ field: string; reason: string }> = [];
  let filledCount = 0;
  recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile controls scanned', {
    provider: session.details.provider,
    controlCount: controls.length,
    visibleControlCount: controls.filter((control) => control.visible).length
  });
  for (const control of controls) {
    const schemaMatches = greenhouseSchema?.fields.filter((field) =>
      field.name === control.name || field.name === control.id
    ) ?? [];
    if ((schemaMatches[0]?.options.length ?? 0) > 0 &&
        schemaMatches.length === 1 &&
        control.tagName.toLowerCase() === 'input' && control.type.toLowerCase() === 'text') {
      control.role = 'combobox';
    }
  }
  const orderedControls = controls.toSorted((left, right) =>
    Number(right.role === 'combobox') - Number(left.role === 'combobox')
  );
  for (const control of orderedControls) {
    if (!control.visible || control.disabled || control.readOnly) continue;
    const field = profileFieldForControl(control);
    if (!field) continue;
    const fillAction = fillActions.get(control.uid);
    if (!fillAction) {
      const modelField = formModel.fields.find((candidate) => candidate.id === control.uid);
      if (control.required && modelField?.state === 'blank') {
        skipped.push({ field: cleanBrowserLabel(control.label || control.ariaLabel || field), reason: 'The field did not pass the validated FillPlan confidence threshold and was left unchanged.' });
      }
      continue;
    }
    if (field === 'experienceCurrent') {
      const currentEntries = buildStructuredResumeEntries(profile).filter((entry) =>
        entry.section === 'experience' && entry.entryType === 'experience' && /^(?:present|current|now)$/i.test(entry.endDate ?? '')
      );
      const checkboxLabel = cleanBrowserLabel(control.label || control.ariaLabel || 'Currently employed').slice(0, 120);
      if (currentEntries.length !== 1) {
        if (control.required) skipped.push({
          field: checkboxLabel,
          reason: currentEntries.length > 1
            ? 'More than one current work-history entry exists. Select the matching employer record manually.'
            : 'No explicitly current work-history entry exists in the confirmed profile. This checkbox was left unchanged.'
        });
        continue;
      }
      const checkboxSignals = buildBrowserFieldIdentitySignals(control);
      const checkboxFieldId = 'field-' + createHash('sha256').update(JSON.stringify([
        applicationId, session.details.provider, control.name, control.id, field, checkboxLabel
      ])).digest('hex').slice(0, 20);
      if (!mayWriteBrowserField({
        fieldId: checkboxFieldId,
        signals: checkboxSignals,
        valueSource: 'confirmed_profile',
        mappingRule: fillAction.mappingRule
      })) continue;
      if (control.checked) continue;
      try {
        const checkbox = session.page.locator('[data-maxer-uid="' + control.uid + '"]');
        if (await checkbox.count() !== 1 || await checkbox.isDisabled()) continue;
        await checkbox.click({ timeout: 2500 });
        const checked = await checkbox.evaluate((element) => (element as HTMLInputElement).checked);
        const record = createBrowserFieldEvidenceRecord({
          fieldId: checkboxFieldId,
          label: checkboxLabel,
          pageUrl,
          signals: checkboxSignals,
          valueSource: 'confirmed_profile',
          mappingRule: fillAction.mappingRule,
          verifyResult: checked ? 'passed' : 'failed',
          verificationReason: checked ? 'current_employment_checkbox_checked' : 'current_employment_checkbox_not_checked',
          recordedAt: new Date().toISOString()
        });
        session.evidenceLedger = [...session.evidenceLedger.filter((entry) => entry.fieldId !== checkboxFieldId), record].slice(-150);
        if (checked) {
          fields.add(field);
          verifiedFields.add('Currently employed');
          filledCount += 1;
        } else if (control.required) {
          skipped.push({ field: checkboxLabel, reason: 'The employer checkbox did not retain the confirmed current-employment state.' });
        }
      } catch {
        if (control.required) skipped.push({ field: checkboxLabel, reason: 'The employer checkbox could not be verified. Select it manually.' });
      }
      continue;
    }
    const fieldLabel = cleanBrowserLabel(control.label || control.ariaLabel || control.placeholder || field).slice(0, 120);
    const schemaMatches = greenhouseSchema?.fields.filter((schemaField) =>
      schemaField.name === control.name || schemaField.name === control.id
    ) ?? [];
    const schemaMatch = schemaMatches[0];
    const exactSchemaField = schemaMatches.length === 1 && schemaMatch && controls.filter((candidate) =>
      candidate.name === schemaMatch.name || candidate.id === schemaMatch.name
    ).length === 1 ? schemaMatch : undefined;
    const identitySignals = buildBrowserFieldIdentitySignals(control, exactSchemaField?.name);
    const fieldId = 'field-' + createHash('sha256').update(JSON.stringify([
      applicationId, session.details.provider, exactSchemaField?.name ?? '', control.name, control.id, field, fieldLabel
    ])).digest('hex').slice(0, 20);
    if (!mayWriteBrowserField({
      fieldId,
      signals: identitySignals,
      valueSource: 'confirmed_profile',
      mappingRule: 'profile_field'
    })) {
      recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile field identity insufficient; abstaining', {
        fieldType: field,
        hasSchemaIdentity: identitySignals.some((signal) => signal.kind === 'ats_schema'),
        signalCount: identitySignals.length
      }, 'warn');
      if (control.required) skipped.push({
        field: fieldLabel,
        reason: 'Maxer could not establish this field identity from an exact ATS schema ID or two independent signals. The field was left unchanged.'
      });
      continue;
    }
    let attemptedWrite = false;
    let operationStage = 'resolve_live_control';
    let evidenceMappingRule: BrowserFieldMappingRule = fillAction.mappingRule;
    const recordEvidence = (verifyResult: 'passed' | 'failed', verificationReason: string) => {
      const record = createBrowserFieldEvidenceRecord({
        fieldId,
        label: fieldLabel,
        pageUrl,
        signals: identitySignals,
        valueSource: 'confirmed_profile',
        mappingRule: evidenceMappingRule,
        verifyResult,
        verificationReason,
        recordedAt: new Date().toISOString()
      });
      session.evidenceLedger = [
        ...session.evidenceLedger.filter((entry) => entry.fieldId !== fieldId),
        record
      ].slice(-150);
    };
    const existingValue = control.role === 'combobox'
      ? control.selectedValue?.trim() ?? ''
      : control.value.trim();
    recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile field candidate classified', {
      fieldType: field,
      controlType: control.type,
      widget: control.role === 'combobox' ? 'combobox' : control.dataIntlTelInputId ? 'international-phone' : 'native',
      required: control.required,
      alreadyPopulated: Boolean(existingValue)
    });
    const hasGeneratedPhoneDialCode = field === 'phone' && Boolean(control.dataIntlTelInputId) && /^\+\d{1,3}$/.test(existingValue);
    const repairAllowed = repairFields.includes(field) ||
      (field === 'phone' && repairFields.includes('phoneCountry'));
    if (existingValue && !hasGeneratedPhoneDialCode &&
        !isConfirmedProfileRepairAllowed(field, repairFields, control.valid)) {
      if (control.required && !control.valid) {
        skipped.push({ field: fieldLabel, reason: 'The employer field already contains an invalid value. Confirm a corrected value in the required-questions dialog before Maxer replaces it.' });
      }
      continue;
    }
    if (field === 'country' && !isConfirmedCurrentResidenceCountry(control) && !isConfirmedPhoneCountryControl(control)) {
      if (control.required) skipped.push({ field: fieldLabel, reason: 'This country field does not clearly identify current residence. Maxer will not assume it is your residence country.' });
      continue;
    }
    const rawValue = field === 'phoneCountry'
      ? resolveConfirmedPhoneCountryPreference(profile.phoneCountry ?? '', profile.phone ?? '', profile.country ?? '')
      : confirmedProfileFieldValueForControl(field, control, profile, controls);
    let value = formatProfileDateForControl(field, rawValue, control.type, control.label ?? '', control.placeholder ?? '');
    const phoneExtension = field === 'phone' ? parsePhoneExtension(rawValue) : '';
    const hasVisiblePhoneExtensionField = controls.some((candidate) =>
      candidate.visible && classifyConfirmedProfileField(candidate) === 'phoneExtension'
    );
    if (field === 'phone' && phoneExtension &&
        (phoneExtension.length > 10 || !hasVisiblePhoneExtensionField) &&
        (control.type.toLowerCase() === 'tel' || Boolean(control.dataIntlTelInputId))) {
      if (control.required) skipped.push({
        field: fieldLabel,
        reason: phoneExtension.length > 10
          ? 'The confirmed phone extension exceeds the supported length. Enter the phone number and extension manually.'
          : 'The confirmed phone number includes an extension, but this form has no separate visible extension field. Enter the full number manually.'
      });
      continue;
    }
    if (!value) {
      if (control.required) {
        const ongoingEndDate = (field === 'experienceEndDate' || field === 'educationEndDate') &&
          /^(?:present|current|ongoing|now)$/i.test(rawValue.trim());
        skipped.push({
          field: fieldLabel,
          reason: ongoingEndDate
            ? 'This profile record is ongoing. Mark the employer’s currently-employed checkbox or leave the end date blank manually.'
            : rawValue.trim()
              ? 'The confirmed profile date does not match this employer control’s format. Enter it manually.'
              : 'No confirmed value for this field exists in your local profile.'
        });
      }
      continue;
    }

    try {
      let currentMaxLength = control.maxLength;
      const stampedLocator = session.page.locator('[data-maxer-uid="' + control.uid + '"]');
      const stampedCount = await stampedLocator.count();
      let locator: BrowserLocator;
      if (stampedCount === 1) {
        locator = stampedLocator.first();
      } else {
        const currentControls = await session.page.locator(selector).evaluateAll((elements) =>
          elements.map((element, index) => {
            const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
            const container = control.closest(
              '[data-automation-id="formField"], [data-testid*="field"], [data-testid*="question"], [data-test*="field"], [data-test*="question"], [data-qa*="field"], [data-qa*="question"], [data-field], [data-field-id], .field, .form-field, .form-group, .application-field, .application-question, .iCIMS_JobAppFormField, .iCIMS_JobApplication_FormField'
            );
            const containerLabel = container?.querySelector(
              '[data-automation-id="prompt"], [data-automation-id="label"], [data-testid*="label"], [data-test*="label"], [data-qa*="label"], .application-field__label, .application-question__label, .iCIMS_JobAppFormFieldLabel, label, legend'
            )?.textContent ?? '';
            return {
              index,
              tagName: control.tagName.toLowerCase(),
              type: control instanceof HTMLInputElement ? control.type.toLowerCase() : control.tagName.toLowerCase(),
              name: control.getAttribute('name') ?? '',
              id: control.id,
              maxLength: control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ? control.maxLength : -1,
              autocomplete: control.getAttribute('autocomplete') ?? '',
              inputMode: control.getAttribute('inputmode') ?? '',
              role: (() => {
                const rawRole = control.getAttribute('role') ?? '';
                const hasComboboxSignals = control instanceof HTMLInputElement && control.type === 'text' && (
                  Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
                  ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
                  Boolean(control.closest('[class*="select__container"], [class*="select__control"], [class*="select__input"], [data-testid*="select"], [data-automation-id*="select"]'))
                );
                return rawRole === 'combobox' || (!rawRole && hasComboboxSignals) ? 'combobox' : rawRole;
              })(),
              visible: control.getClientRects().length > 0 &&
                getComputedStyle(control).visibility !== 'hidden' &&
                getComputedStyle(control).display !== 'none' &&
                control.getAttribute('aria-hidden') !== 'true' && !control.closest('[aria-hidden="true"]'),
              dataTestId: control.getAttribute('data-testid') ?? container?.getAttribute('data-testid') ?? '',
              dataAutomationId: control.getAttribute('data-automation-id') ?? container?.getAttribute('data-automation-id') ?? '',
              dataTest: control.getAttribute('data-test') ?? container?.getAttribute('data-test') ?? '',
              dataQa: control.getAttribute('data-qa') ?? container?.getAttribute('data-qa') ?? '',
              dataFieldId: control.getAttribute('data-field-id') ?? container?.getAttribute('data-field-id') ?? '',
              ariaLabelledBy: control.getAttribute('aria-labelledby') ?? '',
              ariaLabel: control.getAttribute('aria-label') ?? (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
                .map((id) => document.getElementById(id)?.textContent ?? '').join(' '),
              placeholder: control.getAttribute('placeholder') ?? '',
              label: [
                Array.from(control.labels ?? []).map((label) => label.textContent ?? '').join(' '),
                (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
                  .map((id) => document.getElementById(id)?.textContent ?? '').join(' '),
                containerLabel
              ].filter(Boolean).join(' '),
              description: [
                (control.getAttribute('aria-describedby') ?? '').split(/\s+/)
                  .map((id) => document.getElementById(id)?.textContent ?? '').join(' '),
                control.getAttribute('aria-description') ?? '',
                container?.querySelector(
                  '[data-automation-id="hint"], [data-automation-id="helpText"], [data-testid*="description"], [data-test*="description"], [data-qa*="description"], .application-field__description, .application-question__description, .help-text, .field-hint'
                )?.textContent ?? ''
              ].filter(Boolean).join(' ')
            };
          })
        );
        for (const candidate of currentControls) {
          const candidateSchema = greenhouseSchema?.fields.filter((field) =>
            field.name === candidate.name || field.name === candidate.id
          ) ?? [];
          if ((candidateSchema[0]?.options.length ?? 0) > 0 && candidateSchema.length === 1 &&
              candidate.tagName === 'input' && candidate.type === 'text') {
            candidate.role = 'combobox';
          }
        }
  
        const controlIndex = resolveConfirmedProfileControlIndex(control, currentControls);
        if (controlIndex === null) {
          if (control.required) skipped.push({ field: fieldLabel, reason: 'Maxer could not uniquely match this employer field after the form updated.' });
          continue;
        }
        currentMaxLength = currentControls[controlIndex]?.maxLength ?? control.maxLength;
        locator = session.page.locator(selector).nth(controlIndex);
      }
      if (!(await locator.isVisible()) || !(await locator.isEnabled())) {
        skipped.push({ field: fieldLabel, reason: 'The matching employer field is hidden or disabled.' });
        continue;
      }
      let phoneCountry: { code: string; dialCode: string } | null = null;
      if (field === 'phone' && control.dataIntlTelInputId) {
        operationStage = 'initialize_phone_country';
        phoneCountry = await ensureInternationalPhoneCountry(session.page, locator,
          resolveConfirmedPhoneCountryPreference(profile.phoneCountry ?? '', profile.phone ?? '', profile.country ?? ''),
          repairFields.includes('phoneCountry') || repairFields.includes('phone'));
        recordBrowserDebug(debugEnabled, 'browser', 'international phone country initialized', {
          selected: Boolean(phoneCountry),
          controlType: control.type
        }, phoneCountry ? 'info' : 'warn');
        if (!phoneCountry) {
          skipped.push({ field: fieldLabel, reason: 'The phone control has no selected dialing country, and the confirmed profile country did not uniquely match its country list.' });
          continue;
        }
        const phoneInputSelector = 'input[type="tel"][data-intl-tel-input-id="' + control.dataIntlTelInputId + '"]';
        const refreshedPhoneInput = session.page.locator(phoneInputSelector);
        if (await refreshedPhoneInput.count() !== 1 ||
            !(await refreshedPhoneInput.isVisible()) ||
            !(await refreshedPhoneInput.isEnabled())) {
          skipped.push({ field: fieldLabel, reason: 'The international phone field changed while its country was selected. Maxer could not safely re-identify it.' });
          continue;
        }
        locator = refreshedPhoneInput;
        recordBrowserDebug(debugEnabled, 'browser', 'international phone control re-resolved after country selection', {
          controlType: control.type
        });
      }
      const normalizedValue = confirmedProfileValueForMaxLength(field, value, currentMaxLength);
      const usedKnownPostalFormat = normalizedValue !== value;
      value = normalizedValue;
      if (!browserTextValueFitsMaxLength(value, currentMaxLength)) {
        skipped.push({ field: fieldLabel, reason: 'The confirmed profile value exceeds the employer field character limit. Maxer did not truncate it.' });
        continue;
      }
      const fillStartedAt = Date.now();
      recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile field fill started', {
        fieldType: field,
        controlType: control.type,
        widget: control.role === 'combobox' ? 'combobox' : control.dataIntlTelInputId ? 'international-phone' : control.tagName,
        required: control.required
      });
      operationStage = 'read_current_value';
      const currentValue = (await locator.inputValue()).trim();
      const currentPhoneDialCode = field === 'phone' && Boolean(control.dataIntlTelInputId) && /^\+\d{1,3}$/.test(currentValue);
      const hasCurrentValue = control.role === 'combobox'
        ? Boolean(control.selectedValue?.trim())
        : Boolean(currentValue && !currentPhoneDialCode);
      if (hasCurrentValue) {
        if (field === 'phone' && repairFields.includes('phoneCountry') && currentValue && !currentPhoneDialCode) continue;
        const currentValidity = await locator.evaluate(readBrowserControlValidity);
        if (!repairAllowed || currentValidity.valid) continue;
        recordBrowserDebug(debugEnabled, 'browser', 'invalid employer profile value will be replaced after user-confirmed repair', {
          fieldType: field,
          controlType: control.type,
          hasValidationMessage: Boolean(currentValidity.message)
        }, 'warn');
      }
      let retainedValue = '';
      let readbackMatchesSource = false;
      if ((field === 'skillsSummary' || field === 'certificationsSummary') &&
          control.tagName.toLowerCase() === 'select' && control.multiple) {
        const optionState = await locator.evaluate((element) => ({
          selectedCount: (element as HTMLSelectElement).selectedOptions.length,
          options: Array.from((element as HTMLSelectElement).options)
            .filter((option) => !option.disabled && option.value)
            .map((option) => ({ value: option.value, label: option.label || option.textContent || '' }))
        }));
        if (optionState.selectedCount > 0) {
          skipped.push({ field: fieldLabel, reason: 'The employer multi-select already contains choices. Maxer did not change them.' });
          continue;
        }
        const requested = profileCollectionValues(field, profile);
        const matches = requested.map((item) => optionState.options.filter((option) =>
          confirmedProfileOptionMatches(field, item, option.label, option.value)
        ));
        if (!requested.length || matches.some((items) => items.length !== 1)) {
          if (control.required) skipped.push({
            field: fieldLabel,
            reason: 'Maxer could not match every skill or certification to exactly one employer option. The field was left unchanged.'
          });
          continue;
        }
        const selectedOptions = matches.map((items) => items[0]);
        if (selectedOptions.some((option) => !option)) {
          if (control.required) skipped.push({
            field: fieldLabel,
            reason: 'Maxer could not safely identify every selected employer option. The field was left unchanged.'
          });
          continue;
        }
        const availableOptions = selectedOptions.filter((option): option is NonNullable<typeof option> => Boolean(option));
        const selectedValues = availableOptions.map((option) => option.value);
        attemptedWrite = true;
        evidenceMappingRule = availableOptions.every((option, index) =>
          [option.label, option.value].some((candidate) =>
            normalizeApplicationAnswerOption(candidate) === normalizeApplicationAnswerOption(requested[index] ?? '')
          )
        ) ? 'exact_option' : 'closed_alias';
        await locator.selectOption(selectedValues, { timeout: 2500 });
        const selected = await locator.evaluate((element) =>
          Array.from((element as HTMLSelectElement).selectedOptions).map((option) => option.label || option.textContent || '')
        );
        const expected = availableOptions.map((option) => normalizeApplicationAnswerOption(option.label));
        readbackMatchesSource = selected.length === expected.length &&
          expected.every((item) => selected.map(normalizeApplicationAnswerOption).includes(item));
        retainedValue = selected.join(', ');
      } else if (control.role === 'combobox') {
        operationStage = 'select_combobox_option';
        attemptedWrite = true;
        const selection = await selectBrowserComboboxOption(session.page, locator, fieldLabel, value, field, profile, control, repairAllowed);
        if (field === 'phoneCountry' || (field === 'country' && isConfirmedPhoneCountryControl(control))) {
          recordBrowserDebug(debugEnabled, 'browser', 'phone country combobox selection completed', {
            stage: selection.stage,
            optionCount: selection.optionCount,
            selected: Boolean(selection.selected)
          }, selection.stage === 'ok' ? 'info' : 'warn');
        }
        retainedValue = selection.selected;
        if (selection.stage === 'ok' && retainedValue) {
          evidenceMappingRule = normalizeApplicationAnswerOption(value) === normalizeApplicationAnswerOption(retainedValue)
            ? 'exact_option'
            : 'closed_alias';
          readbackMatchesSource = true;
        }
        if (selection.stage !== 'ok' || !retainedValue) {
          recordEvidence('failed', 'option_not_uniquely_selected');
          skipped.push({ field: fieldLabel, reason: selection.reason ?? 'The employer dropdown did not retain the confirmed profile selection.' });
          continue;
        }
      } else if (control.tagName.toLowerCase() === 'select') {
        operationStage = 'select_native_option';
        const options = await locator.evaluate((element) => Array.from((element as HTMLSelectElement).options).map((option) => ({
          value: option.value,
          label: option.label || option.textContent || ''
        })));
        const optionMatchValue = value;
        const matches = options.filter((option) =>
          applicationAnswerMatchesOption(fieldLabel, optionMatchValue, option.label ?? '', option.value ?? '') ||
          confirmedProfileOptionMatches(field, optionMatchValue, option.label ?? '', option.value ?? '', control)
        );
        const matchedOption = matches[0];
        if (matches.length !== 1 || !matchedOption) {
          if (control.required) skipped.push({ field: fieldLabel, reason: 'Your confirmed profile country does not uniquely match an available employer option.' });
          continue;
        }
        attemptedWrite = true;
        await locator.selectOption(matchedOption.value, { timeout: 2500 });
        retainedValue = (await locator.inputValue()).trim();
        const selectedLabel = await locator.evaluate((element) =>
          (element as HTMLSelectElement).selectedOptions[0]?.label ?? ''
        );
        evidenceMappingRule = normalizeApplicationAnswerOption(value) === normalizeApplicationAnswerOption(selectedLabel)
          ? 'exact_option'
          : 'closed_alias';
        readbackMatchesSource = applicationAnswerMatchesOption(fieldLabel, value, selectedLabel, retainedValue) ||
          confirmedProfileOptionMatches(field, value, selectedLabel, retainedValue, control);
      } else {
        operationStage = 'fill_text';
        const phoneNationalValue = field === 'phone' && phoneCountry
          ? phoneWidgetNationalValue(value, phoneCountry.dialCode)
          : null;
        if (field === 'phone' && phoneCountry && !phoneNationalValue) {
          skipped.push({ field: fieldLabel, reason: 'The international profile number does not match the selected country code or falls outside the supported E.164 length. Maxer left the phone field unchanged.' });
          continue;
        }
        const fillValue = field === 'phone' && phoneCountry
          ? phoneNationalValue!
          : field === 'phone' && control.type.toLowerCase() === 'number'
            ? value.replace(/\D/g, '')
            : control.type.toLowerCase() === 'tel'
              ? phoneNumberWithoutExtension(value).replace(/[^\d+]/g, '')
              : value;
        attemptedWrite = true;
        await locator.fill(fillValue, currentPhoneDialCode
          ? { timeout: 2500, expectedCurrentValue: currentValue }
          : { timeout: 2500 });
        retainedValue = (await locator.inputValue()).trim();
        readbackMatchesSource = confirmedProfileReadbackMatches(field, fillValue, retainedValue);
        if (!retainedValue && control.type.toLowerCase() === 'tel') {
          const digitsOnly = value.replace(/\D/g, '');
          if (digitsOnly) {
            await locator.fill(digitsOnly, { timeout: 2500 });
            retainedValue = (await locator.inputValue()).trim();
            readbackMatchesSource = confirmedProfileReadbackMatches(field, digitsOnly, retainedValue);
          }
        }
      }
      operationStage = 'verify_readback';
      if (usedKnownPostalFormat && field === 'postalCode') evidenceMappingRule = 'closed_alias';
      if (!retainedValue || !readbackMatchesSource) {
        recordEvidence('failed', retainedValue ? 'dom_value_mismatch' : 'dom_value_not_retained');
        recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile field readback empty or mismatched', {
          fieldType: field,
          controlType: control.type,
          elapsedMs: Date.now() - fillStartedAt
        }, 'warn');
        skipped.push({ field: fieldLabel, reason: 'The employer form did not retain the profile value after its update. Enter the value in the Maxer question panel.' });
        continue;
      }
      recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile field readback retained', {
        fieldType: field,
        controlType: control.type,
        elapsedMs: Date.now() - fillStartedAt
      });
      operationStage = 'blur_and_validate';
      await locator.evaluate((element) => (element as HTMLElement).blur());
      let validityDeadline = Date.now() + 1800;
      let validity = await locator.evaluate(readBrowserControlValidity);
      while (!validity.valid && Date.now() < validityDeadline) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        validity = await locator.evaluate(readBrowserControlValidity);
      }
      if (!validity.valid && field === 'phone' && control.dataIntlTelInputId && validity.intlTelInputValid === false) {
        const nationalDigits = retainedValue.replace(/\D/g, '');
        if (nationalDigits.length >= 7 && nationalDigits.length <= 15 && nationalDigits !== retainedValue) {
          try {
            await locator.fill(nationalDigits, { timeout: 2500, expectedCurrentValue: retainedValue });
            const retryValue = (await locator.inputValue()).trim();
            if (retryValue) {
              retainedValue = retryValue;
              await locator.evaluate((element) => (element as HTMLElement).blur());
              validityDeadline = Date.now() + 1800;
              validity = await locator.evaluate(readBrowserControlValidity);
              while (!validity.valid && Date.now() < validityDeadline) {
                await new Promise((resolve) => setTimeout(resolve, 120));
                validity = await locator.evaluate(readBrowserControlValidity);
              }
              recordBrowserDebug(debugEnabled, 'browser', 'international phone validation retry completed', {
                stage: validity.valid ? 'ok' : 'invalid',
                digitCount: nationalDigits.length,
                intlTelInputValid: validity.intlTelInputValid,
                intlTelInputErrorCode: validity.intlTelInputErrorCode
              }, validity.valid ? 'info' : 'warn');
            }
          } catch (error) {
            recordBrowserDebug(debugEnabled, 'browser', 'international phone validation retry failed', {
              errorType: error instanceof Error ? error.name : 'unknown'
            }, 'warn');
          }
        }
      }
      if (!validity.valid) {
        recordEvidence('failed', 'employer_validation_failed');
        recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'profile field validation failed', {
          fieldType: field,
          invalidAttribute: validity.invalid,
          hiddenRequiredInvalid: validity.hiddenRequiredInvalid,
          hasNativeMessage: Boolean(validity.message),
          nativeValueMissing: validity.nativeFlags.valueMissing,
          nativeTypeMismatch: validity.nativeFlags.typeMismatch,
          nativePatternMismatch: validity.nativeFlags.patternMismatch,
          nativeTooShort: validity.nativeFlags.tooShort,
          nativeTooLong: validity.nativeFlags.tooLong,
          nativeBadInput: validity.nativeFlags.badInput,
          nativeCustomError: validity.nativeFlags.customError,
          intlTelInputValid: validity.intlTelInputValid,
          intlTelInputErrorCode: validity.intlTelInputErrorCode
        }, 'warn');
        skipped.push({
          field: fieldLabel,
          reason: validity.intlTelInputValid === false
            ? 'The international phone widget rejected the number for the selected country' +
              (validity.intlTelInputErrorCode !== null ? ' (validation code ' + validity.intlTelInputErrorCode + ')' : '') +
              '. Check the country selection and phone number format.'
            : validity.message
              ? 'The employer validation rejected this field after blur: ' + validity.message.slice(0, 160)
              : 'The employer still rejects the confirmed profile value after blur. Check the required format.'
        });
        continue;
      }
      recordEvidence('passed', 'dom_readback_and_native_validity');
      filledCount += 1;
      fields.add(field);
      verifiedFields.add(field === 'phoneCountry' || (field === 'country' && isConfirmedPhoneCountryControl(control))
        ? 'Phone country'
        : field === 'country'
          ? 'Country of residence'
          : field.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase()));
      recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile field fill verified', {
        fieldType: field,
        controlType: control.type,
        elapsedMs: Date.now() - fillStartedAt
      });
    } catch (error) {
      if (attemptedWrite) recordEvidence('failed', 'browser_operation_failed');
      recordBrowserDebug(debugEnabled, 'browser', 'confirmed profile field fill threw', {
        fieldType: field,
        controlType: control.type,
        controlRole: control.role ?? '',
        tagName: control.tagName,
        operationStage,
        errorType: error instanceof Error ? error.name : 'unknown',
        errorCode: error instanceof Error && error.message.includes('Refusing to overwrite')
          ? 'refused_overwrite'
          : error instanceof Error && /not an? <input|not an input element/i.test(error.message)
            ? 'not_an_input'
            : error instanceof Error && error.name === 'TimeoutError'
              ? 'locator_timeout'
              : 'unknown'
      }, 'warn');
      const reason = error instanceof Error && error.message.includes('Refusing to overwrite')
        ? 'The employer field changed before Maxer could fill it.'
        : 'The browser rejected the autofill operation (' + (error instanceof Error ? error.name : 'unknown error') + ').';
      if (control.required) skipped.push({ field: fieldLabel, reason });
    }
  }

  const junkieControls = await session.page.locator(JUNKIE_CUSTOM_CONTROL_SELECTOR).evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement) return [];
      const control = element as HTMLElement;
      const rawRole = (control.getAttribute('role') ?? '').toLowerCase();
      const role = rawRole || (control.getAttribute('aria-haspopup') === 'listbox' ? 'combobox' :
        control.hasAttribute('aria-pressed') ? 'switch' : '');
      const contentEditable = control.isContentEditable || control.getAttribute('contenteditable') === 'true' ||
        control.getAttribute('contenteditable') === '';
      if (!contentEditable && ![
        'textbox', 'searchbox', 'combobox', 'listbox', 'radio', 'checkbox', 'menuitemradio',
        'menuitemcheckbox', 'switch', 'spinbutton', 'slider'
      ].includes(role)) return [];
      const style = getComputedStyle(control);
      if (control.getClientRects().length === 0 || style.visibility === 'hidden' ||
          style.display === 'none' || control.getAttribute('aria-hidden') === 'true' ||
          control.closest('[aria-hidden="true"]') || control.getAttribute('aria-disabled') === 'true' ||
          control.getAttribute('aria-readonly') === 'true') return [];
      const treeRoot = control.getRootNode() as Document | ShadowRoot;
      const findById = (id: string) => treeRoot.getElementById(id) ?? document.getElementById(id);
      const textForIds = (value: string | null) => (value ?? '').split(/\s+/)
        .filter(Boolean).map((id) => findById(id)?.textContent ?? '').join(' ');
      const ariaLabelledBy = control.getAttribute('aria-labelledby') ?? '';
      const ariaDescribedBy = control.getAttribute('aria-describedby') ?? '';
      const group = control.closest('fieldset, [role="group"], [role="radiogroup"], [role="menu"], [role="menubar"]');
      const roots = [...new Set([
        ...[control.getAttribute('aria-controls'), control.getAttribute('aria-owns')]
          .filter(Boolean).flatMap((value) => (value ?? '').split(/\s+/))
          .map((id) => findById(id)).filter((item): item is HTMLElement => item instanceof HTMLElement),
        ...(role === 'listbox' ? [control] : [])
      ])];
      const container = control.closest(
        '[data-automation-id="formField"], [data-testid*="field"], [data-testid*="question"], ' +
        '[data-test*="field"], [data-test*="question"], [data-qa*="field"], [data-qa*="question"], ' +
        '[data-field], [data-field-id], .field, .form-field, .form-group, .application-field, .application-question'
      );
      const groupLabel = group?.querySelector('legend')?.textContent?.trim() ||
        group?.getAttribute('aria-label') || textForIds(group?.getAttribute('aria-labelledby') ?? null) ||
        container?.querySelector(
          '[data-automation-id="prompt"], [data-automation-id="label"], [data-testid*="label"], ' +
          '[data-test*="label"], [data-qa*="label"], label, legend'
        )?.textContent?.trim() || '';
      const label = control.getAttribute('aria-label')?.trim() || textForIds(ariaLabelledBy).trim() ||
        (control.closest('label')?.textContent ?? '').replace(/\s+/g, ' ').trim() ||
        control.getAttribute('title')?.trim() ||
        (['radio', 'checkbox', 'menuitemradio', 'menuitemcheckbox', 'switch', 'combobox', 'listbox'].includes(role)
          ? (control.innerText || control.textContent || '').replace(/\s+/g, ' ').trim()
          : '');
      const description = textForIds(ariaDescribedBy) || control.getAttribute('aria-description') || '';
      const prompt = groupLabel || label || control.getAttribute('placeholder') || control.id ||
        control.getAttribute('name') || control.getAttribute('data-testid') ||
        control.getAttribute('data-automation-id') || '';
      const uid = 'maxer-junkie-profile-' + index;
      control.setAttribute('data-maxer-junkie-profile-uid', uid);
      const selectedValue = [
        ...Array.from(control.querySelectorAll('[aria-selected="true"], [aria-checked="true"], [data-selected="true"]'))
          .map((item) => (item.getAttribute('aria-label') || item.textContent || '').replace(/\s+/g, ' ').trim()),
        ...roots.flatMap((root) => Array.from(root.querySelectorAll('[aria-selected="true"], [aria-checked="true"]'))
          .map((item) => (item.getAttribute('aria-label') || item.textContent || '').replace(/\s+/g, ' ').trim()))
      ].filter(Boolean).join(', ') || control.getAttribute('aria-valuetext')?.trim() ||
        control.getAttribute('data-value')?.trim() || '';
      const value = contentEditable || ['textbox', 'searchbox', 'spinbutton'].includes(role)
        ? control.getAttribute('aria-valuetext') || control.getAttribute('aria-valuenow') ||
          (control.innerText || control.textContent || '')
        : control.getAttribute('aria-valuetext') || control.getAttribute('aria-valuenow') || '';
      return [{
        uid,
        tagName: control.tagName.toLowerCase(),
        type: role === 'spinbutton' ? 'number' : role === 'slider' ? 'range' :
          contentEditable ? 'contenteditable' : role || 'text',
        role,
        ariaPressed: control.getAttribute('aria-pressed') ?? '',
        reviewedUid: uid,
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        inputMode: control.getAttribute('inputmode') ?? '',
        label: [label, groupLabel].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
        groupLabel,
        ariaLabel: control.getAttribute('aria-label') ?? textForIds(ariaLabelledBy),
        ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        title: control.getAttribute('title') ?? '',
        description,
        dataTestId: control.getAttribute('data-testid') ?? container?.getAttribute('data-testid') ?? '',
        dataAutomationId: control.getAttribute('data-automation-id') ?? container?.getAttribute('data-automation-id') ?? '',
        dataTest: control.getAttribute('data-test') ?? container?.getAttribute('data-test') ?? '',
        dataQa: control.getAttribute('data-qa') ?? container?.getAttribute('data-qa') ?? '',
        dataFieldId: control.getAttribute('data-field-id') ?? container?.getAttribute('data-field-id') ?? '',
        value,
        selectedValue,
        checked: control.getAttribute('aria-checked') === 'true' ||
          control.getAttribute('aria-selected') === 'true' || control.getAttribute('aria-pressed') === 'true' ||
          control.getAttribute('data-checked') === 'true',
        contentEditable,
        multiline: contentEditable || control.getAttribute('aria-multiline') === 'true',
        multiple: control.getAttribute('aria-multiselectable') === 'true' ||
          roots.some((root) => root.getAttribute('aria-multiselectable') === 'true'),
        required: control.getAttribute('aria-required') === 'true' ||
          group?.getAttribute('aria-required') === 'true' || container?.getAttribute('aria-required') === 'true',
        invalid: control.getAttribute('aria-invalid') === 'true' ||
          group?.getAttribute('aria-invalid') === 'true' || container?.getAttribute('aria-invalid') === 'true',
        disabled: control.getAttribute('aria-disabled') === 'true',
        readOnly: control.getAttribute('aria-readonly') === 'true',
        min: control.getAttribute('aria-valuemin') ?? '',
        max: control.getAttribute('aria-valuemax') ?? '',
        step: control.getAttribute('aria-valuestep') ?? '',
        stepBase: control.getAttribute('aria-valuemin') ?? '',
        minLength: -1,
        maxLength: Number(control.getAttribute('maxlength') ?? -1)
      }];
    })
  );
  for (const control of junkieControls) {
    const field = inferJunkieProfileField(fieldSignal(control), control.autocomplete);
    if (!field || control.multiple) continue;
    const confirmedField: ConfirmedProfileField = field;
    const fieldLabel = cleanBrowserLabel(control.label || control.ariaLabel || field).slice(0, 120);
    if (confirmedField === 'country' && !isConfirmedCurrentResidenceCountry(control)) continue;
    const value = confirmedProfileFieldValueForControl(confirmedField, control, profile);
    if (!value.trim()) {
      if (control.required) skipped.push({ field: fieldLabel, reason: 'No confirmed profile value exists for this custom employer field.' });
      continue;
    }
    const locator = session.page.locator('[data-maxer-junkie-profile-uid="' + control.uid + '"]');
    try {
      if (await locator.count() !== 1 || !(await locator.isVisible()) || !(await locator.isEnabled())) {
        if (control.required) skipped.push({ field: fieldLabel, reason: 'The custom employer field changed or is unavailable. It was left unchanged.' });
        continue;
      }
      const currentValidity = await locator.evaluate(readBrowserControlValidity);
      const repairAllowed = isConfirmedProfileRepairAllowed(confirmedField, repairFields, currentValidity.valid);
      const existingValue = control.role === 'combobox' || control.role === 'listbox'
        ? control.selectedValue.trim()
        : control.value.trim();
      const assessment = classifyJunkieControl({
        tagName: control.tagName,
        type: control.type,
        role: control.role,
        ariaPressed: control.ariaPressed,
        reviewedUid: control.uid,
        name: control.name,
        id: control.id,
        autocomplete: control.autocomplete,
        label: control.ariaLabel || control.label || fieldLabel,
        ariaLabel: control.ariaLabel || control.label || fieldLabel,
        ariaLabelledBy: control.ariaLabelledBy,
        placeholder: control.placeholder,
        title: control.title,
        description: control.description,
        dataTestId: control.dataTestId,
        dataAutomationId: control.dataAutomationId,
        dataTest: control.dataTest,
        dataQa: control.dataQa,
        dataFieldId: control.dataFieldId,
        required: control.required,
        value: control.contentEditable ? control.value : '',
        selectedValue: control.selectedValue,
        checked: control.checked,
        invalid: control.invalid || currentValidity.invalid,
        contentEditable: control.contentEditable,
        multiline: control.multiline,
        multiple: control.multiple
      });
      const resolution = resolveJunkieAnswer({
        assessment,
        questionId: 'profile-' + confirmedField,
        candidates: [{
          source: 'confirmed_profile',
          value,
          profileField: confirmedField,
          confidence: assessment.confidence,
          provenance: 'confirmed resume profile field'
        }]
      });
      if (resolution.status !== 'resolved' || !resolution.value) {
        if (control.required) skipped.push({ field: fieldLabel, reason: resolution.reason });
        continue;
      }
      const resolvedValue = resolution.value;
      const decision = evaluateJunkieFillPolicy({
        assessment,
        value: resolvedValue,
        source: 'confirmed_profile',
        mapping: 'confirmed_profile_field',
        replaceInvalid: repairAllowed,
        constraints: {
          type: control.type,
          min: control.min,
          max: control.max,
          step: control.step,
          stepBase: control.stepBase,
          minLength: control.minLength,
          maxLength: control.maxLength
        }
      });
      if (!decision.allowed) {
        if (control.required) skipped.push({ field: fieldLabel, reason: decision.reason });
        continue;
      }
      if (existingValue && !repairAllowed) {
        if (control.required) skipped.push({ field: fieldLabel, reason: 'The custom employer field already contains a value and was not overwritten.' });
        continue;
      }
      const signals = buildBrowserFieldIdentitySignals(control);
      const fieldId = 'field-' + createHash('sha256').update(JSON.stringify([
        applicationId, session.details.provider, control.name, control.id, confirmedField, fieldLabel
      ])).digest('hex').slice(0, 20);
      if (!mayWriteBrowserField({
        fieldId,
        signals,
        valueSource: 'confirmed_profile',
        mappingRule: 'profile_field'
      })) {
        if (control.required) skipped.push({
          field: fieldLabel,
          reason: 'Junkie could not establish this custom field identity from two independent signals. It was left unchanged.'
        });
        continue;
      }
      let retainedValue = '';
      let readbackMatchesSource = false;
      let mappingRule: BrowserFieldMappingRule = 'profile_field';
      const fillStartedAt = Date.now();
      if ((control.role === 'combobox' || control.role === 'listbox') && !control.contentEditable) {
        const selection = await selectJunkieAriaOptions(
          session.page,
          locator,
          [resolvedValue],
          false,
          repairAllowed,
          (answer, label, optionValue) =>
            applicationAnswerMatchesOption(fieldLabel, answer, label, optionValue) ||
            confirmedProfileOptionMatches(confirmedField, answer, label, optionValue, control),
          'profile-' + fieldId
        );
        if (selection.stage !== 'ok') {
          if (control.required) skipped.push({ field: fieldLabel, reason: selection.reason ?? 'The custom employer choice did not exactly match the confirmed profile value.' });
          continue;
        }
        retainedValue = selection.selected.join(', ');
        readbackMatchesSource = selection.selected.some((selected) =>
          applicationAnswerMatchesOption(fieldLabel, resolvedValue, selected, selected) ||
          confirmedProfileOptionMatches(confirmedField, resolvedValue, selected, selected, control)
        );
        mappingRule = normalizeApplicationAnswerOption(resolvedValue) === normalizeApplicationAnswerOption(retainedValue)
          ? 'exact_option' : 'closed_alias';
      } else if (control.contentEditable || ['textbox', 'searchbox'].includes(control.role)) {
        if (control.maxLength >= 0 && !browserTextValueFitsMaxLength(resolvedValue, control.maxLength)) {
          if (control.required) skipped.push({ field: fieldLabel, reason: 'The confirmed value exceeds the custom employer field character limit.' });
          continue;
        }
        await locator.fill(resolvedValue, { timeout: 2500 });
        await locator.evaluate((element) => (element as HTMLElement).blur());
        retainedValue = await locator.evaluate((element) =>
          (element as HTMLElement).innerText || (element as HTMLElement).textContent || ''
        );
        readbackMatchesSource = confirmedProfileReadbackMatches(confirmedField, resolvedValue, retainedValue);
      } else {
        continue;
      }
      const validity = await waitForBrowserControlValidity(locator);
      if (!readbackMatchesSource || !validity.valid) {
        const record = createBrowserFieldEvidenceRecord({
          fieldId, label: fieldLabel, pageUrl, signals, valueSource: 'confirmed_profile',
          mappingRule, verifyResult: 'failed',
          verificationReason: !readbackMatchesSource ? 'custom_dom_readback_mismatch' : 'custom_employer_validation_failed',
          recordedAt: new Date().toISOString()
        });
        session.evidenceLedger = [...session.evidenceLedger.filter((entry) => entry.fieldId !== fieldId), record].slice(-150);
        if (control.required) skipped.push({
          field: fieldLabel,
          reason: validity.message || 'The custom employer field did not retain a valid confirmed profile value.'
        });
        continue;
      }
      const record = createBrowserFieldEvidenceRecord({
        fieldId, label: fieldLabel, pageUrl, signals, valueSource: 'confirmed_profile',
        mappingRule, verifyResult: 'passed',
        verificationReason: 'custom_widget_readback_and_validity_passed',
        recordedAt: new Date().toISOString()
      });
      session.evidenceLedger = [...session.evidenceLedger.filter((entry) => entry.fieldId !== fieldId), record].slice(-150);
      fields.add(confirmedField);
      verifiedFields.add(confirmedField.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (letter) => letter.toUpperCase()));
      filledCount += 1;
      recordBrowserDebug(debugEnabled, 'browser', 'Junkie confirmed profile custom field verified', {
        fieldType: confirmedField,
        widget: control.role,
        elapsedMs: Date.now() - fillStartedAt
      });
    } catch (error) {
      recordBrowserDebug(debugEnabled, 'browser', 'Junkie custom profile fill failed', {
        fieldType: confirmedField,
        widget: control.role,
        errorType: error instanceof Error ? error.name : 'unknown'
      }, 'warn');
      if (control.required) skipped.push({
        field: fieldLabel,
        reason: 'The custom employer field could not be safely filled. Enter the confirmed value manually.'
      });
    }
  }

  recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'confirmed profile autofill summary', {
    filledCount,
    skippedCount: skipped.length,
    fieldCount: verifiedFields.size,
    verifiedFields: [...verifiedFields].join(', ')
  });
  return {
    filledCount,
    fields: [...fields],
    verifiedFields: [...verifiedFields],
    skipped,
    evidence: [...session.evidenceLedger]
  };
}

