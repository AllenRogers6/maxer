import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { listApplicationAnswerDrafts, stableApplicationAnswerQuestionKey } from './application-automation.js';
import { BrowserAssistanceError } from './browser-assistance-errors.js';
import { isPermittedBrowserRequestUrl } from './browser-assistance-page.js';
import {
  resolveApplicationFormFieldSelector,
  buildBrowserApplicationQuestions,
  filterBrowserApplicationQuestionsForPermissions,
  filterRequiredUnansweredBrowserQuestions,
  shouldReplaceInvalidEmployerAnswer,
  browserTextValueFitsMaxLength,
  reviewedApplicationValueReadbackMatches,
  normalizeApplicationAnswerOption,
  applicationAnswerMatchesOption,
  splitApplicationMultiSelectAnswer,
  mergeReviewedApplicationOptionValues,
  shouldRetainReviewedApplicationCheckbox,
  type BrowserApplicationQuestion,
  type BrowserQuestionControl
} from './browser-assistance-questions.js';
import { isEmployerScopedApplicationQuestion } from './application-question-intents.js';
import { isConfirmedLocationAutocompleteControl, isConfirmedPhoneCountryControl } from './browser-assistance-profile.js';

import { loadGreenhouseApplicationSchema } from './browser-assistance-greenhouse.js';
import { recordBrowserDebug } from './browser-debug.js';
import { readBrowserControlValidity, waitForBrowserControlValidity, selectBrowserComboboxOption, readBrowserComboboxOptionsForReview } from './browser-assistance-widgets.js';
import type { BrowserLocator, BrowserPage, BrowserDriverSession, BrowserProvider } from './browser-driver.js';
import { canUseApplicationQuestionDraft } from './application-question-identity.js';
import { validateJunkieAnswerFormat } from './junkie/intent.js';
import type { JunkieAnswerFormat } from './junkie/types.js';
import { validateJunkieFieldConstraints } from './junkie/constraints.js';
import {
  JUNKIE_CUSTOM_CONTROL_SELECTOR,
  captureJunkieForm,
  validateJunkieFillTargets,
  type JunkieCaptureDescriptor,
  type JunkieFormSnapshot,
  classifyJunkieControl,
  evaluateJunkieFillPolicy,
  matchesJunkieReviewedQuestionIdentity,
  resolveJunkieAnswer,
  selectJunkieAriaOptions
} from './junkie/index.js';

export interface BrowserQuestionCache {
  pageUrl: string;
  selector: string;
  mutationVersion: string;
  questions: BrowserApplicationQuestion[];
  capture: JunkieFormSnapshot;
}

export interface BrowserQuestionWorkflowSession {
  details: { applicationId: string; provider: BrowserProvider; host: string; employerName: string };
  page: BrowserPage;
  driverSession: Pick<BrowserDriverSession, 'isConnected'>;
  questionCache: BrowserQuestionCache | null;
}

export interface BrowserQuestionWorkflowRuntime {
  getSession(applicationId: string): BrowserQuestionWorkflowSession | null;
  requireApplicationCapability(applicationId: string, capability: 'autofill' | 'screening'): unknown;
  requireRunningBrowserSession(session: BrowserQuestionWorkflowSession): Promise<void>;
  isVaultUnlocked(): boolean;
  isPermittedBrowserRequestUrl(value: string, provider: BrowserProvider, expectedHost: string): boolean;
  isBrowserDebugEnabled(): boolean;
}

