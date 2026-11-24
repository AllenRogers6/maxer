import { createHash } from 'node:crypto';
import { classifyJunkieControl } from './classify.js';
import { normalizeJunkieText, normalizeJunkieOption } from './normalize.js';
import { analyzeJunkieQuestion } from './intent.js';
import {
  buildApplicationQuestionIdentity,
  type ApplicationQuestionIdentityTrust,
  type ApplicationQuestionStructuralTrust
} from '../application-question-identity.js';
import type {
  JunkieControlAssessment,
  JunkieControlDescriptor,
  JunkieQuestionKind,
  JunkieRiskLevel,
  JunkieWidget
} from './types.js';

export type JunkieCaptureSource = 'dom' | 'schema' | 'adapter' | 'accessibility' | 'autocomplete';
export type JunkieFieldState =
  | 'ready'
  | 'review-required'
  | 'answered'
  | 'invalid'
  | 'blocked-sensitive'
  | 'disabled'
  | 'read-only'
  | 'hidden'
  | 'unsupported';

export interface JunkieCaptureDescriptor extends JunkieControlDescriptor {
  source?: JunkieCaptureSource;
  visible?: boolean;
  inViewport?: boolean;
  valuePresent?: boolean;
  optionLabel?: string;
  optionValue?: string;
  optionsComplete?: boolean;
  formId?: string;
  formName?: string;
  formLabel?: string;
  sectionLabel?: string;
  stepLabel?: string;
  frameUrl?: string;
  shadowHostPath?: readonly string[];
  repeaterId?: string;
  repeaterItemId?: string;
  repeaterItemStable?: boolean;
  accept?: string;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  pattern?: string;
  minLength?: number;
  inputMode?: string;
}

export interface JunkieCapturedOption {
  label: string;
  value: string;
  selected: boolean;
  disabled: boolean;
}

export interface JunkieCapturedField {
  id: string;
  reviewedUid: string;
  fingerprint: string;
  identityStable: boolean;
  ambiguousIdentity: boolean;
  index: number;
  tagName: string;
  type: string;
  role: string;
  widget: JunkieWidget;
  questionKind: JunkieQuestionKind;
  prompt: string;
  normalizedPrompt: string;
  label: string;
  ariaLabel: string;
  description: string;
  autocomplete: string;
  name: string;
  controlId: string;
  dataFieldId: string;
  dataAutomationId: string;
  dataTestId: string;
  dataTest: string;
  dataQa: string;
  groupName: string;
  groupLabel: string;
  optionLabel: string;
  optionValue: string;
  formId: string;
  formName: string;
  formLabel: string;
  sectionLabel: string;
  stepLabel: string;
  stepId: string;
  frameUrl: string;
  shadowHostPath: string[];
  repeaterId: string;
  repeaterItemId: string;
  repeaterItemStable: boolean;
  source: JunkieCaptureSource;
  visible: boolean;
  inViewport: boolean;
  required: boolean;
  disabled: boolean;
  readOnly: boolean;
  answered: boolean;
  invalid: boolean;
  checked: boolean;
  selected: boolean;
  currentValuePresent: boolean;
  sensitive: boolean;
  requiresReview: boolean;
  confidence: number;
  state: JunkieFieldState;
  options: JunkieCapturedOption[];
  optionsComplete: boolean;
  optionsTruncated: boolean;
  accept: string;
  min: string | number | undefined;
  max: string | number | undefined;
  step: string | number | undefined;
  pattern: string;
  minLength: number | undefined;
  maxLength: number | undefined;
  inputMode: string;
  captureIssues: string[];
  assessment: JunkieControlAssessment;
}

