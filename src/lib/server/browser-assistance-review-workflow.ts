import {
  createSubmissionPayloadSnapshot,
  type SubmissionPayloadSnapshot
} from './application-submission-payload.js';
import { BrowserAssistanceError } from './browser-assistance-errors.js';
import {
  resolveEmployerAttachmentReviewFiles,
  inspectEmployerFileInputsForReview,
  employerFileInputIdentity,
  type VerifiedEmployerAttachment
} from './browser-assistance-attachments.js';
import { cleanBrowserLabel, classifyConfirmedProfileField } from './browser-assistance-profile.js';
import { humanizeQuestionName, resolveApplicationFormFieldSelector } from './browser-assistance-questions.js';
import { loadGreenhouseApplicationSchema } from './browser-assistance-greenhouse.js';
import {
  buildBrowserReviewValueFingerprints,
  buildBrowserReviewFields,
  findMissingRequiredGreenhouseSchemaFields,
  type BrowserFinalApplicationReview
} from './browser-assistance-review.js';

import type { BrowserPage, BrowserDriverSession, BrowserProvider } from './browser-driver.js';

import type { BrowserFieldEvidenceRecord } from './application-field-evidence.js';
import type { ApplicationFormModel } from './application-form-model.js';
import type { ApplicationFillPlan } from './application-fill-plan.js';

export interface BrowserReviewWorkflowSession {
  details: { applicationId: string; provider: BrowserProvider; host: string; employerName: string; title: string };
  page: BrowserPage;
  driverSession: Pick<BrowserDriverSession, 'isConnected'>;
  verifiedAttachments: VerifiedEmployerAttachment[];
  submissionPayloadSnapshot: SubmissionPayloadSnapshot | null;
  submissionPayloadKey: string;
  formModelSnapshot?: ApplicationFormModel | null;
  fillPlanSnapshot?: ApplicationFillPlan | null;
  evidenceLedger: BrowserFieldEvidenceRecord[];
}

export interface BrowserReviewWorkflowRuntime {
  getSession(applicationId: string): BrowserReviewWorkflowSession | null;
  requireRunningBrowserSession(session: BrowserReviewWorkflowSession): Promise<void>;
  isPermittedBrowserRequestUrl(value: string, provider: BrowserProvider, expectedHost: string): boolean;
}

