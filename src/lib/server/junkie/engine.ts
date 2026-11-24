import { classifyJunkieControl, scoreJunkieEvidence } from './classify.js';
import { normalizeJunkieText } from './normalize.js';
import type { JunkieControlAssessment, JunkieControlDescriptor, JunkieQuestionKind } from './types.js';

export interface JunkieDetectedQuestion extends Omit<JunkieControlAssessment, 'answered' | 'invalid'> {
  id: string;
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
    } else {
      groups.set(key, {
        first: control,
        assessment: { ...assessment },
        indexes: [control.index ?? index],
        ids: [control.id || control.name || 'control-' + index],
        options: optionLabel ? [{ label: optionLabel, value: optionValue || optionLabel }] : [],
        signatures: new Set(optionLabel ? [signature] : []),
        ambiguous: false
      });
    }
  });

  return [...groups.values()].slice(0, maximumQuestions).map((group, index) => {
    const prompt = group.assessment.prompt;
    const ambiguous = group.ambiguous;
    const confidence = scoreJunkieEvidence(group.assessment.evidence);
    return {
      ...group.assessment,
      id: 'junkie-' + index + '-' + group.indexes.join('-').slice(0, 80),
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