export interface JunkieCapturedQuestion {
  id: string;
  fingerprint: string;
  structuralKey: string;
  semanticKey: string;
  identityTrust: ApplicationQuestionIdentityTrust;
  structuralIdentityTrust: ApplicationQuestionStructuralTrust;
  prompt: string;
  normalizedPrompt: string;
  widget: JunkieWidget;
  questionKind: JunkieQuestionKind;
  intent: JunkieControlAssessment['analysis']['intent'];
  risk: JunkieRiskLevel;
  confidence: number;
  controlIds: string[];
  options: JunkieCapturedOption[];
  optionsComplete: boolean;
  ambiguousOptions: boolean;
  required: boolean;
  answered: boolean;
  invalid: boolean;
  sensitive: boolean;
  requiresReview: boolean;
  profileField: JunkieControlAssessment['profileField'];
  eligibleForConfirmedProfile: boolean;
  eligibleForReviewedAnswer: boolean;
  captureIssues: string[];
  assessment: JunkieControlAssessment;
}

export type JunkieDispositionStatus =
  | 'listed'
  | 'auto-handled'
  | 'blocked'
  | 'unsupported'
  | 'ignored';

export type JunkieDispositionReason =
  | 'included-in-question'
  | 'answer-applied-and-verified'
  | 'capture-limit-exceeded'
  | 'sensitive-control'
  | 'hidden-control'
  | 'disabled-control'
  | 'read-only-control'
  | 'unsupported-widget'
  | 'question-not-generated';

export interface JunkieControlDisposition {
  captureIndex: number;
  controlFingerprint: string;
  fieldId: string | null;
  questionId: string | null;
  status: JunkieDispositionStatus;
  reason: JunkieDispositionReason;
}

export interface JunkieCaptureContext {
  pageUrl: string;
  mutationVersion: string | null;
  fingerprint: string;
}

export interface JunkieCaptureSummary {
  controls: number;
  detectedControls: number;
  dispositionCounts: {
    total: number;
    listed: number;
    autoHandled: number;
    blocked: number;
    unsupported: number;
    ignored: number;
  };
  questions: number;
  visible: number;
  hidden: number;
  disabled: number;
  supported: number;
  unsupported: number;
  required: number;
  unansweredRequired: number;
  answered: number;
  invalid: number;
  sensitive: number;
  reviewRequired: number;
  ready: number;
  fileUploads: number;
  incompleteOptionLists: number;
  ambiguousIdentities: number;
  ambiguousOptions: number;
  omittedControls: number;
  controlsTruncated: boolean;
  truncated: boolean;
}

export interface JunkieFormSnapshot {
  version: 1;
  fingerprint: string;
  formIdentity: string;
  captureContext: JunkieCaptureContext | null;
  fields: JunkieCapturedField[];
  questions: JunkieCapturedQuestion[];
  dispositions: JunkieControlDisposition[];
  summary: JunkieCaptureSummary;
}

export interface JunkieCaptureOptions {
  formIdentity?: string;
  maxControls?: number;
  maxOptionsPerControl?: number;
  captureContext?: {
    pageUrl: string;
    mutationVersion: string | null;
  };
}

const HASH_LENGTH = 24;
const DEFAULT_MAX_CONTROLS = 2000;
const DEFAULT_MAX_OPTIONS = 1000;

function hash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, HASH_LENGTH);
}

function text(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 2000);
}

function stableIdentity(input: JunkieCaptureDescriptor): string {
  const values = [
    input.name,
    input.id,
    input.dataFieldId,
    input.dataAutomationId,
    input.dataTestId,
    input.dataTest,
    input.dataQa,
    input.schemaName,
    input.repeaterItemId,
    input.groupName && !/^junkie-group-\d+$/i.test(input.groupName) ? input.groupName : ''
  ].map(text).filter(Boolean);
  return values.join('|');
}