export async function fillReviewedApplicationAnswersForSession(
  applicationId: string,
  questionKeys: string[],
  runtime: BrowserQuestionWorkflowRuntime
): Promise<{ filledCount: number; filledQuestions: string[]; skipped: Array<{ prompt: string; reason: string }> }> {
  if (!Array.isArray(questionKeys) || questionKeys.length < 1 || questionKeys.length > 999 ||
    questionKeys.some((key) => typeof key !== 'string' || !/^question-[a-f0-9]{20}-\d{1,3}$/.test(key)) ||
    new Set(questionKeys).size !== questionKeys.length) {
    throw new BrowserAssistanceError('Select between 1 and 999 distinct reviewed questions.', 400);
  }
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before filling saved answers.', 409);
  }
  try {
    runtime.requireApplicationCapability(applicationId, 'autofill');
    runtime.requireApplicationCapability(applicationId, 'screening');
  } catch (error) {
    throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Screening answer autofill is not permitted.', 423);
  }
  if (!runtime.isVaultUnlocked()) {
    throw new BrowserAssistanceError('Unlock your vault to use reviewed application answers. No saved answers were inserted.', 423, 'VAULT_LOCKED');
  }
  await runtime.requireRunningBrowserSession(session);
  if (!runtime.isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on the permitted host. Saved answers were not filled.', 403);
  }

  const selector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const questions = await getApplicationBrowserQuestionsForSession(applicationId, runtime);
  const drafts = listApplicationAnswerDrafts(applicationId);
  const draftsByKey = new Map(drafts.map((draft) => [stableApplicationAnswerQuestionKey(draft.questionKey), draft]));
  const debugEnabled = runtime.isBrowserDebugEnabled();
  const filledQuestions: string[] = [];
  const skipped: Array<{ prompt: string; reason: string }> = [];

  for (const key of questionKeys) {
    const question = questions.find((item) => item.id === key) ??
      (() => {
        const matches = questions.filter((item) => stableApplicationAnswerQuestionKey(item.id) === stableApplicationAnswerQuestionKey(key));
        return matches.length === 1 ? matches[0] : undefined;
      })();
    const exactQuestionDraft = draftsByKey.get(stableApplicationAnswerQuestionKey(key));
    const saved = exactQuestionDraft ??
      (question?.profileKey ? draftsByKey.get(question.profileKey) : undefined);
    if (!question) {
      skipped.push({ prompt: key, reason: 'The employer form no longer contains this question. Scan the current form again.' });
      continue;
    }
    if (!canUseApplicationQuestionDraft({
      identityTrust: question.identityTrust,
      structuralIdentityTrust: question.structuralIdentityTrust,
      exactApplicationDraft: exactQuestionDraft?.scope === 'application'
    })) {
      skipped.push({
        prompt: question.prompt,
        reason: 'This question does not have a stable control identity for this saved answer. Review it again before reuse.'
      });
      continue;
    }
    const capture = session.questionCache?.capture;
    if (!capture) {
      skipped.push({
        prompt: question.prompt,
        reason: 'Junkie could not verify a full-form snapshot. Rescan the current employer form before retrying.'
      });
      continue;
    }
    const targetIds = question.controlIdentities.map((identity) => identity.reviewedUid ?? '');
    const currentCaptureContext = async () => ({
      pageUrl: (await session.page.url()).split('#', 1)[0] ?? '',
      mutationVersion: await session.page.getMutationVersion?.().catch(() => null) ?? null
    });
    const captureIsCurrent = async () => validateJunkieFillTargets(
      capture,
      targetIds,
      await currentCaptureContext()
    ).valid;
    const targetValidation = validateJunkieFillTargets(
      capture,
      targetIds,
      await currentCaptureContext()
    );
    if (!targetValidation.valid) {
      skipped.push({ prompt: question.prompt, reason: targetValidation.reason ?? 'Junkie could not verify the current form controls.' });
      continue;
    }
    if (!(await captureIsCurrent())) {
      skipped.push({
        prompt: question.prompt,
        reason: 'The employer form changed after this scan. Rescan the current form before filling this answer.'
      });
      continue;
    }
    if ((question.optionsComplete === false || question.optionsAmbiguous === true) &&
        ['single-choice', 'multi-select', 'checkbox'].includes(question.kind)) {
      skipped.push({
        prompt: question.prompt,
        reason: question.optionsAmbiguous
          ? 'The employer reuses a choice label for different underlying values. Maxer left this question unchanged.'
          : 'The employer option list was incomplete. Maxer left this question unchanged rather than selecting from a partial list.'
      });
      continue;
    }
    if (question.voluntaryDisclosure && saved?.scope === 'shared') {
      skipped.push({
        prompt: question.prompt,
        reason: 'Voluntary self-identification answers are saved only for this application and cannot be reused.'
      });
      continue;
    }
    if (isEmployerScopedApplicationQuestion(question.prompt) && saved?.scope === 'shared' && !question.profileKey) {
      skipped.push({
        prompt: question.prompt,
        reason: 'This prior-employment answer is employer-specific. Review and save it for this application before reuse.'
      });
      continue;
    }
    if (!saved?.reviewedAt || !saved.answer.trim()) {
      skipped.push({ prompt: question.prompt, reason: 'Save and mark your answer as reviewed first.' });
      continue;
    }
    const locators: BrowserLocator[] = question.controlIdentities.flatMap((identity) =>
      identity.reviewedUid
        ? [session.page.locator('[data-maxer-question-uid="' + identity.reviewedUid + '"]')]
        : []
    );
    recordBrowserDebug(debugEnabled, 'browser', 'saved answer control identity resolved', {
      questionKind: question.kind,
      expectedControls: question.controlIdentities.length,
      stampedControls: locators.length,
      resolved: locators.length === question.controlIdentities.length
    }, locators.length === question.controlIdentities.length ? 'info' : 'warn');
    if (!locators.length || locators.length !== question.controlIdentities.length) {
      skipped.push({ prompt: question.prompt, reason: 'Maxer could not uniquely re-identify the current employer controls. The answer was left unchanged.' });
      continue;
    }
    const controlCounts = await Promise.all(locators.map((locator) => locator.count()));
    if (controlCounts.some((count) => count !== 1)) {
      skipped.push({ prompt: question.prompt, reason: 'The employer rerendered a control during this answer batch. Rescan the current form before retrying this answer.' });
      continue;
    }
    try {
      const meta = await Promise.all(locators.map((locator) => locator.evaluate((element) => {
        const control = element as HTMLElement;
        const tagName = control.tagName.toLowerCase();
        const type = element instanceof HTMLInputElement ? element.type.toLowerCase()
          : control.getAttribute('data-maxer-question-type') || tagName;
        const contentEditable = control.isContentEditable || control.getAttribute('contenteditable') === 'true' ||
          control.getAttribute('contenteditable') === '';
        const role = control.getAttribute('role') ||
          (control.getAttribute('aria-haspopup') === 'listbox' ? 'combobox' :
            control.hasAttribute('aria-pressed') ? 'switch' : '');
        const treeRoot = control.getRootNode() as Document | ShadowRoot;
        const findById = (id: string) => treeRoot.getElementById(id) ?? document.getElementById(id);
        const controlledId = control.getAttribute('aria-controls');
        const controlledList = controlledId ? findById(controlledId) : null;
        const multiple = element instanceof HTMLSelectElement ? element.multiple :
          control.getAttribute('aria-multiselectable') === 'true' ||
          controlledList?.getAttribute('aria-multiselectable') === 'true' ||
          control.getAttribute('data-multi-select') === 'true' ||
          control.parentElement?.getAttribute('aria-multiselectable') === 'true';
        return {
          reviewedUid: control.getAttribute('data-maxer-question-uid') ?? '',
          ariaPressed: control.getAttribute('aria-pressed') ?? '',
          id: control.id,
          name: control.getAttribute('name') ?? '',
          autocomplete: control.getAttribute('autocomplete') ?? '',
          ariaLabel: control.getAttribute('aria-label') ?? '',
          ariaLabelledBy: control.getAttribute('aria-labelledby') ?? '',
          placeholder: control.getAttribute('placeholder') ?? '',
          title: control.getAttribute('title') ?? '',
          dataTestId: control.getAttribute('data-testid') ?? '',
          dataAutomationId: control.getAttribute('data-automation-id') ?? '',
          dataTest: control.getAttribute('data-test') ?? '',
          dataQa: control.getAttribute('data-qa') ?? '',
          dataFieldId: control.getAttribute('data-field-id') ?? '',
          tagName,
          type,
          role: (() => {
            const rawRole = role;
            const comboboxContainer = control.closest(
              '[role="combobox"], [aria-haspopup="listbox"], [class*="select__container"], [class*="select__control"], ' +
              '[class*="select__input"], [data-testid*="select"], [data-testid*="combobox"], ' +
              '[data-automation-id*="select"], [data-automation-id*="combobox"]'
            );
            const hasComboboxSignals = control.getAttribute('aria-haspopup') === 'listbox' ||
              control instanceof HTMLInputElement && control.type === 'text' && (
                Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
                control.hasAttribute('aria-expanded') ||
                ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
                Boolean(comboboxContainer)
              );
            return rawRole === 'combobox' || (!rawRole && hasComboboxSignals) ? 'combobox' : rawRole;
          })(),
          selectedValue: (() => {
            const container = control.closest(
              '[role="combobox"], [aria-haspopup="listbox"], [class*="select__container"], [class*="select__control"], ' +
              '[class*="select__input"], [data-testid*="select"], [data-testid*="combobox"], ' +
              '[data-automation-id*="select"], [data-automation-id*="combobox"]'
            );
            const visible = Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
              .map((item) => (item.textContent ?? '').trim()).filter(Boolean);
            const hidden = Array.from(container?.querySelectorAll('input[type="hidden"], input[aria-hidden="true"]') ?? [])
              .map((item) => (item as HTMLInputElement).value.trim()).filter(Boolean);
            return visible.join(', ') || hidden.join(', ') || control.getAttribute('aria-valuetext')?.trim() || '';
          })(),
          value: element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
            element instanceof HTMLSelectElement ? element.value :
            contentEditable ? control.innerText : control.getAttribute('aria-valuetext') ?? control.getAttribute('aria-valuenow') ?? '',
          checked: element instanceof HTMLInputElement ? element.checked :
            control.getAttribute('aria-checked') === 'true' || control.getAttribute('aria-selected') === 'true' ||
            control.getAttribute('aria-pressed') === 'true' || control.getAttribute('data-checked') === 'true',
          selectedOptionsCount: element instanceof HTMLSelectElement ? element.selectedOptions.length :
            control.querySelectorAll('[aria-selected="true"], [aria-checked="true"]').length,
          multiple,
          min: element instanceof HTMLInputElement ? element.min : control.getAttribute('aria-valuemin') ?? '',
          max: element instanceof HTMLInputElement ? element.max : control.getAttribute('aria-valuemax') ?? '',
          step: element instanceof HTMLInputElement ? element.step : control.getAttribute('aria-valuestep') ?? '',
          stepBase: element instanceof HTMLInputElement ? element.getAttribute('value') ?? '' : control.getAttribute('aria-valuemin') ?? '',
          minLength: element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element.minLength : -1,
          maxLength: element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ? element.maxLength : -1,
          disabled: ('disabled' in element && Boolean((element as HTMLInputElement).disabled)) ||
            control.getAttribute('aria-disabled') === 'true',
          readOnly: ('readOnly' in element && Boolean((element as HTMLInputElement).readOnly)) ||
            control.getAttribute('aria-readonly') === 'true',
          contentEditable,
          options: element instanceof HTMLSelectElement
            ? Array.from(element.options).filter((option) => !option.disabled).map((option) => ({ value: option.value, label: option.label || option.textContent || '', selected: option.selected }))
            : (() => {
                const roots = [...new Set([
                  ...[control.getAttribute('aria-controls'), control.getAttribute('aria-owns')]
                    .filter(Boolean).flatMap((value) => (value ?? '').split(/\s+/))
                    .map((id) => findById(id)).filter((item): item is HTMLElement => item instanceof HTMLElement),
                  ...(role === 'listbox' ? [control] : [])
                ])];
                return roots.flatMap((root) => Array.from(root.querySelectorAll('[role="option"]')).map((option) => ({
                  value: option.getAttribute('data-value') || option.getAttribute('aria-valuetext') || option.textContent?.trim() || '',
                  label: option.getAttribute('aria-label') || option.textContent?.trim() || '',
                  selected: option.getAttribute('aria-selected') === 'true'
                }))).filter((option) => option.label).slice(0, 1000);
              })()
        };
      })));
      const primaryMeta = meta[0];
      const primaryLocator = locators[0];
      if (!primaryMeta || !primaryLocator) {
        skipped.push({ prompt: question.prompt, reason: 'The employer control could not be uniquely inspected. Rescan the current form before retrying this answer.' });
        continue;
      }
      const currentValidity = await Promise.all(locators.map((locator) =>
        locator.evaluate(readBrowserControlValidity)
      ));
      const selectedControlIndex = meta.findIndex((item) => item.checked);
      const repairValidityIndex = selectedControlIndex >= 0 ? selectedControlIndex : 0;
      const repairInvalid = shouldReplaceInvalidEmployerAnswer(
        question.invalid === true,
        currentValidity[repairValidityIndex]?.valid ?? true
      );
      const identityMismatch = meta.some((item, index) => {
        const expected = question.controlIdentities[index];
        if (!expected) return true;
        return item.reviewedUid !== expected.reviewedUid ||
          item.id !== expected.id ||
          item.name !== expected.name ||
          item.tagName !== expected.tagName ||
          item.type !== expected.type ||
          Boolean(expected.role && item.role && item.role !== expected.role);
      });
      if (identityMismatch) {
        skipped.push({ prompt: question.prompt, reason: 'The employer replaced or changed a matched control after the question scan. Rescan the current form before retrying this answer.' });
        continue;
      }
      if (question.kind === 'single-choice' || question.kind === 'checkbox') {
        const labels = question.controlOptionLabels
          .map((label) => normalizeApplicationAnswerOption(label))
          .filter(Boolean);
        if (new Set(labels).size !== labels.length) {
          skipped.push({
            prompt: question.prompt,
            reason: 'The employer repeats a choice label within this question. Maxer left the group unchanged rather than selecting an ambiguous option.'
          });
          continue;
        }
      }
      const customControl = meta.find((item) =>
        !['input', 'textarea', 'select'].includes(item.tagName)
      );
      if (customControl) {
        const reviewedControlIdentity = question.controlIdentities[meta.indexOf(customControl)];
        const dataTestId = customControl.dataTestId || reviewedControlIdentity?.testId;
        const dataAutomationId = customControl.dataAutomationId || reviewedControlIdentity?.automationId;
        const dataTest = customControl.dataTest || reviewedControlIdentity?.dataTest;
        const dataQa = customControl.dataQa || reviewedControlIdentity?.dataQa;
        const dataFieldId = customControl.dataFieldId || reviewedControlIdentity?.fieldId;
        const assessment = classifyJunkieControl({
          tagName: customControl.tagName,
          type: customControl.type,
          role: customControl.role,
          ariaPressed: customControl.ariaPressed,
          reviewedUid: customControl.reviewedUid,
          name: customControl.name,
          id: customControl.id,
          autocomplete: customControl.autocomplete,
          label: question.prompt,
          ariaLabel: customControl.ariaLabel || question.prompt,
          ariaLabelledBy: customControl.ariaLabelledBy,
          placeholder: customControl.placeholder,
          title: customControl.title,
          ...(dataTestId ? { dataTestId } : {}),
          ...(dataAutomationId ? { dataAutomationId } : {}),
          ...(dataTest ? { dataTest } : {}),
          ...(dataQa ? { dataQa } : {}),
          ...(dataFieldId ? { dataFieldId } : {}),
          required: question.required,
          value: customControl.contentEditable ? customControl.value : '',
          selectedValue: customControl.selectedValue,
          checked: customControl.checked,
          invalid: question.invalid === true,
          contentEditable: customControl.contentEditable,
          multiline: customControl.contentEditable,
          multiple: customControl.multiple || question.kind === 'checkbox' && locators.length > 1
        });
        const persistedQuestionIdentity = stableApplicationAnswerQuestionKey(saved.questionKey);
        const activeQuestionIdentity = stableApplicationAnswerQuestionKey(question.id);
        const reusableQuestionIdentity = question.profileKey
          ? stableApplicationAnswerQuestionKey(question.profileKey)
          : '';
        const identityMatches = matchesJunkieReviewedQuestionIdentity({
          currentQuestionId: activeQuestionIdentity,
          persistedQuestionId: persistedQuestionIdentity,
          scope: saved.scope,
          ...(reusableQuestionIdentity ? { reusableQuestionId: reusableQuestionIdentity } : {})
        });
        if (!identityMatches) {
          skipped.push({
            prompt: question.prompt,
            reason: 'The saved answer was reviewed for a different question identity. Review the current question before filling it.'
          });
          continue;
        }
        const resolution = resolveJunkieAnswer({
          assessment,
          questionId: persistedQuestionIdentity,
          candidates: [{
            source: 'reviewed_answer',
            value: saved.answer,
            questionId: persistedQuestionIdentity,
            ...(saved.reviewedAt ? { reviewedAt: saved.reviewedAt } : {}),
            confidence: assessment.confidence,
            provenance: 'persisted reviewed application-answer question key'
          }]
        });
        if (resolution.status !== 'resolved' || !resolution.value) {
          skipped.push({ prompt: question.prompt, reason: resolution.reason });
          continue;
        }
        const decision = evaluateJunkieFillPolicy({
          assessment,
          value: resolution.value,
          source: 'reviewed_answer',
          mapping: 'reviewed_question',
          replaceInvalid: repairInvalid,
          constraints: {
            type: customControl.role === 'spinbutton' ? 'spinbutton' : customControl.type,
            min: customControl.min,
            max: customControl.max,
            step: customControl.step,
            stepBase: customControl.stepBase,
            minLength: customControl.minLength,
            maxLength: customControl.maxLength
          }
        });
        if (!decision.allowed) {
          skipped.push({ prompt: question.prompt, reason: decision.reason });
          continue;
        }
      }
      if (meta.some((item) => item.disabled || item.readOnly)) {
        skipped.push({ prompt: question.prompt, reason: 'One or more matching controls are disabled or read-only.' });
        continue;
      }
      if (!(await captureIsCurrent())) {
        skipped.push({
          prompt: question.prompt,
          reason: 'The employer form changed while this answer was being checked. Rescan the current form before filling it.'
        });
        continue;
      }
      if (question.kind === 'short-text' || question.kind === 'long-text' || question.kind === 'date' || question.kind === 'number') {
        if (locators.length !== 1 || primaryMeta.tagName === 'select' || primaryMeta.type === 'radio' ||
            primaryMeta.type === 'checkbox' || (!['input', 'textarea'].includes(primaryMeta.tagName) &&
              !primaryMeta.contentEditable && !['textbox', 'searchbox', 'spinbutton'].includes(primaryMeta.role))) {
          skipped.push({ prompt: question.prompt, reason: 'The employer form uses an unsupported control for this saved response.' });
          continue;
        }
        if (primaryMeta.value.trim() && !repairInvalid) {
          skipped.push({ prompt: question.prompt, reason: 'The employer field already contains a value; it was not overwritten.' });
          continue;
        }
        const expectedValue = saved.answer.trim();
        if (question.formatAmbiguous || question.constraintsAmbiguous) {
          skipped.push({
            prompt: question.prompt,
            reason: 'The matching employer controls disagree about their response format or constraints. Complete this field manually.'
          });
          continue;
        }
        const actualTemporalFormat: Record<string, JunkieAnswerFormat> = {
          date: 'date',
          month: 'date-month',
          week: 'date-week',
          time: 'time',
          'datetime-local': 'datetime-local'
        };
        if (question.kind === 'date' &&
            actualTemporalFormat[primaryMeta.type] !== question.answerFormat) {
          skipped.push({
            prompt: question.prompt,
            reason: 'The live employer date/time control no longer matches the scanned response format. Rescan the form before filling it.'
          });
          continue;
        }
        const answerFormat = validateJunkieAnswerFormat(question.answerFormat, expectedValue);
        if (!answerFormat.valid) {
          skipped.push({ prompt: question.prompt, reason: answerFormat.reason ?? 'The answer does not match the employer field format.' });
          continue;
        }
        const constraints = validateJunkieFieldConstraints({
          value: expectedValue,
          constraints: {
            type: primaryMeta.type,
            ...(primaryMeta.min !== undefined ? { min: primaryMeta.min } : {}),
            ...(primaryMeta.max !== undefined ? { max: primaryMeta.max } : {}),
            ...(primaryMeta.step !== undefined ? { step: primaryMeta.step } : {}),
            ...(primaryMeta.stepBase !== undefined ? { stepBase: primaryMeta.stepBase } : {}),
            ...(primaryMeta.minLength >= 0 ? { minLength: primaryMeta.minLength } : {}),
            ...(primaryMeta.maxLength >= 0 ? { maxLength: primaryMeta.maxLength } : {})
          }
        });
        if (!constraints.valid) {
          skipped.push({ prompt: question.prompt, reason: constraints.reason ?? 'The answer does not meet employer field constraints.' });
          continue;
        }
        if (!browserTextValueFitsMaxLength(expectedValue, primaryMeta.maxLength)) {
          skipped.push({ prompt: question.prompt, reason: 'The reviewed answer exceeds the employer field character limit. Maxer did not truncate it.' });
          continue;
        }
        await primaryLocator.fill(expectedValue, { timeout: 2500 });
        await new Promise((resolve) => setTimeout(resolve, 300));
        await primaryLocator.evaluate((element) => (element as HTMLElement).blur());
        const [retainedValue, validity] = await Promise.all([
          primaryLocator.evaluate((element) => {
            if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
                element instanceof HTMLSelectElement) return element.value;
            const target = element as HTMLElement;
            return target.isContentEditable || ['textbox', 'searchbox', 'spinbutton'].includes(target.getAttribute('role') ?? '')
              ? target.getAttribute('aria-valuetext') || target.getAttribute('aria-valuenow') ||
                (target.innerText || target.textContent || '')
              : '';
          }),
          primaryLocator.evaluate(readBrowserControlValidity)
        ]);
        if (!reviewedApplicationValueReadbackMatches(expectedValue, retainedValue) || !validity.valid) {
          skipped.push({ prompt: question.prompt, reason: 'The employer field did not retain the reviewed answer or failed validation after blur.' });
          continue;
        }
        filledQuestions.push(question.prompt);
        continue;
      }
      if (question.kind === 'single-choice') {
        const target = normalizeApplicationAnswerOption(saved.answer);
        if (!target) {
          skipped.push({ prompt: question.prompt, reason: 'The saved answer is empty.' });
          continue;
        }
        if (locators.length === 1 && primaryMeta.role === 'combobox' && primaryMeta.tagName !== 'input') {
          const selected = await selectJunkieAriaOptions(
            session.page,
            primaryLocator,
            [saved.answer],
            false,
            repairInvalid,
            (answer, label, value) => applicationAnswerMatchesOption(question.prompt, answer, label, value),
            question.id,
            undefined,
            question.options.map((label, index) => ({
              label,
              value: question.optionValues?.[index] ?? label
            }))
          );
          if (selected.stage !== 'ok') {
            skipped.push({ prompt: question.prompt, reason: selected.reason ?? 'The custom employer choice could not be verified.' });
            continue;
          }
          const validity = await waitForBrowserControlValidity(primaryLocator);
          if (!validity.valid) {
            skipped.push({ prompt: question.prompt, reason: validity.message || 'The custom employer choice failed validation after selection.' });
            continue;
          }
          filledQuestions.push(question.prompt);
          continue;
        }
        if (locators.length === 1 && (
          primaryMeta.role === 'combobox' ||
          (primaryMeta.tagName === 'input' && primaryMeta.type === 'text' && question.options.length > 0)
        )) {
          if (primaryMeta.selectedValue && !repairInvalid) {
            skipped.push({ prompt: question.prompt, reason: 'A choice is already selected; it was not overwritten.' });
            continue;
          }
          const selected = await selectBrowserComboboxOption(
            session.page, primaryLocator, question.prompt, saved.answer,
            undefined, undefined, undefined, repairInvalid
          );
          if (selected.stage !== 'ok' || !selected.selected) {
            recordBrowserDebug(debugEnabled, 'browser', 'saved answer combobox fill failed', {
              questionKind: question.kind,
              stage: selected.stage,
              optionCount: selected.optionCount,
              matchCount: selected.matchCount
            }, 'warn');
            skipped.push({ prompt: question.prompt, reason: selected.reason ?? 'The saved response does not uniquely match an available employer option.' });
            continue;
          }
          const validity = await waitForBrowserControlValidity(primaryLocator);
          if (!validity.valid) {
            recordBrowserDebug(debugEnabled, 'browser', 'saved answer combobox validation remained invalid', {
              nativeValueMissing: validity.nativeFlags.valueMissing,
              nativeTypeMismatch: validity.nativeFlags.typeMismatch,
              nativePatternMismatch: validity.nativeFlags.patternMismatch,
              nativeBadInput: validity.nativeFlags.badInput,
              nativeCustomError: validity.nativeFlags.customError,
              hiddenRequiredInvalid: validity.hiddenRequiredInvalid,
              ariaInvalid: validity.invalid,
              intlPhoneInvalid: validity.intlTelInputValid === false
            }, 'warn');
            skipped.push({ prompt: question.prompt, reason: validity.hiddenRequiredInvalid
              ? 'The visible choice changed, but the employer’s required backing control did not retain a valid value. Select the option again in the employer form.'
              : 'The selected employer choice remained invalid after the employer form finished updating. Select the option again in the employer form.' });
            continue;
          }
          filledQuestions.push(question.prompt);
          continue;
        }
        if (locators.length === 1 && primaryMeta.tagName === 'select') {
          if (primaryMeta.value && !repairInvalid) {
            skipped.push({ prompt: question.prompt, reason: 'A choice is already selected; it was not overwritten.' });
            continue;
          }
          const matches = primaryMeta.options.filter((option) =>
            applicationAnswerMatchesOption(question.prompt, saved.answer, option.label, option.value)
          );
          const selectedOption = matches[0];
          if (matches.length !== 1 || !selectedOption) {
            skipped.push({ prompt: question.prompt, reason: 'The saved response does not exactly match one available employer option.' });
            continue;
          }
          await primaryLocator.selectOption(selectedOption.value, { timeout: 2500 });
          await primaryLocator.evaluate((element) => (element as HTMLElement).blur());
          const validity = await waitForBrowserControlValidity(primaryLocator);
          const [retainedValue, selectedLabel] = await Promise.all([
            primaryLocator.inputValue({ timeout: 1500 }),
            primaryLocator.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.label ?? '')
          ]);
          if (retainedValue !== selectedOption.value ||
              !applicationAnswerMatchesOption(question.prompt, saved.answer, selectedLabel, retainedValue) ||
              !validity.valid) {
            skipped.push({ prompt: question.prompt, reason: 'The selected employer option did not retain the reviewed answer or failed validation.' });
            continue;
          }
          filledQuestions.push(question.prompt);
          continue;
        }
        if (meta.some((item) => item.checked) && !repairInvalid) {
          skipped.push({ prompt: question.prompt, reason: 'A choice is already selected; it was not overwritten.' });
          continue;
        }
        const matches = question.controlOptionLabels.map((label, index) => ({ label, index }))
          .filter((item) => normalizeApplicationAnswerOption(item.label) === target);
        const selectedOption = matches[0];
        if (matches.length !== 1 || !selectedOption) {
          skipped.push({ prompt: question.prompt, reason: 'The saved response does not exactly match one available employer option.' });
          continue;
        }
        const optionIndex = selectedOption.index;
        const optionLocator = locators[optionIndex];
        if (!optionLocator) {
          skipped.push({ prompt: question.prompt, reason: 'The employer option changed before it could be safely selected.' });
          continue;
        }
        const option = await optionLocator.evaluate((element) => ({
          type: element instanceof HTMLInputElement ? element.type.toLowerCase() : '',
          tagName: element.tagName.toLowerCase(),
          role: element.getAttribute('role') ?? ''
        }));
        if (!((option.tagName === 'input' && option.type === 'radio') ||
            option.role === 'radio' || option.role === 'menuitemradio')) {
          skipped.push({ prompt: question.prompt, reason: 'The employer control is not a supported radio option.' });
          continue;
        }
        await optionLocator.click({ timeout: 1500 });
        await optionLocator.evaluate((element) => (element as HTMLElement).blur());
        const validity = await waitForBrowserControlValidity(optionLocator);
        const checked = await optionLocator.evaluate((element) =>
          element instanceof HTMLInputElement ? element.checked :
            element.getAttribute('aria-checked') === 'true' || element.getAttribute('aria-pressed') === 'true'
        );
        if (!checked || !validity.valid) {
          skipped.push({ prompt: question.prompt, reason: 'The employer did not retain the reviewed radio selection or the control failed validation.' });
          continue;
        }
        filledQuestions.push(question.prompt);
        continue;
      }
      if (question.kind === 'multi-select') {
        if (locators.length === 1 &&
            (primaryMeta.role === 'listbox' || primaryMeta.role === 'combobox' && primaryMeta.multiple)) {
          const requested = splitApplicationMultiSelectAnswer(saved.answer);
          const selected = await selectJunkieAriaOptions(
            session.page,
            primaryLocator,
            requested,
            true,
            repairInvalid,
            (answer, label, value) => applicationAnswerMatchesOption(question.prompt, answer, label, value),
            question.id,
            undefined,
            question.options.map((label, index) => ({
              label,
              value: question.optionValues?.[index] ?? label
            }))
          );
          if (selected.stage !== 'ok') {
            skipped.push({ prompt: question.prompt, reason: selected.reason ?? 'The custom employer multi-select could not be verified.' });
            continue;
          }
          const validity = await waitForBrowserControlValidity(primaryLocator);
          if (!validity.valid) {
            skipped.push({ prompt: question.prompt, reason: validity.message || 'The custom employer multi-select failed validation after selection.' });
            continue;
          }
          filledQuestions.push(question.prompt);
          continue;
        }
        if (locators.length !== 1 || primaryMeta.tagName !== 'select') {
          skipped.push({ prompt: question.prompt, reason: 'The employer field is not a supported multi-select control.' });
          continue;
        }
        const requested = splitApplicationMultiSelectAnswer(saved.answer);
        const matches = requested.map((answer) => {
          return primaryMeta.options.filter((option) =>
            applicationAnswerMatchesOption(question.prompt, answer, option.label, option.value)
          );
        });
        if (!requested.length || matches.some((options) => options.length !== 1)) {
          skipped.push({ prompt: question.prompt, reason: 'Every saved response must exactly match one available employer option. Separate choices with new lines or semicolons.' });
          continue;
        }
        const requestedValues = matches.flatMap((options) => options[0] ? [options[0].value] : []);
        if (requestedValues.length !== requested.length) {
          skipped.push({ prompt: question.prompt, reason: 'Every saved response must exactly match one available employer option.' });
          continue;
        }
        const existingValues = primaryMeta.options.filter((option) => option.selected).map((option) => option.value);
        const expectedValues = mergeReviewedApplicationOptionValues(existingValues, requestedValues, repairInvalid);
        await primaryLocator.selectOption(expectedValues, { timeout: 2500 });
        await primaryLocator.evaluate((element) => (element as HTMLElement).blur());
        const validity = await waitForBrowserControlValidity(primaryLocator);
        const selectedValues = await primaryLocator.evaluate((element) =>
          Array.from((element as HTMLSelectElement).selectedOptions).map((option) => option.value).toSorted()
        );
        if (!reviewedApplicationValueReadbackMatches(expectedValues.join('|'), selectedValues.join('|')) ||
            !requestedValues.every((value) => selectedValues.includes(value)) || !validity.valid) {
          skipped.push({ prompt: question.prompt, reason: 'The employer multi-select did not retain every reviewed choice or failed validation.' });
          continue;
        }
        filledQuestions.push(question.prompt);
        continue;
      }
      if (question.kind === 'checkbox') {
        const values = splitApplicationMultiSelectAnswer(saved.answer);
        const singleExplicitCheck = locators.length === 1 && ['checked', 'yes', 'true', 'agree', 'iagree', 'acknowledge', 'iacknowledge'].includes(normalizeApplicationAnswerOption(saved.answer));
        const targets = question.controlOptionLabels.map((label, index) => ({
          label,
          index,
          value: question.controlIdentities[index]?.optionValue ?? ''
        })).filter((item) => singleExplicitCheck || values.some((answer) =>
          applicationAnswerMatchesOption(question.prompt, answer, item.label, item.value)
        ));
        if (!targets.length || targets.some((item) => !item.label && !singleExplicitCheck)) {
          skipped.push({ prompt: question.prompt, reason: 'The saved answer does not exactly identify a checkbox choice.' });
          continue;
        }
        const targetLocators = targets.map((item) => locators[item.index]);
        if (targetLocators.some((locator) => !locator)) {
          skipped.push({ prompt: question.prompt, reason: 'The employer checkbox controls changed before selection.' });
          continue;
        }
        const availableTargetLocators = targetLocators.filter((locator): locator is NonNullable<typeof locator> => Boolean(locator));
        const targetControls = await Promise.all(availableTargetLocators.map((locator) =>
          locator.evaluate((element) => ({
            tagName: element.tagName.toLowerCase(),
            type: element instanceof HTMLInputElement ? element.type.toLowerCase() : '',
            role: element.getAttribute('role') ?? ''
          }))
        ));
        if (targetControls.some((control) =>
          !((control.tagName === 'input' && control.type === 'checkbox') ||
            control.role === 'checkbox' || control.role === 'menuitemcheckbox' || control.role === 'switch')
        )) {
          skipped.push({ prompt: question.prompt, reason: 'The employer checkbox group contains unsupported controls.' });
          continue;
        }
        const targetIndexes = new Set(targets.map((item) => item.index));
        const controls = locators.flatMap((locator, index) => {
          const controlMeta = meta[index];
          return locator && controlMeta ? [{ index, locator, meta: controlMeta }] : [];
        });
        if (controls.length !== locators.length) {
          skipped.push({ prompt: question.prompt, reason: 'The employer checkbox group changed before selection.' });
          continue;
        }
        for (const control of controls) {
          const shouldBeChecked = shouldRetainReviewedApplicationCheckbox(control.meta.checked, targetIndexes.has(control.index), repairInvalid);
          if (control.meta.checked !== shouldBeChecked) {
            await control.locator.click({ timeout: 1500 });
          }
        }
        const firstTarget = targets[0];
        const firstTargetLocator = firstTarget ? locators[firstTarget.index] : undefined;
        if (!firstTarget || !firstTargetLocator) {
          skipped.push({ prompt: question.prompt, reason: 'The employer checkbox target could not be identified.' });
          continue;
        }
        await firstTargetLocator.evaluate((element) => (element as HTMLElement).blur());
        const validity = await waitForBrowserControlValidity(firstTargetLocator);
        const checked = await Promise.all(controls.map(({ locator }) =>
          locator.evaluate((element) => element instanceof HTMLInputElement
            ? element.checked
            : element.getAttribute('aria-checked') === 'true' || element.getAttribute('aria-selected') === 'true' ||
              element.getAttribute('aria-pressed') === 'true')
        ));
        if (checked.some((value, index) => {
          const control = controls[index];
          return !control || value !== shouldRetainReviewedApplicationCheckbox(control.meta.checked, targetIndexes.has(control.index), repairInvalid);
        }) || !validity.valid) {
          skipped.push({ prompt: question.prompt, reason: 'The employer did not retain every reviewed checkbox selection or the group failed validation.' });
          continue;
        }
        filledQuestions.push(question.prompt);
        continue;
      }
      skipped.push({ prompt: question.prompt, reason: 'This question type requires manual entry.' });
    } catch {
      skipped.push({ prompt: question.prompt, reason: 'The employer control rejected the saved response. Enter it manually.' });
    }
  }

  if (filledQuestions.length) session.questionCache = null;
  getDatabase().sqlite.prepare(
    'INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(randomUUID(), 'application_reviewed_answers_filled', 'application', applicationId, new Date().toISOString());
  const skipReasonCounts = skipped.reduce<Record<string, number>>((counts, item) => {
    const reason = item.reason.toLowerCase();
    const code = reason.includes('already contains') || reason.includes('already selected')
      ? 'already_populated'
      : reason.includes('uniquely re-identify') || reason.includes('uniquely match')
        ? 'control_or_option_mismatch'
        : reason.includes('unsupported')
          ? 'unsupported_control'
          : reason.includes('reviewed')
            ? 'answer_not_reviewed'
            : reason.includes('read-only') || reason.includes('disabled')
              ? 'control_unavailable'
              : reason.includes('manual entry')
                ? 'manual_entry_required'
                : reason.includes('employer control rejected')
                  ? 'browser_operation_failed'
                  : 'other';
    counts[code] = (counts[code] ?? 0) + 1;
    return counts;
  }, {});
  const questionKindCounts = questions.filter((question) => questionKeys.some((key) =>
    stableApplicationAnswerQuestionKey(question.id) === stableApplicationAnswerQuestionKey(key)
  )).reduce<Record<string, number>>((counts, question) => {
    counts[question.kind] = (counts[question.kind] ?? 0) + 1;
    return counts;
  }, {});
  recordBrowserDebug(debugEnabled, 'browser', 'saved application answers completed', {
    selectedQuestions: questionKeys.length,
    filledQuestions: filledQuestions.length,
    skippedQuestions: skipped.length,
    questionKinds: Object.entries(questionKindCounts).map(([kind, count]) => kind + ':' + count).join(','),
    skipReasons: Object.entries(skipReasonCounts).map(([reason, count]) => reason + ':' + count).join(',')
  });
  return { filledCount: filledQuestions.length, filledQuestions, skipped };
}