export async function getBrowserFinalApplicationReviewForSession(applicationId: string, runtime: BrowserReviewWorkflowRuntime): Promise<BrowserFinalApplicationReview> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before reviewing it.', 409);
  }
  await runtime.requireRunningBrowserSession(session);
  if (!runtime.isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Final review was stopped.', 409);
  }

  const fieldSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const rawControls = await session.page.locator(fieldSelector).evaluateAll((elements) =>
    elements.map((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const ariaLabelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const role = control.getAttribute('role') ?? '';
      const selectedValue = role === 'combobox' ? Array.from(control.closest('[class*="select__container"]')?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"]') ?? [])
          .map((item) => (item.textContent ?? '').trim()).filter(Boolean).join(', ') : '';
      const hiddenRequiredInput = role === 'combobox'
        ? control.closest('[class*="select__container"]')?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null
        : null;
      const container = control.closest('[data-automation-id="formField"], .field, .form-field, [data-testid="field"], [data-test="field"], [data-field]');
      const containerControls = container
        ? Array.from(container.querySelectorAll('input:not([type="hidden"]), textarea, select')).filter((item) =>
            item.getClientRects().length > 0 &&
            getComputedStyle(item).visibility !== 'hidden' &&
            getComputedStyle(item).display !== 'none' &&
            item.getAttribute('aria-hidden') !== 'true' && !item.closest('[aria-hidden="true"]'))
        : [];
      const isChoice = type === 'radio' || type === 'checkbox';
      const controlName = control.getAttribute('name') ?? '';
      const choiceGroup = isChoice && containerControls.length > 1 &&
        containerControls.every((item) => {
          const candidate = item as HTMLInputElement;
          return candidate.type === type && candidate.name === controlName;
        });
      const containerLabel = container && (containerControls.length === 1 || choiceGroup)
        ? container.querySelector('label, legend, [data-automation-id="label"], [data-testid="label"]')?.textContent ?? ''
        : '';
      // oxlint-disable-next-line eslint/no-underscore-dangle -- stable name of the injected browser-page bridge.
      const fieldMetadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      return {
        tagName,
        type,
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        inputMode: control.getAttribute('inputmode') ?? '',
        role,
        groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel,
        groupName: control.getAttribute('name') || group?.id || control.id,
        optionLabel: labels.join(' '),
        selectedValue,
        value: control.value,
        multiple: control instanceof HTMLSelectElement ? control.multiple : role === 'combobox' && control.getAttribute('aria-multiselectable') === 'true',
        label: fieldMetadata?.label || [type === 'radio' || type === 'checkbox' ? groupLabel : '', labels.join(' '), ariaLabelledBy, containerLabel].filter(Boolean).join(' '),
        ariaLabel: control.getAttribute('aria-label') ?? ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        required: fieldMetadata?.required || control.required || control.getAttribute('aria-required') === 'true',
        answered: control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(type) ? control.checked
          : role === 'combobox' ? Boolean(selectedValue) : control.value.trim().length > 0,
        valid: control.checkValidity() && (!hiddenRequiredInput || hiddenRequiredInput.checkValidity()) &&
          control.getAttribute('aria-invalid') !== 'true',
        visible: control.getClientRects().length > 0 &&
          getComputedStyle(control).visibility !== 'hidden' &&
          getComputedStyle(control).display !== 'none' &&
          control.getAttribute('aria-hidden') !== 'true' && !control.closest('[aria-hidden="true"]'),
        disabled: control.disabled,
        readOnly: (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.readOnly
      };
    })
  );

  const controls = rawControls.map((control) => ({
    ...control,
    label: cleanBrowserLabel(control.label),
    groupLabel: cleanBrowserLabel(control.groupLabel),
    optionLabel: cleanBrowserLabel(control.optionLabel),
    ariaLabel: cleanBrowserLabel(control.ariaLabel)
  }));
  const greenhouseSchema = await loadGreenhouseApplicationSchema(session.page, session.details.provider);
  for (const control of controls) {
    const matches = greenhouseSchema?.fields.filter((field) =>
      field.name === control.name || field.name === control.id
    ) ?? [];
    const [match] = matches;
    if (matches.length === 1 && match) control.required ||= match.required;
  }
  const missingRequiredSchemaFields = findMissingRequiredGreenhouseSchemaFields(greenhouseSchema, controls);
  const populatedStandardFields = new Set<number>();
  const standardFieldValues = new Map<number, string>();
  for (const [index, control] of controls.entries()) {
    if (!control.visible || control.disabled || control.readOnly) continue;
    if (!classifyConfirmedProfileField(control)) continue;
    try {
      const value = control.role === 'combobox'
        ? (control.selectedValue ?? '')
        : await session.page.locator(fieldSelector).nth(index).inputValue({ timeout: 1500 });
      if (value.trim()) {
        populatedStandardFields.add(index);
        standardFieldValues.set(index, value.trim().slice(0, 500));
      }
    } catch {
      continue;
    }
  }

  const attachmentInputs = (await inspectEmployerFileInputsForReview(session.page)).slice(0, 20);
  const attachments = attachmentInputs.map((input) => {
    const verified = session.verifiedAttachments.find((item) =>
      item.controlIdentity === employerFileInputIdentity(input)
    );
    const verifiedStillVisible = Boolean(verified && (
      input.hasRemoveAction ||
      verified.files.some((file) => input.contextText.toLowerCase().includes(file.name.toLowerCase()))
    ));
    return {
      label: input.label || input.accessibleLabel || 'File attachment',
      required: input.required,
      files: resolveEmployerAttachmentReviewFiles(
        input.files,
        verified?.files ?? [],
        verifiedStillVisible
      )
    };
  });

  const submitControls = await session.page.locator('form button[type="submit"], form input[type="submit"]').evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLButtonElement | HTMLInputElement;
      const label = (control instanceof HTMLInputElement ? control.value : control.innerText) ||
        control.getAttribute('aria-label') || '';
      const normalized = label.replaceAll('\n', ' ').replaceAll('\r', ' ').trim().split(' ').filter(Boolean).join(' ').slice(0, 120);
      if (!/^submit (?:my |your )?application$/i.test(normalized)) return [];
      return [{
        index,
        label: normalized,
        visible: control.getClientRects().length > 0 && getComputedStyle(control).visibility !== 'hidden',
        enabled: !control.disabled
      }];
    })
  );
  const visibleSubmitControls = submitControls.filter((control) => control.visible);
  const [singleVisibleSubmitControl] = visibleSubmitControls;
  const submitControlIndex = visibleSubmitControls.length === 1 && singleVisibleSubmitControl?.enabled
    ? singleVisibleSubmitControl.index
    : null;
  const gateStatus = session.page.getSubmissionPayloadGateStatus();
  const capturedApiSnapshot = session.page.getCapturedSubmissionPayloadSnapshot();
  session.submissionPayloadSnapshot = capturedApiSnapshot;
  let submissionPayloadGate: BrowserFinalApplicationReview['submissionPayloadGate'] = {
    supported: gateStatus.supported,
    available: false,
    method: null,
    encoding: null,
    fieldCount: 0,
    fingerprint: null,
    reason: gateStatus.reason,
    captureAvailable: false,
    transport: null,
    actionPath: null
  };
  if (capturedApiSnapshot) {
    const apiAction = new URL(capturedApiSnapshot.action);
    submissionPayloadGate = {
      supported: true,
      available: true,
      method: capturedApiSnapshot.method,
      encoding: capturedApiSnapshot.enctype,
      fieldCount: capturedApiSnapshot.entries.length,
      fingerprint: capturedApiSnapshot.fingerprint,
      reason: null,
      captureAvailable: false,
      transport: 'api',
      actionPath: apiAction.origin + apiAction.pathname
    };
  } else if (gateStatus.supported && gateStatus.available && submitControlIndex !== null) {
    try {
      const capturedPayload = await session.page.captureSubmissionPayload(
        'form button[type="submit"], form input[type="submit"]',
        submitControlIndex
      );
      const snapshot = capturedPayload
        ? createSubmissionPayloadSnapshot(capturedPayload, session.submissionPayloadKey)
        : null;
      if (snapshot) {
        const action = new URL(snapshot.action);
        const currentPage = new URL(await session.page.url());
        const safeAction = action.protocol === 'https:' &&
          action.origin === currentPage.origin &&
          action.hostname.toLowerCase() === session.details.host.toLowerCase() &&
          !action.username && !action.password && !action.port &&
          snapshot.method === 'POST' &&
          ['multipart/form-data', 'application/x-www-form-urlencoded'].includes(snapshot.enctype);
        if (safeAction && snapshot.entries.length > 0) {
          session.submissionPayloadSnapshot = snapshot;
          submissionPayloadGate = {
            supported: true,
            available: true,
            method: snapshot.method,
            encoding: snapshot.enctype,
            fieldCount: snapshot.entries.length,
            fingerprint: snapshot.fingerprint,
            reason: null,
            captureAvailable: gateStatus.supported && gateStatus.available && submitControlIndex !== null,
            transport: 'native_form',
            actionPath: action.origin + action.pathname
          };
        } else {
          submissionPayloadGate.reason = 'The native form action is not a supported same-origin HTTPS POST. An optional blocked API capture may still verify a same-origin React/API request.';
          submissionPayloadGate.captureAvailable = gateStatus.supported && gateStatus.available && submitControlIndex !== null;
        }
      } else {
        submissionPayloadGate.reason = 'The employer form uses a React/API or unsupported native transport. Maxer can capture one same-origin API request, block it before transmission, and then request fresh approval.';
        submissionPayloadGate.captureAvailable = gateStatus.supported && gateStatus.available && submitControlIndex !== null;
      }
    } catch {
      submissionPayloadGate.reason = 'Maxer could not safely inspect the employer form payload. A blocked API capture may be available; otherwise submit manually.';
      submissionPayloadGate.captureAvailable = gateStatus.supported && gateStatus.available && submitControlIndex !== null;
    }
  } else if (gateStatus.supported && gateStatus.available && submitControlIndex === null) {
    submissionPayloadGate.reason = 'A single enabled employer submit control is required before payload verification.';
  }
  const valueFingerprints = buildBrowserReviewValueFingerprints(controls, session.submissionPayloadKey);
  const allReviewFields = [
    ...buildBrowserReviewFields(
      controls,
      populatedStandardFields,
      standardFieldValues,
      Number.MAX_SAFE_INTEGER,
      valueFingerprints
    ),
    ...missingRequiredSchemaFields.map((field) => ({
      label: cleanBrowserLabel(field.label || humanizeQuestionName(field.name) || 'Unresolved required employer field'),
      type: field.type || 'unknown',
      required: true,
      status: 'empty' as const
    }))
  ];
  const url = new URL(await session.page.url());
  return {
    formModel: session.formModelSnapshot ?? null,
    fillPlan: session.fillPlanSnapshot ?? null,
    employerName: session.details.employerName,
    role: session.details.title,
    pageUrl: `${url.origin}${url.pathname}`,
    reviewedAt: new Date().toISOString(),
    fields: allReviewFields.slice(0, 60),
    evidence: [...session.evidenceLedger],
    additionalFieldCount: Math.max(0, allReviewFields.length - 60),
    attachments,
    submitControlCount: visibleSubmitControls.length,
    submitControlIndex,
    submitControlLabel: visibleSubmitControls.length === 1 ? visibleSubmitControls[0]?.label ?? null : null,
    submissionPayloadGate
  };
}