function stateFor(input: {
  visible: boolean;
  disabled: boolean;
  readOnly: boolean;
  supported: boolean;
  sensitive: boolean;
  invalid: boolean;
  answered: boolean;
  requiresReview: boolean;
}): JunkieFieldState {
  if (!input.visible) return 'hidden';
  if (input.disabled) return 'disabled';
  if (input.readOnly) return 'read-only';
  if (input.sensitive) return 'blocked-sensitive';
  if (!input.supported) return 'unsupported';
  if (input.invalid) return 'invalid';
  if (input.answered) return 'answered';
  if (input.requiresReview) return 'review-required';
  return 'ready';
}

function optionLabelFor(input: JunkieCaptureDescriptor): string {
  return text(input.optionLabel || input.label || input.ariaLabel || '');
}

function isPlaceholderValue(value: string | undefined): boolean {
  return ['selectplaceholder', 'selectanoption', 'chooseanoption', 'pleaseselect', 'selectone']
    .includes(normalizeJunkieOption(value ?? ''));
}

function captureOptions(
  input: JunkieCaptureDescriptor,
  maximum: number
): { options: JunkieCapturedOption[]; truncated: boolean; complete: boolean } {
  const source = input.options ?? [];
  const options = source.slice(0, maximum).map((option) => ({
    label: text(option.label),
    value: text(option.value ?? option.label),
    selected: option.selected === true,
    disabled: option.disabled === true
  })).filter((option) => option.label || option.value);
  return {
    options,
    truncated: source.length > maximum,
    complete: input.optionsComplete !== false && source.length <= maximum
  };
}