export async function getApplicationBrowserQuestionsForSession(applicationId: string, runtime: BrowserQuestionWorkflowRuntime): Promise<BrowserApplicationQuestion[]> {
  const session = runtime.getSession(applicationId);
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before reviewing its questions.', 409);
  }
  let screeningAllowed = true;
  try { runtime.requireApplicationCapability(applicationId, 'screening'); }
  catch {
    screeningAllowed = false;
    try { runtime.requireApplicationCapability(applicationId, 'autofill'); }
    catch (error) {
      throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Application question review is not permitted.', 403);
    }
  }
  const visibleQuestions = (questions: BrowserApplicationQuestion[]) =>
    filterBrowserApplicationQuestionsForPermissions(
      filterRequiredUnansweredBrowserQuestions(questions),
      screeningAllowed
    );
  await runtime.requireRunningBrowserSession(session);
  if (!runtime.isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Question review was stopped.', 409);
  }

  const fieldSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const questionSelectorSignature = fieldSelector + '|' + JUNKIE_CUSTOM_CONTROL_SELECTOR;
  const pageUrl = (await session.page.url()).split('#', 1)[0] ?? '';
  const mutationVersion = await session.page.getMutationVersion?.().catch(() => null) ?? null;
  const cachedQuestions = session.questionCache;
  if (mutationVersion && cachedQuestions?.pageUrl === pageUrl &&
      cachedQuestions.selector === questionSelectorSignature && cachedQuestions.mutationVersion === mutationVersion) {
    return visibleQuestions(cachedQuestions.questions);
  }
  const schema = await loadGreenhouseApplicationSchema(session.page, session.details.provider);
  const nativeControls = await session.page.locator(fieldSelector).evaluateAll((elements, selector) => {
    const helper = window.__maxerBrowserPageHelpers;
    const scannedControls = helper?.scanControls(selector ?? 'input, textarea, select') ?? elements;
    return scannedControls.flatMap((element, controlIndex) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const reviewedUid = 'maxer-question-' + controlIndex;
      control.setAttribute('data-maxer-question-uid', reviewedUid);
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      if (control.disabled || ((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.readOnly) ||
          control.getClientRects().length === 0 || getComputedStyle(control).visibility === 'hidden' ||
          getComputedStyle(control).display === 'none' || control.getAttribute('aria-hidden') === 'true' || control.closest('[aria-hidden="true"]')) return [];
      if (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) return [];

      const controlRoot = control.getRootNode() as Document | ShadowRoot;
      const findControlById = (id: string) => controlRoot.getElementById(id) ?? document.getElementById(id);
      const form = control.form;
      const formOrder = form ? Array.from(controlRoot.querySelectorAll('form')).indexOf(form) : -1;
      const formId = form
        ? [
            form.id,
            form.name,
            form.getAttribute('data-testid'),
            form.getAttribute('action'),
            'form-' + formOrder
          ].filter(Boolean).join('|')
        : '';
      const textForFormIds = (value: string | null) => (value ?? '').split(/\s+/)
        .filter(Boolean).map((id) => findControlById(id)?.textContent ?? '').join(' ');
      const formLabel = form?.getAttribute('aria-label') ||
        textForFormIds(form?.getAttribute('aria-labelledby') ?? null);
      const section = control.closest('fieldset, section, [role="group"], [data-testid*="section"], [data-automation-id*="section"]');
      const sectionLabel = section?.querySelector('legend, h1, h2, h3, h4, [role="heading"]')?.textContent?.trim() ||
        section?.getAttribute('aria-label') || '';
      const step = control.closest('[aria-current="step"], [role="tabpanel"], [data-step], [data-step-id], [data-testid*="step"], [data-automation-id*="step"]');
      const stepLabel = step?.getAttribute('aria-label') ||
        textForFormIds(step?.getAttribute('aria-labelledby') ?? null) ||
        step?.querySelector('h1, h2, h3, h4, [role="heading"]')?.textContent?.trim() ||
        step?.getAttribute('data-step-label') || '';
        const stepId = step
          ? [step.getAttribute('data-step-id'), step.id, step.getAttribute('data-testid'),
              step.getAttribute('data-automation-id'), step.getAttribute('data-step')]
              .find((value) => Boolean(value?.trim())) ?? ''
          : '';
      const repeaterItemSelector = '[data-repeat-item], [data-repeater-item], [data-repeatable-item], [data-testid*="repeater-item"], [data-automation-id*="repeaterItem"]';
      const repeaterItem = control.closest(repeaterItemSelector);
      const repeaterGroup = repeaterItem?.closest('[data-repeat-group], [data-repeater], [data-testid*="repeater"], [data-automation-id*="repeater"]');
      const repeaterId = repeaterGroup
        ? [repeaterGroup.getAttribute('data-repeat-group'), repeaterGroup.getAttribute('data-repeater'), repeaterGroup.id,
            repeaterGroup.getAttribute('data-testid'), repeaterGroup.getAttribute('data-automation-id')]
            .find((value) => Boolean(value?.trim())) ?? ''
        : '';
      const repeaterSiblings = repeaterItem?.parentElement
        ? Array.from(repeaterItem.parentElement.children).filter((item) => item.matches(repeaterItemSelector))
        : [];
      const repeaterItemAttributes = ['data-key', 'data-id', 'data-repeat-item', 'data-repeater-item', 'data-testid', 'data-automation-id'];
      const stableRepeaterItemId = repeaterItem
        ? [
            ...repeaterItemAttributes.map((attribute) => repeaterItem.getAttribute(attribute)),
            repeaterItem.id
          ].find((value) => Boolean(value?.trim()) &&
            !['true', 'false'].includes(value?.trim().toLowerCase() ?? '') &&
            repeaterSiblings.filter((sibling) => [
              ...repeaterItemAttributes.map((attribute) => sibling.getAttribute(attribute)),
              sibling.id
            ].some((candidate) => candidate === value)).length === 1) ?? ''
        : '';
      const repeaterItemId = stableRepeaterItemId || (repeaterItem
        ? 'unkeyed-item-' + repeaterSiblings.indexOf(repeaterItem)
        : '');
      const repeaterItemStable = !repeaterItem || Boolean(stableRepeaterItemId);
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => findControlById(id)?.textContent ?? '').join(' ');
      const ariaLabelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => findControlById(id)?.textContent ?? '').join(' ');
      const ariaDescribedBy = (control.getAttribute('aria-describedby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const name = control.getAttribute('name') ?? '';
      const id = control.id;
      const associatedLabel = id
        ? Array.from(document.querySelectorAll('label')).find((label) => label.htmlFor === id)?.textContent ?? ''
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
      const isChoice = type === 'radio' || type === 'checkbox';
      const containerControls = container
        ? Array.from(container.querySelectorAll('input:not([type="hidden"]), textarea, select')).filter((item) =>
            item.getClientRects().length > 0 &&
            getComputedStyle(item).visibility !== 'hidden' &&
            getComputedStyle(item).display !== 'none' &&
            item.getAttribute('aria-hidden') !== 'true' && !item.closest('[aria-hidden="true"]'))
        : [];
      const choiceGroup = isChoice && containerControls.length > 1 &&
        containerControls.every((item) => {
          const candidate = item as HTMLInputElement;
          return candidate.type === type && candidate.name === name;
        });
      const providerLabelSelector = host.endsWith('.lever.co')
        ? '.application-field__label, .application-question__label'
        : host.endsWith('.icims.com')
          ? '.iCIMS_JobAppFormFieldLabel, .iCIMS_JobApplication_FormFieldLabel'
          : '[data-automation-id="prompt"], [data-testid*="label"], [data-test*="label"], [data-qa*="label"]';
      const containerLabel = container && (containerControls.length === 1 || choiceGroup)
        ? container.querySelector(providerLabelSelector + ', label, legend, [data-automation-id="label"]')?.textContent ?? ''
        : '';
      const containerDescription = container?.querySelector(
        '[data-automation-id="hint"], [data-automation-id="helpText"], [data-testid*="description"], [data-test*="description"], [data-qa*="description"], .application-field__description, .application-question__description, .help-text, .field-hint'
      )?.textContent ?? '';
      const ariaDescription = control.getAttribute('aria-description') ?? '';
      const fieldMetadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      const selectableOptions = control instanceof HTMLSelectElement
        ? Array.from(control.options).filter((option) => !option.disabled)
        : [];
      const isSelectPlaceholder = (value: string) =>
        /^(?:select[._\s-]*placeholder|select an option|choose an option|please select|select one)$/i.test(value.trim());
      const selectedSelectOption = control instanceof HTMLSelectElement ? control.selectedOptions.item(0) : null;
      const selectedSelectLabel = selectedSelectOption ? (selectedSelectOption.label || selectedSelectOption.textContent || '').trim() : '';
      const selectedSelectValue = selectedSelectOption?.value.trim() ?? '';
      const selectedSelectPlaceholder = [selectedSelectLabel, selectedSelectValue].some(isSelectPlaceholder);
      const selectedSelectAnswered = Boolean(selectedSelectLabel || selectedSelectValue) && !selectedSelectPlaceholder;
      const rawRole = control.getAttribute('role') ?? '';
      const locationAutocomplete = [control.getAttribute('name'), control.id, control.getAttribute('data-automation-id'),
        control.getAttribute('data-testid'), control.getAttribute('aria-label'), control.getAttribute('placeholder')]
        .some((value) => Boolean(value && /^(?:location(?:[._-]label)?|locationlabel)$/i.test(value.trim())));
      const phoneCountryAutocomplete = control instanceof HTMLInputElement && control.type === 'text' &&
        /\bcountry\b/i.test([control.getAttribute('name'), control.id, labels.join(' '), ariaLabelledBy].filter(Boolean).join(' ')) &&
        /\bphone\b/i.test(groupLabel ?? '');
      const comboboxContainer = control.closest(
        '[role="combobox"], [aria-haspopup="listbox"], [class*="select__container"], [class*="select__control"], ' +
        '[class*="select__input"], [data-testid*="select"], [data-testid*="combobox"], ' +
        '[data-automation-id*="select"], [data-automation-id*="combobox"]'
      );
      const hasComboboxSignals = control instanceof HTMLInputElement && control.type === 'text' && (
        Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
        control.getAttribute('aria-haspopup') === 'listbox' ||
        control.hasAttribute('aria-expanded') ||
        ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
        locationAutocomplete || phoneCountryAutocomplete || Boolean(comboboxContainer)
      );
      const role = rawRole === 'combobox' || (!rawRole && hasComboboxSignals) ? 'combobox' : rawRole;
      const comboboxOptionRoots = role === 'combobox'
        ? [
            ...[control.getAttribute('aria-controls'), control.getAttribute('aria-owns')]
              .filter(Boolean)
              .flatMap((value) => (value ?? '').split(/\s+/))
              .map((id) => findControlById(id))
              .filter((element): element is HTMLElement => element instanceof HTMLElement),
            ...(comboboxContainer ? [comboboxContainer] : [])
          ]
        : [];
      const comboboxOptions = [...new Set(comboboxOptionRoots)].flatMap((root) => [
        ...(root.matches('[role="option"], option') ? [root] : []),
        ...Array.from(root.querySelectorAll('[role="option"], option'))
      ]).filter((option) =>
        option.getAttribute('aria-disabled') !== 'true' && !option.hasAttribute('disabled')
      );
      const datalist = control instanceof HTMLInputElement && control.list
        ? Array.from(control.list.options)
        : [];
      const accessibleComboboxOptions = comboboxOptions.map((option) => ({
        label: (option.getAttribute('aria-label') || option.textContent || '').replace(/\s+/g, ' ').trim(),
        value: option.getAttribute('data-value') || option.getAttribute('value') ||
          option.getAttribute('aria-valuetext') || option.textContent?.replace(/\s+/g, ' ').trim() || ''
      })).filter((option) => option.label);
      const choices = selectableOptions.length
        ? selectableOptions.map((option) => option.label || option.textContent || '')
        : accessibleComboboxOptions.length
          ? accessibleComboboxOptions.map((option) => option.label)
          : datalist.map((option) => option.label || option.value).filter(Boolean);
      const choiceValues = selectableOptions.length
        ? selectableOptions.map((option) => option.value)
        : accessibleComboboxOptions.length
          ? accessibleComboboxOptions.map((option) => option.value)
          : datalist.map((option) => option.value || option.label).filter(Boolean);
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
      const phoneCountry = role === 'combobox' && groupLabel?.trim().toLowerCase() === 'phone' &&
        /\bcountry\b/i.test([labels.join(' '), ariaLabelledBy].join(' '));
      const hiddenRequiredInput = comboboxContainer?.querySelector(
        'input[required][type="hidden"], input[required][aria-hidden="true"]'
      ) as HTMLInputElement | null;
      const nativeValidity = 'validity' in control ? control.validity : null;
      const customValueMissingOnly = role === 'combobox' && Boolean(selectedValue && nativeValidity?.valueMissing &&
        !nativeValidity.typeMismatch && !nativeValidity.patternMismatch && !nativeValidity.tooShort &&
        !nativeValidity.tooLong && !nativeValidity.badInput && !nativeValidity.customError);
      const nativeInvalid = !isChoice && control.matches('input, textarea, select') &&
        !control.checkValidity() && !customValueMissingOnly;
      const visibleValidationErrors = Array.from(container?.querySelectorAll(
        '[role="alert"], [data-field-error], .error-message, .field-error, [aria-live="assertive"], [class*="error"]'
      ) ?? []).filter((node) => {
        const style = getComputedStyle(node);
        return node.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && node.getAttribute('aria-hidden') !== 'true' &&
          !node.closest('[aria-hidden="true"]');
      }).map((node) => (node.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' ');
      const hasEmployerValidationError = /\b(?:required|incomplete|invalid|please check|please select|must be|is required|not valid|failed validation)\b/i.test(visibleValidationErrors);
      const invalid = control.getAttribute('aria-invalid') === 'true' ||
        comboboxContainer?.getAttribute('aria-invalid') === 'true' ||
        group?.getAttribute('aria-invalid') === 'true' ||
        Boolean(hiddenRequiredInput && (
          hiddenRequiredInput.getAttribute('aria-invalid') === 'true' || !hiddenRequiredInput.checkValidity()
        )) ||
        nativeInvalid || hasEmployerValidationError;
      if (phoneCountry && selectedValue && !invalid) return [];

      return [{
        controlIndex,
        reviewedUid,
        tagName,
        type,
        role,
        name,
        id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        inputMode: control.getAttribute('inputmode') ?? '',
        dataTestId: control.getAttribute('data-testid') ?? container?.getAttribute('data-testid') ?? '',
        dataAutomationId: control.getAttribute('data-automation-id') ?? container?.getAttribute('data-automation-id') ?? '',
        dataTest: control.getAttribute('data-test') ?? container?.getAttribute('data-test') ?? '',
        dataQa: control.getAttribute('data-qa') ?? container?.getAttribute('data-qa') ?? '',
        dataFieldId: control.getAttribute('data-field-id') ?? container?.getAttribute('data-field-id') ?? '',
        ariaLabelledBy: control.getAttribute('aria-labelledby') ?? '',
        title: control.getAttribute('title') ?? '',
        optionValue: isChoice && control instanceof HTMLInputElement ? control.value : '',
        label: [fieldMetadata?.label, ariaDescribedBy, ariaDescription, containerDescription, labels.join(' '), associatedLabel, ariaLabelledBy, containerLabel].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
        labels,
        ariaLabel: control.getAttribute('aria-label') ?? ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel,
        groupName: name || (isChoice ? group?.id : '') || id,
        optionLabel: isChoice ? labels.join(' ') || control.getAttribute('aria-label') || ariaLabelledBy : '',
        selectedValue,
        choices,
        choiceValues,
        multiple: control instanceof HTMLSelectElement ? control.multiple : control.getAttribute('aria-multiselectable') === 'true',
        required: fieldMetadata?.required || control.required || control.getAttribute('aria-required') === 'true' ||
          container?.getAttribute('aria-required') === 'true' ||
          Boolean(container?.querySelector('[data-automation-id="requiredIndicator"], [data-testid*="required"], [data-test*="required"], [data-qa*="required"], .required-indicator, .field-required')),
        answered: isChoice ? control instanceof HTMLInputElement && control.checked
          : control instanceof HTMLSelectElement ? selectedSelectAnswered
            : role === 'combobox' ? Boolean(selectedValue) && !isSelectPlaceholder(selectedValue)
              : isSelectPlaceholder(control.value) ? false : control.value.trim().length > 0,
        invalid,
        formId,
        formName: form?.name ?? '',
        formLabel,
        sectionLabel,
        stepLabel,
        stepId,
        frameUrl: location.href,
        repeaterId,
        repeaterItemId,
        repeaterItemStable
      }];
    });
  }, fieldSelector);
  const customControls = await session.page.locator(JUNKIE_CUSTOM_CONTROL_SELECTOR).evaluateAll((elements) =>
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
      const visible = control.getClientRects().length > 0 && style.visibility !== 'hidden' &&
        style.display !== 'none' && control.getAttribute('aria-hidden') !== 'true' &&
        !control.closest('[aria-hidden="true"]');
      const disabled = control.getAttribute('aria-disabled') === 'true' ||
        ('disabled' in control && Boolean((control as HTMLButtonElement).disabled));
      const readOnly = control.getAttribute('aria-readonly') === 'true' ||
        control.getAttribute('contenteditable') === 'false';
      const treeRoot = control.getRootNode() as Document | ShadowRoot;
      const findById = (id: string) => treeRoot.getElementById(id) ?? document.getElementById(id);
      const textForIds = (value: string | null) => (value ?? '').split(/\s+/)
        .filter(Boolean).map((id) => findById(id)?.textContent ?? '').join(' ');
      const form = control.closest('form');
      const formOrder = form ? Array.from(treeRoot.querySelectorAll('form')).indexOf(form) : -1;
      const formId = form
        ? [
            form.id,
            form.getAttribute('name'),
            form.getAttribute('data-testid'),
            form.getAttribute('action'),
            'form-' + formOrder
          ].filter(Boolean).join('|')
        : '';
      const formName = form?.getAttribute('name') ?? '';
      const formLabel = form?.getAttribute('aria-label') || textForIds(form?.getAttribute('aria-labelledby') ?? null);
      const section = control.closest('fieldset, section, [role="group"], [data-testid*="section"]');
      const sectionLabel = section?.querySelector('legend, h1, h2, h3, [role="heading"]')?.textContent?.trim() ||
        section?.getAttribute('aria-label') || '';
      const step = control.closest('[aria-current="step"], [role="tabpanel"], [data-step], [data-step-id], [data-testid*="step"], [data-automation-id*="step"]');
      const stepLabel = step?.getAttribute('aria-label') ||
        textForIds(step?.getAttribute('aria-labelledby') ?? null) ||
        step?.querySelector('h1, h2, h3, h4, [role="heading"]')?.textContent?.trim() ||
        step?.getAttribute('data-step-label') || '';
        const stepId = step
          ? [step.getAttribute('data-step-id'), step.id, step.getAttribute('data-testid'),
              step.getAttribute('data-automation-id'), step.getAttribute('data-step')]
              .find((value) => Boolean(value?.trim())) ?? ''
          : '';
      const repeaterItemSelector = '[data-repeat-item], [data-repeater-item], [data-repeatable-item], [data-testid*="repeater-item"], [data-automation-id*="repeaterItem"]';
      const repeaterItem = control.closest(repeaterItemSelector);
      const repeaterGroup = repeaterItem?.closest('[data-repeat-group], [data-repeater], [data-testid*="repeater"], [data-automation-id*="repeater"]');
      const repeaterId = repeaterGroup
        ? [repeaterGroup.getAttribute('data-repeat-group'), repeaterGroup.getAttribute('data-repeater'), repeaterGroup.id,
            repeaterGroup.getAttribute('data-testid'), repeaterGroup.getAttribute('data-automation-id')]
            .find((value) => Boolean(value?.trim())) ?? ''
        : '';
      const repeaterSiblings = repeaterItem?.parentElement
        ? Array.from(repeaterItem.parentElement.children).filter((item) => item.matches(repeaterItemSelector))
        : [];
      const repeaterItemAttributes = ['data-key', 'data-id', 'data-repeat-item', 'data-repeater-item', 'data-testid', 'data-automation-id'];
      const stableRepeaterItemId = repeaterItem
        ? [
            ...repeaterItemAttributes.map((attribute) => repeaterItem.getAttribute(attribute)),
            repeaterItem.id
          ].find((value) => Boolean(value?.trim()) &&
            !['true', 'false'].includes(value?.trim().toLowerCase() ?? '') &&
            repeaterSiblings.filter((sibling) => [
              ...repeaterItemAttributes.map((attribute) => sibling.getAttribute(attribute)),
              sibling.id
            ].some((candidate) => candidate === value)).length === 1) ?? ''
        : '';
      const repeaterItemId = stableRepeaterItemId || (repeaterItem
        ? 'unkeyed-item-' + repeaterSiblings.indexOf(repeaterItem)
        : '');
      const repeaterItemStable = !repeaterItem || Boolean(stableRepeaterItemId);
      const ariaLabelledBy = control.getAttribute('aria-labelledby') ?? '';
      const ariaDescribedBy = control.getAttribute('aria-describedby') ?? '';
      const group = control.closest('fieldset, [role="group"], [role="radiogroup"], [role="menu"], [role="menubar"]');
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
      const label = control.getAttribute('aria-label')?.trim() ||
        textForIds(ariaLabelledBy).trim() ||
        (control.closest('label')?.textContent ?? '').replace(/\s+/g, ' ').trim() ||
        control.getAttribute('title')?.trim() ||
        (role === 'radio' || role === 'checkbox' || role === 'menuitemradio' || role === 'menuitemcheckbox' ||
          role === 'switch' || role === 'combobox' || role === 'listbox'
          ? (control.innerText || control.textContent || '').replace(/\s+/g, ' ').trim()
          : '');
      const description = textForIds(ariaDescribedBy) || control.getAttribute('aria-description') || '';
      const groupName = control.getAttribute('name') || group?.id ||
        group?.getAttribute('data-field-id') || container?.getAttribute('data-field-id') ||
        container?.getAttribute('data-testid') || control.id || 'junkie-group-' + index;
      const roots = [...new Set([
        ...[control.getAttribute('aria-controls'), control.getAttribute('aria-owns')]
          .filter(Boolean).flatMap((value) => (value ?? '').split(/\s+/))
          .map((id) => findById(id)).filter((item): item is HTMLElement => item instanceof HTMLElement),
        ...(role === 'listbox' ? [control] : [])
      ])];
      const options = [...new Set(roots)].flatMap((root) => [
        ...(root.matches('[role="option"]') ? [root] : []),
        ...Array.from(root.querySelectorAll('[role="option"]'))
      ]).filter((option) => option.getAttribute('aria-disabled') !== 'true' &&
        option.getAttribute('aria-hidden') !== 'true');
      const multiple = control.getAttribute('aria-multiselectable') === 'true' ||
        roots.some((root) => root.getAttribute('aria-multiselectable') === 'true') ||
        control.getAttribute('data-multi-select') === 'true' ||
        container?.getAttribute('data-multi-select') === 'true';
      const choiceOptions = options.map((option) => ({
        label: (option.getAttribute('aria-label') || option.textContent || '').replace(/\s+/g, ' ').trim(),
        value: option.getAttribute('data-value') || option.getAttribute('aria-valuetext') ||
          option.getAttribute('value') || (option.textContent || '').replace(/\s+/g, ' ').trim()
      })).filter((option) => option.label).slice(0, 1000);
      const selectedValue = [
        ...Array.from(control.querySelectorAll('[aria-selected="true"], [aria-checked="true"], [data-selected="true"]'))
          .map((item) => (item.getAttribute('aria-label') || item.textContent || '').replace(/\s+/g, ' ').trim()),
        ...options.filter((option) => option.getAttribute('aria-selected') === 'true')
          .map((option) => (option.getAttribute('aria-label') || option.textContent || '').replace(/\s+/g, ' ').trim())
      ].filter(Boolean).join(', ') || control.getAttribute('aria-valuetext')?.trim() ||
        control.getAttribute('data-value')?.trim() || '';
      const value = contentEditable
        ? (control.innerText || control.textContent || '')
        : control.getAttribute('aria-valuenow') || control.getAttribute('aria-valuetext') || '';
      const checked = control.getAttribute('aria-checked') === 'true' ||
        control.getAttribute('aria-selected') === 'true' || control.getAttribute('aria-pressed') === 'true' ||
        control.getAttribute('data-checked') === 'true';
      const required = control.getAttribute('aria-required') === 'true' ||
        group?.getAttribute('aria-required') === 'true' ||
        container?.getAttribute('aria-required') === 'true' ||
        Boolean(container?.querySelector(
          '[data-automation-id="requiredIndicator"], [data-testid*="required"], [data-test*="required"], ' +
          '[data-qa*="required"], .required-indicator, .field-required'
        ));
      const invalid = control.getAttribute('aria-invalid') === 'true' ||
        group?.getAttribute('aria-invalid') === 'true' || container?.getAttribute('aria-invalid') === 'true';
      const type = role === 'spinbutton' ? 'number' :
        role === 'slider' ? 'range' : contentEditable ? 'contenteditable' : role || 'text';
      const reviewedUid = 'maxer-question-junkie-' + index;
      control.setAttribute('data-maxer-question-uid', reviewedUid);
      control.setAttribute('data-maxer-question-type', type);
      return [{
        controlIndex: 10000 + index,
        reviewedUid,
        tagName: control.tagName.toLowerCase(),
        type,
        role,
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        inputMode: control.getAttribute('inputmode') ?? '',
        dataTestId: control.getAttribute('data-testid') ?? container?.getAttribute('data-testid') ?? '',
        dataAutomationId: control.getAttribute('data-automation-id') ?? container?.getAttribute('data-automation-id') ?? '',
        dataTest: control.getAttribute('data-test') ?? container?.getAttribute('data-test') ?? '',
        dataQa: control.getAttribute('data-qa') ?? container?.getAttribute('data-qa') ?? '',
        dataFieldId: control.getAttribute('data-field-id') ?? container?.getAttribute('data-field-id') ?? '',
        ariaLabelledBy,
        title: control.getAttribute('title') ?? '',
        description,
        optionValue: control.getAttribute('data-value') ?? '',
        label: [label, groupLabel].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
        labels: label ? [label] : [],
        ariaLabel: control.getAttribute('aria-label') ?? textForIds(ariaLabelledBy),
        placeholder: control.getAttribute('placeholder') ?? '',
        groupLabel,
        groupName,
        optionLabel: ['radio', 'checkbox', 'menuitemradio', 'menuitemcheckbox', 'switch'].includes(role) ? label : '',
        ariaPressed: control.getAttribute('aria-pressed') ?? '',
        selectedValue,
        choices: choiceOptions.map((option) => option.label),
        choiceValues: choiceOptions.map((option) => option.value),
        optionsComplete: !['combobox', 'listbox'].includes(role) || (() => {
          const reportedSizes = [
            ...roots.map((root) => Number(root.getAttribute('aria-setsize') || root.getAttribute('data-total-count'))),
            ...options.map((option) => Number(option.getAttribute('aria-setsize')))
          ].filter((size) => Number.isInteger(size) && size > 0);
          return choiceOptions.length > 0 && reportedSizes.length > 0 &&
            Math.max(...reportedSizes) === choiceOptions.length && options.length <= 1000;
        })(),
        multiple: control.getAttribute('aria-multiselectable') === 'true' ||
          roots.some((root) => root.getAttribute('aria-multiselectable') === 'true') ||
          control.getAttribute('data-multi-select') === 'true' ||
          container?.getAttribute('data-multi-select') === 'true',
        required,
        answered: ['radio', 'checkbox', 'menuitemradio', 'menuitemcheckbox', 'switch'].includes(role) ? checked :
          role === 'combobox' || role === 'listbox' ? Boolean(selectedValue) : Boolean(value.trim()),
        invalid,
        value,
        checked,
        contentEditable,
        multiline: contentEditable || control.getAttribute('aria-multiline') === 'true',
        visible,
        disabled,
        readOnly,
        frameUrl: location.href,
        formId,
        formName,
        formLabel,
        sectionLabel,
        stepLabel,
        stepId,
        repeaterId,
        repeaterItemId,
        repeaterItemStable
      }];
    })
  );
  const controls: BrowserQuestionControl[] = [...nativeControls, ...customControls];

  for (const control of controls) {
    if (control.tagName.toLowerCase() === 'input' && control.type.toLowerCase() === 'text' &&
        (isConfirmedLocationAutocompleteControl(control) ||
          isConfirmedPhoneCountryControl({ ...control, role: 'combobox' }))) {
      control.role = 'combobox';
      control.answered = Boolean(control.selectedValue?.trim());
    }
  }

  if (schema) {
    let schemaMatches = 0;
    for (const control of controls) {
      const names = [control.name, control.id].filter(Boolean);
      const matches = schema.fields.filter((field) => names.includes(field.name));
      if (matches.length !== 1) continue;
      const schemaField = matches[0];
      if (!schemaField) continue;
      control.required ||= schemaField.required;
      if (!control.choices?.length && schemaField.options.length) control.choices = schemaField.options;
      if (schemaField.options.length && control.tagName === 'input' && control.type === 'text') {
        control.role = 'combobox';
      }
      schemaMatches += 1;
    }
    recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'Greenhouse schema matched DOM controls', {
      matchedControls: schemaMatches,
      scannedControls: controls.length
    });
  }

  const initialQuestions = buildBrowserApplicationQuestions(controls, session.details.employerName);
  for (const question of initialQuestions) {
    if (question.voluntaryDisclosure !== true || question.kind !== 'single-choice' || question.options.length) continue;
    for (const identity of question.controlIdentities) {
      if (!identity.reviewedUid) continue;
      const control = controls.find((item) => item.reviewedUid === identity.reviewedUid);
      if (!control || control.tagName.toLowerCase() !== 'input' ||
          control.type.toLowerCase() !== 'text' || control.role !== 'combobox') continue;
      const locator = session.page.locator('[data-maxer-question-uid="' + identity.reviewedUid + '"]');
      if (await locator.count() !== 1) continue;
      const options = await readBrowserComboboxOptionsForReview(locator);
      if (!options.length) continue;
      control.choices = options.map((option) => option.label);
      control.choiceValues = options.map((option) => option.value);
    }
  }

  const questions = buildBrowserApplicationQuestions(controls, session.details.employerName);
  const captureNativeControls: JunkieCaptureDescriptor[] = await session.page.locator('input, textarea, select').evaluateAll((elements) => {
    const helper = window.__maxerBrowserPageHelpers;
    const scanned = helper?.scanControls('input, textarea, select') ?? [];
    const controls = [...new Set([...elements, ...scanned])];
    return controls.flatMap((element, index) => {
      if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement ||
          element instanceof HTMLSelectElement)) return [];
      const control = element;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      const root = control.getRootNode() as Document | ShadowRoot;
      const findById = (id: string) => root.getElementById(id) ?? document.getElementById(id);
      const textForIds = (value: string | null) => (value ?? '').split(/\s+/)
        .filter(Boolean).map((id) => findById(id)?.textContent ?? '').join(' ');
      const ariaLabelledBy = control.getAttribute('aria-labelledby') ?? '';
      const ariaDescribedBy = control.getAttribute('aria-describedby') ?? '';
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const group = control.closest('fieldset, [role="group"], [role="radiogroup"]');
      const container = control.closest(
        '[data-automation-id="formField"], [data-testid*="field"], [data-testid*="question"], ' +
        '[data-test*="field"], [data-qa*="field"], [data-field], [data-field-id], ' +
        '.field, .form-field, .form-group, .application-field, .application-question'
      );
      const groupLabel = group?.querySelector('legend')?.textContent?.trim() ||
        group?.getAttribute('aria-label') || textForIds(group?.getAttribute('aria-labelledby') ?? null) ||
        container?.querySelector(
          '[data-automation-id="prompt"], [data-automation-id="label"], [data-testid*="label"], label, legend'
        )?.textContent?.trim() || '';
      const label = [
        control.getAttribute('aria-label'),
        textForIds(ariaLabelledBy),
        labels.join(' '),
        (control.closest('label')?.textContent ?? '').trim(),
        control.getAttribute('title'),
        groupLabel
      ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
      const style = getComputedStyle(control);
      const rect = control.getBoundingClientRect();
      const visible = type !== 'hidden' && control.getClientRects().length > 0 &&
        style.display !== 'none' && style.visibility !== 'hidden' &&
        control.getAttribute('aria-hidden') !== 'true' && !control.closest('[aria-hidden="true"]');
      const shadowHostPath: string[] = [];
      let tree: Node = control.getRootNode();
      while (tree instanceof ShadowRoot) {
        const host = tree.host;
        shadowHostPath.unshift(host.tagName.toLowerCase() + (host.id ? '#' + host.id : ''));
        tree = host.getRootNode();
      }
      const selectedOptions = control instanceof HTMLSelectElement
        ? Array.from(control.selectedOptions)
        : [];
      const datalist = control instanceof HTMLInputElement && control.list
        ? Array.from(control.list.options)
        : [];
      const comboboxContainer = control.closest(
        '[role="combobox"], [aria-haspopup="listbox"], [class*="select__container"], [class*="select__control"], ' +
        '[class*="select__input"], [data-testid*="select"], [data-testid*="combobox"], ' +
        '[data-automation-id*="select"], [data-automation-id*="combobox"]'
      );
      const isCombobox = control instanceof HTMLInputElement && control.type === 'text' && (
        control.getAttribute('role') === 'combobox' ||
        control.getAttribute('aria-haspopup') === 'listbox' ||
        Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
        control.hasAttribute('aria-expanded') ||
        ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
        Boolean(comboboxContainer)
      );
      const comboboxRoots = isCombobox
        ? [...new Set([
            ...[control.getAttribute('aria-controls'), control.getAttribute('aria-owns')]
              .filter(Boolean).flatMap((value) => (value ?? '').split(/\s+/))
              .map((id) => findById(id))
              .filter((item): item is HTMLElement => item instanceof HTMLElement),
            ...(comboboxContainer ? [comboboxContainer] : [])
          ])]
        : [];
      const comboboxOptions = comboboxRoots.flatMap((root) => [
        ...(root.matches('[role="option"], option') ? [root] : []),
        ...Array.from(root.querySelectorAll('[role="option"], option'))
      ]).filter((option) =>
        option.getAttribute('aria-disabled') !== 'true' && !option.hasAttribute('disabled')
      );
      const options = control instanceof HTMLSelectElement
        ? Array.from(control.options).map((option) => ({
            label: option.label || option.textContent || '',
            value: option.value,
            selected: option.selected,
            disabled: option.disabled || option.parentElement instanceof HTMLOptGroupElement &&
              (option.parentElement as HTMLOptGroupElement).disabled
          }))
        : isCombobox
          ? comboboxOptions.map((option) => ({
              label: (option.getAttribute('aria-label') || option.textContent || '').replace(/\s+/g, ' ').trim(),
              value: option.getAttribute('data-value') || option.getAttribute('value') ||
                option.getAttribute('aria-valuetext') || (option.textContent || '').replace(/\s+/g, ' ').trim(),
              selected: option.getAttribute('aria-selected') === 'true',
              disabled: option.getAttribute('aria-disabled') === 'true' || option.hasAttribute('disabled')
            })).filter((option) => option.label)
          : datalist.map((option) => ({
              label: option.label || option.value,
              value: option.value,
              selected: false,
              disabled: false
            }));
      const reportedOptionCounts = [
        ...comboboxRoots.map((root) => Number(root.getAttribute('aria-setsize') || root.getAttribute('data-total-count'))),
        ...comboboxOptions.map((option) => Number(option.getAttribute('aria-setsize')))
      ].filter((count) => Number.isInteger(count) && count > 0);
      const optionsComplete = control instanceof HTMLSelectElement || !isCombobox ||
        options.length > 0 && reportedOptionCounts.length > 0 &&
          Math.max(...reportedOptionCounts) === options.length;
      const valuePresent = control instanceof HTMLSelectElement
        ? selectedOptions.some((option) => {
            const label = (option.label || option.textContent || '').trim();
            const value = option.value.trim();
            const placeholder = /^(?:select[._\s-]*placeholder|select an option|choose an option|please select|select one)$/i;
            return !placeholder.test(label) && !placeholder.test(value) && Boolean(value || label);
          })
        : control instanceof HTMLInputElement && control.type === 'file'
          ? Boolean(control.files?.length)
          : control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(control.type)
            ? control.checked
            : Boolean(control.value.trim());
      const invalid = control.getAttribute('aria-invalid') === 'true' ||
        (control.willValidate && !control.validity.valid);
      const required = control.required || control.getAttribute('aria-required') === 'true' ||
        container?.getAttribute('aria-required') === 'true' ||
        Boolean(container?.querySelector(
          '[data-automation-id="requiredIndicator"], [data-testid*="required"], [data-test*="required"], ' +
          '[data-qa*="required"], .required-indicator, .field-required'
        ));
      const form = control.form;
      const formOrder = form ? Array.from(root.querySelectorAll('form')).indexOf(form) : -1;
      const formId = form
        ? [
            form.id,
            form.name,
            form.getAttribute('data-testid'),
            form.getAttribute('action'),
            'form-' + formOrder
          ].filter(Boolean).join('|')
        : '';
      const formLabel = form?.getAttribute('aria-label') ||
        textForIds(form?.getAttribute('aria-labelledby') ?? null);
      const section = control.closest(
        'fieldset, section, [role="group"], [data-testid*="section"], [data-automation-id*="section"]'
      );
      const sectionLabel = section?.querySelector('legend, h1, h2, h3, h4, [role="heading"]')?.textContent?.trim() ||
        section?.getAttribute('aria-label') || '';
      const step = control.closest('[aria-current="step"], [role="tabpanel"], [data-step], [data-step-id], [data-testid*="step"], [data-automation-id*="step"]');
      const stepLabel = step?.getAttribute('aria-label') ||
        textForIds(step?.getAttribute('aria-labelledby') ?? null) ||
        step?.querySelector('h1, h2, h3, h4, [role="heading"]')?.textContent?.trim() ||
        step?.getAttribute('data-step-label') || '';
        const stepId = step
          ? [step.getAttribute('data-step-id'), step.id, step.getAttribute('data-testid'),
              step.getAttribute('data-automation-id'), step.getAttribute('data-step')]
              .find((value) => Boolean(value?.trim())) ?? ''
          : '';
      const repeaterItemSelector = '[data-repeat-item], [data-repeater-item], [data-repeatable-item], [data-testid*="repeater-item"], [data-automation-id*="repeaterItem"]';
      const repeaterItem = control.closest(repeaterItemSelector);
      const repeaterGroup = repeaterItem?.closest('[data-repeat-group], [data-repeater], [data-testid*="repeater"], [data-automation-id*="repeater"]');
      const repeaterId = repeaterGroup
        ? [repeaterGroup.getAttribute('data-repeat-group'), repeaterGroup.getAttribute('data-repeater'), repeaterGroup.id,
            repeaterGroup.getAttribute('data-testid'), repeaterGroup.getAttribute('data-automation-id')]
            .find((value) => Boolean(value?.trim())) ?? ''
        : '';
      const repeaterSiblings = repeaterItem?.parentElement
        ? Array.from(repeaterItem.parentElement.children).filter((item) => item.matches(repeaterItemSelector))
        : [];
      const repeaterItemAttributes = ['data-key', 'data-id', 'data-repeat-item', 'data-repeater-item', 'data-testid', 'data-automation-id'];
      const stableRepeaterItemId = repeaterItem
        ? [
            ...repeaterItemAttributes.map((attribute) => repeaterItem.getAttribute(attribute)),
            repeaterItem.id
          ].find((value) => Boolean(value?.trim()) &&
            !['true', 'false'].includes(value?.trim().toLowerCase() ?? '') &&
            repeaterSiblings.filter((sibling) => [
              ...repeaterItemAttributes.map((attribute) => sibling.getAttribute(attribute)),
              sibling.id
            ].some((candidate) => candidate === value)).length === 1) ?? ''
        : '';
      const repeaterItemId = stableRepeaterItemId || (repeaterItem
        ? 'unkeyed-item-' + repeaterSiblings.indexOf(repeaterItem)
        : '');
      const repeaterItemStable = !repeaterItem || Boolean(stableRepeaterItemId);
      const typeSupported = !['submit', 'button', 'reset', 'image'].includes(type);
      if (!typeSupported) return [];
      return [{
        index: 60000 + index,
        reviewedUid: control.getAttribute('data-maxer-question-uid') ?? '',
        tagName,
        type,
        role: control.getAttribute('role') ||
          (control.getAttribute('aria-haspopup') === 'listbox' ? 'combobox' : ''),
        name: control.getAttribute('name') ?? '',
        id: control.id,
        autocomplete: control.getAttribute('autocomplete') ?? '',
        inputMode: control.getAttribute('inputmode') ?? '',
        label,
        ariaLabel: control.getAttribute('aria-label') ?? textForIds(ariaLabelledBy),
        ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        title: control.getAttribute('title') ?? '',
        description: textForIds(ariaDescribedBy) || control.getAttribute('aria-description') || '',
        groupName: control.getAttribute('name') || group?.id || control.id,
        groupLabel,
        optionLabel: type === 'radio' || type === 'checkbox'
          ? labels.join(' ').trim() || control.getAttribute('aria-label') || textForIds(ariaLabelledBy)
          : '',
        optionValue: type === 'radio' || type === 'checkbox' ? control.value : '',
        dataAutomationId: control.getAttribute('data-automation-id') ?? container?.getAttribute('data-automation-id') ?? '',
        dataTestId: control.getAttribute('data-testid') ?? container?.getAttribute('data-testid') ?? '',
        dataTest: control.getAttribute('data-test') ?? container?.getAttribute('data-test') ?? '',
        dataQa: control.getAttribute('data-qa') ?? container?.getAttribute('data-qa') ?? '',
        dataFieldId: control.getAttribute('data-field-id') ?? container?.getAttribute('data-field-id') ?? '',
        formId,
        formName: form?.name ?? '',
        formLabel,
        sectionLabel,
        stepLabel,
        stepId,
        frameUrl: location.href,
        repeaterId,
        repeaterItemId,
        repeaterItemStable,
        shadowHostPath,
        valuePresent,
        selectedValue: selectedOptions.map((option) => option.label || option.textContent || option.value)
          .filter(Boolean).join(', '),
        checked: control instanceof HTMLInputElement && control.checked,
        multiple: control instanceof HTMLSelectElement ? control.multiple :
          control instanceof HTMLInputElement && control.type === 'file' ? control.multiple : false,
        required,
        disabled: control.matches(':disabled'),
        readOnly: control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement
          ? control.readOnly : false,
        invalid,
        visible,
        inViewport: rect.bottom > 0 && rect.right > 0 && rect.top < innerHeight && rect.left < innerWidth,
        options,
        optionsComplete,
        accept: control instanceof HTMLInputElement && control.type === 'file' ? control.accept : '',
        ...(control instanceof HTMLInputElement && control.min ? { min: control.min } : {}),
        ...(control instanceof HTMLInputElement && control.max ? { max: control.max } : {}),
        ...(control instanceof HTMLInputElement && control.step ? { step: control.step } : {}),
        pattern: control instanceof HTMLInputElement ? control.pattern : '',
        ...((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.minLength >= 0
          ? { minLength: control.minLength } : {}),
        ...((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.maxLength >= 0
          ? { maxLength: control.maxLength } : {}),
        source: 'dom' as const
      }];
    });
  });
  const captureDescriptors: JunkieCaptureDescriptor[] = [
    ...controls.filter((control) => !['input', 'textarea', 'select'].includes(control.tagName.toLowerCase()))
      .map((control, index): JunkieCaptureDescriptor => {
        const role = (control.role ?? '').toLowerCase();
        const choices = control.choices ?? [];
        const choiceValues = control.choiceValues ?? [];
        return {
          index: control.controlIndex ?? index,
          reviewedUid: control.reviewedUid ?? '',
          tagName: control.tagName,
          type: control.type,
          role,
          name: control.name ?? '',
          id: control.id ?? '',
          autocomplete: control.autocomplete ?? '',
          label: control.label ?? '',
          ariaLabel: control.ariaLabel ?? '',
          ariaLabelledBy: control.ariaLabelledBy ?? '',
          placeholder: control.placeholder ?? '',
          title: control.title ?? '',
          description: control.description ?? '',
          groupName: control.groupName ?? '',
          groupLabel: control.groupLabel ?? '',
          ...(control.optionLabel !== undefined ? { optionLabel: control.optionLabel } : {}),
          optionValue: control.optionValue ?? '',
          dataAutomationId: control.dataAutomationId ?? '',
          dataTestId: control.dataTestId ?? '',
          dataTest: control.dataTest ?? '',
          dataQa: control.dataQa ?? '',
          dataFieldId: control.dataFieldId ?? '',
          contentEditable: control.contentEditable ?? false,
          multiline: control.multiline ?? false,
          multiple: control.multiple ?? false,
          required: control.required,
          disabled: control.disabled ?? false,
          readOnly: control.readOnly ?? false,
          value: control.value ?? '',
          ...(control.answered !== undefined ? { valuePresent: control.answered } : {}),
          selectedValue: control.selectedValue ?? '',
          checked: control.checked ?? false,
          invalid: control.invalid ?? false,
          options: choices.map((label, optionIndex) => ({
            label,
            value: choiceValues[optionIndex] ?? label,
            selected: normalizeApplicationAnswerOption(control.selectedValue ?? '') === normalizeApplicationAnswerOption(label),
            disabled: false
          })),
          optionsComplete: control.optionsComplete ??
            (!['combobox', 'listbox'].includes(role) || choices.length > 0),
          visible: control.visible !== false,
          inViewport: control.inViewport !== false,
          source: 'dom',
          frameUrl: control.frameUrl ?? pageUrl,
          formId: control.formId ?? '',
          formName: control.formName ?? '',
          formLabel: control.formLabel ?? '',
          sectionLabel: control.sectionLabel ?? '',
          stepLabel: control.stepLabel ?? '',
          stepId: control.stepId ?? '',
          repeaterId: control.repeaterId ?? '',
          repeaterItemId: control.repeaterItemId ?? '',
          ...(control.repeaterItemStable !== undefined ? { repeaterItemStable: control.repeaterItemStable } : {}),
          ...(control.shadowHostPath ? { shadowHostPath: control.shadowHostPath } : {})
        };
      }),
    ...captureNativeControls
  ];
  const capture = captureJunkieForm(captureDescriptors, {
    formIdentity: session.details.provider + ':' + pageUrl,
    captureContext: { pageUrl, mutationVersion }
  });
  recordBrowserDebug(runtime.isBrowserDebugEnabled(), 'browser', 'Junkie full-form capture completed', {
    capturedControls: capture.summary.controls,
    capturedQuestions: capture.summary.questions,
    unansweredRequired: capture.summary.unansweredRequired,
    unsupported: capture.summary.unsupported,
    reviewRequired: capture.summary.reviewRequired,
    fileUploads: capture.summary.fileUploads,
    incompleteOptionLists: capture.summary.incompleteOptionLists,
    truncated: capture.summary.truncated
  });
  const afterMutationVersion = await session.page.getMutationVersion?.().catch(() => null) ?? null;
  if (!mutationVersion || afterMutationVersion === mutationVersion) {
    session.questionCache = {
      pageUrl,
      selector: questionSelectorSignature,
      mutationVersion: mutationVersion ?? 'untracked',
      questions,
      capture
    };
  } else {
    session.questionCache = null;
  }
  return visibleQuestions(questions);
}

