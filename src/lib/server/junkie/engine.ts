import { classifyJunkieControl, scoreJunkieEvidence } from './classify.js';
import { normalizeJunkieText } from './normalize.js';
import {
  buildApplicationQuestionIdentity,
  type ApplicationQuestionIdentityTrust,
  type ApplicationQuestionStructuralTrust
} from '../application-question-identity.js';
import type { JunkieControlAssessment, JunkieControlDescriptor, JunkieQuestionKind } from './types.js';

export interface JunkieDetectedQuestion extends Omit<JunkieControlAssessment, 'answered' | 'invalid'> {
  id: string;
  structuralKey: string;
  semanticKey: string;
  identityTrust: ApplicationQuestionIdentityTrust;
  structuralIdentityTrust: ApplicationQuestionStructuralTrust;
  answered: boolean;
  invalid: boolean;
  controlIndexes: number[];
  controlIds: string[];
  options: Array<{ label: string; value: string }>;
  ambiguous: boolean;
}

function groupingKey(input: JunkieControlDescriptor, index: number, kind: JunkieQuestionKind): string {
  const role = (input.role ?? '').toLowerCase();
  const type = (input.type ?? '').toLowerCase();
  const groupedChoice = kind === 'single-choice' &&
    (['radio', 'menuitemradio'].includes(type) || ['radio', 'menuitemradio'].includes(role)) ||
    kind === 'checkbox' &&
    (['checkbox', 'menuitemcheckbox', 'switch'].includes(type) ||
      ['checkbox', 'menuitemcheckbox', 'switch'].includes(role));
  const scope = [
    input.formId,
    input.frameUrl,
    input.stepLabel,
    input.sectionLabel,
    input.repeaterId,
    input.repeaterItemId
  ].map((value) => (value ?? '').trim()).filter(Boolean).join(':');
  if (groupedChoice && input.groupName) return [kind, scope, input.groupName].join(':');
  return 'control:' + scope + ':' + (input.id || input.name || input.index?.toString() || index);
}

export function detectJunkieQuestions(
  controls: readonly JunkieControlDescriptor[],
  maximumQuestions = 100
): JunkieDetectedQuestion[] {
  const groups = new Map<string, {
    first: JunkieControlDescriptor;
    assessment: JunkieControlAssessment;
    indexes: number[];
    ids: string[];
    options: Array<{ label: string; value: string }>;
    signatures: Set<string>;
    structuralSignals: string[];
    ambiguous: boolean;
  }>();

  controls.slice(0, 500).forEach((control, index) => {
    const assessment = classifyJunkieControl(control);
    if (assessment.widget === 'unsupported' || assessment.questionKind === 'file' ||
        (!assessment.prompt && !control.required)) return;
    const key = groupingKey(control, index, assessment.questionKind);
    const group = groups.get(key);
    const optionLabel = (control.label || control.ariaLabel || control.placeholder || '').trim();
    const optionValue = (control.options?.find((option) => option.label === optionLabel)?.value ??
      control.value ?? optionLabel).trim();
    const signature = normalizeJunkieText(optionLabel);
    if (group) {
      group.indexes.push(control.index ?? index);
      group.ids.push(control.id || control.name || 'control-' + index);
      if (optionLabel && !group.signatures.has(signature)) {
        group.signatures.add(signature);
        group.options.push({ label: optionLabel, value: optionValue || optionLabel });
      } else if (optionLabel) {
        const existing = group.options.find((option) => normalizeJunkieText(option.label) === signature);
        if (existing && existing.value !== (optionValue || optionLabel)) group.ambiguous = true;
      }
      group.assessment.answered ||= assessment.answered;
      group.assessment.invalid ||= assessment.invalid;
      group.assessment.required ||= assessment.required;
      group.structuralSignals.push(...[
        control.name ? 'name:' + control.name : '',
        control.id ? 'id:' + control.id : '',
        control.groupName ? 'name:' + control.groupName : '',
        control.dataAutomationId ? 'automation:' + control.dataAutomationId : '',
        control.dataTestId ? 'testid:' + control.dataTestId : '',
        control.dataTest ? 'test:' + control.dataTest : '',
        control.dataQa ? 'qa:' + control.dataQa : '',
        control.dataFieldId ? 'field:' + control.dataFieldId : ''
      ].filter(Boolean));
      group.ambiguous ||= control.repeaterItemStable === false;
    } else {
      groups.set(key, {
        first: control,
        assessment: { ...assessment },
        indexes: [control.index ?? index],
        ids: [control.id || control.name || 'control-' + index],
        options: optionLabel ? [{ label: optionLabel, value: optionValue || optionLabel }] : [],
        signatures: new Set(optionLabel ? [signature] : []),
        structuralSignals: [
          control.name ? 'name:' + control.name : '',
          control.id ? 'id:' + control.id : '',
          control.groupName ? 'name:' + control.groupName : '',
          control.dataAutomationId ? 'automation:' + control.dataAutomationId : '',
          control.dataTestId ? 'testid:' + control.dataTestId : '',
          control.dataTest ? 'test:' + control.dataTest : '',
          control.dataQa ? 'qa:' + control.dataQa : '',
          control.dataFieldId ? 'field:' + control.dataFieldId : ''
        ].filter(Boolean),
        ambiguous: control.repeaterItemStable === false
      });
    }
  });

  const selectedGroups = [...groups.values()].slice(0, maximumQuestions);
  const identities = selectedGroups.map((group) => buildApplicationQuestionIdentity({
    prompt: group.assessment.prompt,
    answerKind: group.assessment.questionKind,
    options: group.options,
    scope: [
      group.first.formId ?? '', group.first.frameUrl ?? '',
      group.first.stepId || group.first.stepLabel || '', group.first.sectionLabel ?? '',
      group.first.repeaterId ?? '', group.first.repeaterItemId ?? ''
    ],
    structuralSignals: group.structuralSignals,
    repeaterItemStable: !group.ambiguous && group.first.repeaterItemStable !== false
  }));
  const semanticCounts = new Map<string, number>();
  for (const identity of identities) semanticCounts.set(identity.semanticKey, (semanticCounts.get(identity.semanticKey) ?? 0) + 1);
  return selectedGroups.map((group, index) => {
    const prompt = group.assessment.prompt;
    const ambiguous = group.ambiguous || (semanticCounts.get(identities[index]!.semanticKey) ?? 0) > 1;
    const confidence = scoreJunkieEvidence(group.assessment.evidence);
    const identity = buildApplicationQuestionIdentity({
      prompt,
      answerKind: group.assessment.questionKind,
      options: group.options,
      scope: [
        group.first.formId ?? '', group.first.frameUrl ?? '',
        group.first.stepId || group.first.stepLabel || '', group.first.sectionLabel ?? '',
        group.first.repeaterId ?? '', group.first.repeaterItemId ?? ''
      ],
      structuralSignals: group.structuralSignals,
      repeaterItemStable: !group.ambiguous && group.first.repeaterItemStable !== false,
      duplicateSemanticIdentity: (semanticCounts.get(identities[index]!.semanticKey) ?? 0) > 1
    });
    return {
      ...group.assessment,
      id: 'junkie-' + index + '-' + group.indexes.join('-').slice(0, 80),
      structuralKey: identity.structuralKey,
      semanticKey: identity.semanticKey,
      identityTrust: identity.identityTrust,
      structuralIdentityTrust: identity.structuralIdentityTrust,
      prompt,
      confidence,
      answered: group.assessment.answered,
      invalid: group.assessment.invalid,
      controlIndexes: group.indexes,
      controlIds: group.ids,
      options: group.options,
      ambiguous
    };
  });
}