function questionGroups(fields: readonly JunkieCapturedField[]): JunkieCapturedQuestion[] {
  const groups = new Map<string, JunkieCapturedField[]>();
  for (const field of fields) {
    const choiceGroup = (field.widget === 'radio' || field.widget === 'checkbox') && field.groupName;
    const scope = [
      field.formId,
      field.frameUrl,
      field.stepLabel,
      field.stepId,
      field.sectionLabel,
      field.repeaterId,
      field.repeaterItemId
    ].map(text).filter(Boolean).join(':');
    const key = choiceGroup
      ? [scope, field.widget, field.groupName].join(':')
      : 'field:' + field.id;
    const group = groups.get(key) ?? [];
    group.push(field);
    groups.set(key, group);
  }

  const groupedQuestions = [...groups.entries()].map(([key, controls]) => {
    const first = controls[0]!;
    const groupedCheckboxes = first.widget === 'checkbox' && controls.length > 1;
    const questionKind: JunkieQuestionKind = groupedCheckboxes ? 'multi-select' : first.questionKind;
    const prompt = text(first.groupLabel || first.prompt);
    const options = first.widget === 'radio' || first.widget === 'checkbox'
      ? controls.map((control) => ({
          label: control.optionLabel || control.label || control.ariaLabel,
          value: control.optionValue || control.options[0]?.value || control.optionLabel || control.label,
          selected: control.checked || control.selected,
          disabled: control.disabled
        })).filter((option) => option.label || option.value)
      : controls.flatMap((control) => control.options);
    const optionSignatures = new Map<string, string>();
    let ambiguousOptions = false;
    for (const option of options) {
      const signature = normalizeJunkieOption(option.label);
      const previous = optionSignatures.get(signature);
      if (signature && previous !== undefined && previous !== option.value) ambiguousOptions = true;
      if (signature && previous === undefined) optionSignatures.set(signature, option.value);
    }
    const optionsComplete = controls.every((control) => control.optionsComplete);
    const ambiguousIdentity = controls.some((control) => control.ambiguousIdentity);
    const sensitive = controls.some((control) => control.sensitive);
    const invalid = controls.some((control) => control.invalid);
    const answered = first.widget === 'radio' || first.widget === 'checkbox'
      ? controls.some((control) => control.checked || control.selected)
      : controls.some((control) => control.answered);
    const required = controls.some((control) => control.required);
    const requiresReview = controls.some((control) => control.requiresReview) ||
      ambiguousIdentity || ambiguousOptions || !optionsComplete;
    const normalizedPrompt = normalizeJunkieText(prompt);
    const assessment = {
      ...first.assessment,
      prompt,
      normalizedPrompt,
      questionKind,
      analysis: analyzeJunkieQuestion(
        [prompt, ...controls.map((control) => control.description)].filter(Boolean).join(' '),
        questionKind,
        { multiple: groupedCheckboxes || controls.some((control) => control.options.length > 1), profileField: first.assessment.profileField, inputType: first.type }
      ),
      required,
      answered,
      invalid,
      sensitive,
      requiresReview
    };
    const identity = stableIdentityFromFields(controls);
    const fingerprint = hash([
      first.formId,
      first.frameUrl,
      first.stepLabel,
      first.stepId,
      first.sectionLabel,
      first.repeaterId,
      first.repeaterItemId,
      identity || key,
      normalizedPrompt,
      questionKind,
      options.map((option) => [normalizeJunkieOption(option.label), option.value])
    ]);
    const allControlReady = controls.every((control) =>
      control.visible && !control.disabled && !control.readOnly &&
      control.widget !== 'unsupported' && !control.sensitive && !control.invalid &&
      !control.answered && !control.ambiguousIdentity
    );
    const supported = controls.every((control) => control.widget !== 'unsupported');
    const formatSupported = questionKind !== 'unknown' && questionKind !== 'file';
    const choicesSafe = optionsComplete && !ambiguousOptions &&
      (options.length > 0 || !['single-choice', 'multi-select'].includes(questionKind));
    const eligibleForReviewedAnswer = allControlReady && supported && formatSupported &&
      !sensitive && choicesSafe && first.confidence >= 75;
    const eligibleForConfirmedProfile = eligibleForReviewedAnswer &&
      !requiresReview && controls.every((control) => Boolean(control.assessment.profileField)) &&
      controls.every((control) => control.assessment.profileField === first.assessment.profileField);
    const captureIssues = [...new Set([
      ...controls.flatMap((control) => control.captureIssues),
      ...(ambiguousIdentity ? ['Control identity is not unique or stable.'] : []),
      ...(ambiguousOptions ? ['Two options have the same label but different values.'] : []),
      ...(!optionsComplete ? ['The available option list is incomplete.'] : []),
      ...(!prompt ? ['No accessible question prompt was found.'] : []),
      ...(!supported ? ['At least one control in this question uses an unsupported widget.'] : [])
    ])];
    return {
      id: 'junkie-question-' + fingerprint,
      fingerprint,
      prompt,
      normalizedPrompt,
      widget: first.widget,
      questionKind,
      intent: assessment.analysis.intent,
      risk: assessment.analysis.risk,
      confidence: Math.min(...controls.map((control) => control.confidence)),
      controlIds: controls.map((control) => control.id),
      options,
      optionsComplete,
      ambiguousOptions,
      required,
      answered,
      invalid,
      sensitive,
      requiresReview,
      profileField: first.assessment.profileField,
      eligibleForConfirmedProfile,
      eligibleForReviewedAnswer,
      captureIssues,
      assessment
    };
  });
  const questionFields = groupedQuestions.map((question) => fields.filter((field) =>
    question.controlIds.includes(field.id)
  ));
  const identities = groupedQuestions.map((question, index) => {
    const controls = questionFields[index]!;
    const first = controls[0];
    return buildApplicationQuestionIdentity({
      prompt: question.prompt,
      answerKind: question.questionKind,
      options: question.options.map((option) => ({ label: option.label, value: option.value })),
      scope: [
        first?.formId ?? '', first?.frameUrl ?? '', first?.stepId || first?.stepLabel || '',
        first?.sectionLabel ?? '', first?.repeaterId ?? '', first?.repeaterItemId ?? ''
      ],
      structuralSignals: controls.flatMap((field) => [
        field.name ? 'name:' + field.name : '',
        field.controlId ? 'id:' + field.controlId : '',
        field.groupName ? 'name:' + field.groupName : '',
        field.dataFieldId ? 'field:' + field.dataFieldId : '',
        field.dataAutomationId ? 'automation:' + field.dataAutomationId : '',
        field.dataTestId ? 'testid:' + field.dataTestId : '',
        field.dataTest ? 'test:' + field.dataTest : '',
        field.dataQa ? 'qa:' + field.dataQa : ''
      ].filter(Boolean)),
      repeaterItemStable: controls.every((field) => field.repeaterItemStable)
    });
  });
  const semanticCounts = new Map<string, number>();
  for (const identity of identities) {
    semanticCounts.set(identity.semanticKey, (semanticCounts.get(identity.semanticKey) ?? 0) + 1);
  }
  return groupedQuestions.map((question, index) => {
    const controls = questionFields[index]!;
    const first = controls[0];
    return {
      ...question,
      ...buildApplicationQuestionIdentity({
        prompt: question.prompt,
        answerKind: question.questionKind,
        options: question.options.map((option) => ({ label: option.label, value: option.value })),
        scope: [
          first?.formId ?? '', first?.frameUrl ?? '', first?.stepId || first?.stepLabel || '',
          first?.sectionLabel ?? '', first?.repeaterId ?? '', first?.repeaterItemId ?? ''
        ],
        structuralSignals: controls.flatMap((field) => [
          field.name ? 'name:' + field.name : '',
          field.controlId ? 'id:' + field.controlId : '',
          field.groupName ? 'name:' + field.groupName : '',
          field.dataFieldId ? 'field:' + field.dataFieldId : '',
          field.dataAutomationId ? 'automation:' + field.dataAutomationId : '',
          field.dataTestId ? 'testid:' + field.dataTestId : '',
          field.dataTest ? 'test:' + field.dataTest : '',
          field.dataQa ? 'qa:' + field.dataQa : ''
        ].filter(Boolean)),
        repeaterItemStable: controls.every((field) => field.repeaterItemStable),
        duplicateSemanticIdentity: (semanticCounts.get(identities[index]!.semanticKey) ?? 0) > 1
      })
    };
  });
}

function stableIdentityFromFields(fields: readonly JunkieCapturedField[]): string {
  return fields.map((field) => [
    field.formId,
    field.frameUrl,
    field.stepLabel,
    field.stepId,
    field.sectionLabel,
    field.repeaterId,
    field.repeaterItemId,
    field.name,
    field.controlId,
    field.groupName,
    field.optionLabel
  ].filter(Boolean).join('|')).join('||');
}

function controlDispositions(
  controls: readonly JunkieCaptureDescriptor[],
  fields: readonly JunkieCapturedField[],
  questions: readonly JunkieCapturedQuestion[],
  formIdentity: string
): JunkieControlDisposition[] {
  const questionByControlId = new Map<string, string>();
  for (const question of questions) {
    for (const controlId of question.controlIds) questionByControlId.set(controlId, question.id);
  }

  return controls.map((control, captureIndex) => {
    const field = fields[captureIndex];
    if (!field) {
      return {
        captureIndex,
        controlFingerprint: hash([
          formIdentity,
          captureIndex,
          stableIdentity(control),
          control.tagName,
          control.type,
          normalizeJunkieText(control.label || control.ariaLabel || control.name || control.id || '')
        ]),
        fieldId: null,
        questionId: null,
        status: 'blocked',
        reason: 'capture-limit-exceeded'
      };
    }

    const questionId = questionByControlId.get(field.id) ?? null;
    const base = {
      captureIndex,
      controlFingerprint: field.fingerprint,
      fieldId: field.id,
      questionId
    };

    if (!questionId) return { ...base, status: 'ignored', reason: 'question-not-generated' };
    if (field.sensitive) return { ...base, status: 'blocked', reason: 'sensitive-control' };
    if (!field.visible) return { ...base, status: 'blocked', reason: 'hidden-control' };
    if (field.disabled) return { ...base, status: 'blocked', reason: 'disabled-control' };
    if (field.readOnly) return { ...base, status: 'blocked', reason: 'read-only-control' };
    if (field.widget === 'unsupported') return { ...base, status: 'unsupported', reason: 'unsupported-widget' };
    return { ...base, status: 'listed', reason: 'included-in-question' };
  });
}

export function captureJunkieForm(
  controls: readonly JunkieCaptureDescriptor[],
  options: JunkieCaptureOptions = {}
): JunkieFormSnapshot {
  const maxControls = options.maxControls ?? DEFAULT_MAX_CONTROLS;
  const maxOptions = options.maxOptionsPerControl ?? DEFAULT_MAX_OPTIONS;
  if (!Number.isInteger(maxControls) || maxControls < 1 || maxControls > 10000) {
    throw new RangeError('Junkie maxControls must be an integer between 1 and 10000.');
  }
  if (!Number.isInteger(maxOptions) || maxOptions < 1 || maxOptions > 5000) {
    throw new RangeError('Junkie maxOptionsPerControl must be an integer between 1 and 5000.');
  }
  const formIdentity = text(options.formIdentity) || 'unidentified-form';
  const captureContext = options.captureContext
    ? {
        pageUrl: text(options.captureContext.pageUrl),
        mutationVersion: options.captureContext.mutationVersion,
        fingerprint: hash([
          formIdentity,
          text(options.captureContext.pageUrl),
          options.captureContext.mutationVersion
        ])
      }
    : null;
  if (options.captureContext && !captureContext?.pageUrl) {
    throw new RangeError('Junkie captureContext requires a page URL.');
  }
  const omittedControls = Math.max(0, controls.length - maxControls);
  const seenIds = new Map<string, number>();
  const fields = controls.slice(0, maxControls).map((control, index): JunkieCapturedField => {
    const assessment = classifyJunkieControl(control);
    const prompt = text(assessment.prompt || control.groupLabel || control.label || control.ariaLabel ||
      control.placeholder || control.title || control.name || control.id);
    const visible = control.visible !== false;
    const disabled = control.disabled === true;
    const currentValuePresent = control.valuePresent ?? Boolean(control.value?.trim());
    const answered = Boolean(control.checked || control.selected ||
      control.selectedValue?.trim() && !isPlaceholderValue(control.selectedValue) || currentValuePresent);
    const source = control.source ?? 'dom';
    const identity = stableIdentity(control);
    const identityStable = Boolean(identity) && control.repeaterItemStable !== false;
    const baseFingerprint = hash([
      formIdentity,
      control.formId || '',
      control.frameUrl || '',
      control.stepLabel || '',
      control.stepId || '',
      control.sectionLabel || '',
      control.repeaterId || '',
      control.repeaterItemId || '',
      identity || [control.frameUrl, control.sectionLabel, prompt, control.tagName, control.type, index].join('|'),
      control.tagName,
      control.type,
      control.role,
      normalizeJunkieText(prompt),
      control.optionLabel || '',
      control.optionValue || ''
    ]);
    const duplicateCount = (seenIds.get(baseFingerprint) ?? 0) + 1;
    seenIds.set(baseFingerprint, duplicateCount);
    const fingerprint = duplicateCount === 1 ? baseFingerprint : hash([baseFingerprint, duplicateCount]);
    const ambiguousIdentity = !identityStable || duplicateCount > 1;
    const capturedOptions = captureOptions(control, maxOptions);
    const captureIssues = [
      ...(!prompt ? ['No accessible label or question prompt was found.'] : []),
      ...(!identityStable ? ['No stable field identifier was exposed.'] : []),
      ...(duplicateCount > 1 ? ['Multiple controls expose the same field identity.'] : []),
      ...(!capturedOptions.complete ? ['The full option list was not available during capture.'] : []),
      ...(capturedOptions.truncated ? ['The option list exceeded the configured capture limit.'] : [])
    ];
    const sensitive = assessment.sensitive;
    const requiresReview = assessment.requiresReview || ambiguousIdentity ||
      !capturedOptions.complete || !prompt;
    const state = stateFor({
      visible,
      disabled,
      readOnly: control.readOnly === true,
      supported: assessment.widget !== 'unsupported',
      sensitive,
      invalid: control.invalid === true,
      answered,
      requiresReview
    });
    return {
      id: 'junkie-field-' + fingerprint,
      reviewedUid: text(control.reviewedUid),
      fingerprint,
      identityStable,
      ambiguousIdentity,
      index: control.index ?? index,
      tagName: control.tagName.toLowerCase(),
      type: (control.type ?? '').toLowerCase(),
      role: (control.role ?? '').toLowerCase(),
      widget: assessment.widget,
      questionKind: assessment.questionKind,
      prompt,
      normalizedPrompt: assessment.normalizedPrompt,
      label: text(control.label),
      ariaLabel: text(control.ariaLabel),
      description: text(control.description),
      autocomplete: text(control.autocomplete),
      name: text(control.name),
      controlId: text(control.id),
      dataFieldId: text(control.dataFieldId),
      dataAutomationId: text(control.dataAutomationId),
      dataTestId: text(control.dataTestId),
      dataTest: text(control.dataTest),
      dataQa: text(control.dataQa),
      groupName: text(control.groupName),
      groupLabel: text(control.groupLabel),
      optionLabel: optionLabelFor(control),
      optionValue: text(control.optionValue),
      formId: text(control.formId),
      formName: text(control.formName),
      formLabel: text(control.formLabel),
      sectionLabel: text(control.sectionLabel),
      stepLabel: text(control.stepLabel),
      stepId: text(control.stepId),
      frameUrl: text(control.frameUrl),
      shadowHostPath: (control.shadowHostPath ?? []).map(text).filter(Boolean).slice(0, 12),
      repeaterId: text(control.repeaterId),
      repeaterItemId: text(control.repeaterItemId),
      repeaterItemStable: control.repeaterItemStable !== false,
      source,
      visible,
      inViewport: control.inViewport !== false,
      required: control.required === true,
      disabled,
      readOnly: control.readOnly === true,
      answered,
      invalid: control.invalid === true,
      checked: control.checked === true,
      selected: control.selected === true,
      currentValuePresent,
      sensitive,
      requiresReview,
      confidence: assessment.confidence,
      state,
      options: capturedOptions.options,
      optionsComplete: capturedOptions.complete,
      optionsTruncated: capturedOptions.truncated,
      accept: text(control.accept),
      min: control.min,
      max: control.max,
      step: control.step,
      pattern: text(control.pattern),
      minLength: control.minLength,
      maxLength: control.maxLength,
      inputMode: text(control.inputMode),
      captureIssues,
      assessment
    };
  });
  const questions = questionGroups(fields);
  const dispositions = controlDispositions(controls, fields, questions, formIdentity);
  const dispositionCounts = {
    total: dispositions.length,
    listed: dispositions.filter((item) => item.status === 'listed').length,
    autoHandled: dispositions.filter((item) => item.status === 'auto-handled').length,
    blocked: dispositions.filter((item) => item.status === 'blocked').length,
    unsupported: dispositions.filter((item) => item.status === 'unsupported').length,
    ignored: dispositions.filter((item) => item.status === 'ignored').length
  };
  const summary: JunkieCaptureSummary = {
    controls: fields.length,
    detectedControls: controls.length,
    dispositionCounts,
    questions: questions.length,
    visible: fields.filter((field) => field.visible).length,
    hidden: fields.filter((field) => !field.visible).length,
    disabled: fields.filter((field) => field.disabled).length,
    supported: fields.filter((field) => field.widget !== 'unsupported').length,
    unsupported: fields.filter((field) => field.widget === 'unsupported').length,
    required: questions.filter((question) => question.required).length,
    unansweredRequired: questions.filter((question) => question.required && !question.answered).length,
    answered: questions.filter((question) => question.answered).length,
    invalid: questions.filter((question) => question.invalid).length,
    sensitive: questions.filter((question) => question.sensitive).length,
    reviewRequired: questions.filter((question) => question.requiresReview).length,
    ready: questions.filter((question) => question.eligibleForReviewedAnswer).length,
    fileUploads: fields.filter((field) => field.widget === 'file-upload').length,
    incompleteOptionLists: questions.filter((question) => !question.optionsComplete).length,
    ambiguousIdentities: fields.filter((field) => field.ambiguousIdentity).length,
    ambiguousOptions: questions.filter((question) => question.ambiguousOptions).length,
    omittedControls,
    controlsTruncated: omittedControls > 0,
    truncated: omittedControls > 0 || fields.some((field) => field.optionsTruncated) ||
      questions.some((question) => !question.optionsComplete)
  };
  const fingerprint = hash([
    formIdentity,
    questions.map((question) => question.fingerprint),
    summary.omittedControls
  ]);
  if (dispositions.length !== controls.length ||
      new Set(dispositions.map((item) => item.captureIndex)).size !== controls.length) {
    throw new Error('Junkie capture disposition invariant failed: every detected control must have exactly one disposition.');
  }
  return { version: 1, fingerprint, formIdentity, captureContext, fields, questions, dispositions, summary };
}


export interface JunkieFillTargetValidation {
  valid: boolean;
  reason?: string;
}

export function validateJunkieFillTargets(
  snapshot: JunkieFormSnapshot,
  reviewedUids: readonly string[],
  currentContext?: { pageUrl: string; mutationVersion: string | null }
): JunkieFillTargetValidation {
  if (currentContext) {
    const captured = snapshot.captureContext;
    if (!captured || captured.pageUrl !== text(currentContext.pageUrl) ||
        captured.mutationVersion !== currentContext.mutationVersion) {
      return {
        valid: false,
        reason: 'The employer form changed after this scan. Rescan the current form before filling answers.'
      };
    }
  }

  if (!reviewedUids.length || reviewedUids.length > 2000 ||
      reviewedUids.some((uid) => !uid.trim()) ||
      new Set(reviewedUids).size !== reviewedUids.length) {
    return { valid: false, reason: 'The requested controls do not have unique scan identities.' };
  }

  const fields: JunkieCapturedField[] = [];
  for (const uid of reviewedUids) {
    const matches = snapshot.fields.filter((field) => field.reviewedUid === uid);
    if (matches.length !== 1) {
      return { valid: false, reason: 'The current scan could not uniquely identify every requested control.' };
    }
    fields.push(matches[0]!);
  }

  if (fields.some((field) => !field.identityStable || field.ambiguousIdentity)) {
    return { valid: false, reason: 'At least one requested control has an unstable or ambiguous identity.' };
  }
  if (fields.some((field) => !field.visible || field.disabled || field.readOnly)) {
    return { valid: false, reason: 'At least one requested control is hidden, disabled, or read-only.' };
  }
  if (fields.some((field) => field.sensitive)) {
    return { valid: false, reason: 'Sensitive controls cannot receive reviewed autofill answers.' };
  }
  if (fields.some((field) => field.widget === 'unsupported')) {
    return { valid: false, reason: 'At least one requested control uses an unsupported widget.' };
  }
  if (snapshot.summary.controlsTruncated) {
    return { valid: false, reason: 'The full-form control inventory was truncated. Maxer left the answer unchanged.' };
  }
  if (fields.some((field) => field.optionsTruncated || !field.optionsComplete)) {
    return { valid: false, reason: 'At least one requested control has an incomplete option list.' };
  }

  return { valid: true };
}
