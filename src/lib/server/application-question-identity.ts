import { createHash } from 'node:crypto';
import { normalizeApplicationAnswerOption } from './application-value-normalization.js';

export type ApplicationQuestionIdentityTrust = 'stable' | 'weak' | 'ambiguous';
export type ApplicationQuestionStructuralTrust = 'stable' | 'weak';
export interface ApplicationQuestionStructuralSignalSource {
  id?: string;
  name?: string;
  groupName?: string;
  dataAutomationId?: string;
  dataTestId?: string;
  dataTest?: string;
  dataQa?: string;
  dataFieldId?: string;
}

export function buildApplicationQuestionStructuralSignals(
  control: ApplicationQuestionStructuralSignalSource
): string[] {
  return [
    control.id ? 'id:' + control.id : '',
    control.name ? 'name:' + control.name : '',
    control.groupName ? 'name:' + control.groupName : '',
    control.dataAutomationId ? 'automation:' + control.dataAutomationId : '',
    control.dataTestId ? 'testid:' + control.dataTestId : '',
    control.dataTest ? 'test:' + control.dataTest : '',
    control.dataQa ? 'qa:' + control.dataQa : '',
    control.dataFieldId ? 'field:' + control.dataFieldId : ''
  ].filter(Boolean);
}

export interface ApplicationQuestionIdentityInput {
  prompt: string;
  answerKind: string;
  options?: readonly { label: string; value?: string }[];
  scope?: readonly string[];
  structuralSignals?: readonly string[];
  repeaterItemStable?: boolean;
  duplicateSemanticIdentity?: boolean;
  employerScoped?: boolean;
  employerName?: string;
}
export interface ApplicationQuestionIdentity {
  structuralKey: string;
  semanticKey: string;
  identityTrust: ApplicationQuestionIdentityTrust;
  structuralIdentityTrust: ApplicationQuestionStructuralTrust;
  semanticFingerprint: string;
  structuralFingerprint: string;
}
function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function cleanPrompt(value: string): string {
  return value.normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s*\*+\s*/g, ' ')
    .replace(/\s+(?:\(required\)|\[required\])\s*/gi, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^\p{L}\p{N}@.+#]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase();
}
function cleanStructuralToken(value: string): string {
  return value.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ').trim().slice(0, 240);
}
function isGeneratedStructuralSignal(value: string): boolean {
  const raw = value.slice(value.indexOf(':') + 1).trim();
  return !raw ||
    /^(?:\d+|[a-f0-9]{16,}|[a-f0-9]{8}-[a-f0-9-]{27,})$/i.test(raw) ||
    /^(?:react|radix|headlessui|aria|generated|auto)[-_:#]/i.test(raw) ||
    /^:r[0-9a-z]+:$/i.test(raw) ||
    /^(?:field|control|input|question|form)[-_ ]?\d+$/i.test(raw);
}
function canonicalOptions(options: readonly { label: string; value?: string }[]): string[] {
  return [...new Set(options.map((option) => {
    const label = normalizeApplicationAnswerOption(option.label);
    const value = normalizeApplicationAnswerOption(option.value ?? '');
    return value ? label + '=' + value : label;
  }).filter(Boolean))].toSorted();
}
export function buildApplicationQuestionIdentity(input: ApplicationQuestionIdentityInput): ApplicationQuestionIdentity {
  const prompt = cleanPrompt(input.prompt);
  const options = canonicalOptions(input.options ?? []);
  const semanticScope = input.employerScoped ? cleanPrompt(input.employerName ?? '') : '';
  const semanticFingerprint = digest([
    'maxer-question-semantic-v2', prompt, input.answerKind.trim().toLowerCase(), options, semanticScope
  ]);
  const semanticKey = 'question-semantic-' + semanticFingerprint.slice(0, 40);
  const structuralSignals = [...new Set((input.structuralSignals ?? [])
    .map(cleanStructuralToken)
    .filter((signal) => /^(?:schema|name|id|automation|testid|test|qa|field):/i.test(signal))
    .filter((signal) => !isGeneratedStructuralSignal(signal)))].toSorted();
  const scope = (input.scope ?? []).map(cleanStructuralToken).filter(Boolean);
  const structuralFingerprint = digest(['maxer-question-structural-v1', scope, structuralSignals]);
  const structuralKey = 'question-structural-' + structuralFingerprint.slice(0, 40);
  const structuralIdentityTrust: ApplicationQuestionStructuralTrust =
    input.repeaterItemStable === false || structuralSignals.length === 0 ? 'weak' : 'stable';
  const identityTrust: ApplicationQuestionIdentityTrust =
    input.repeaterItemStable === false || input.duplicateSemanticIdentity === true
      ? 'ambiguous' : structuralIdentityTrust;
  return {
    structuralKey,
    semanticKey,
    identityTrust,
    structuralIdentityTrust,
    semanticFingerprint,
    structuralFingerprint
  };
}
export function applicationQuestionPromptsAreEquivalent(left: string, right: string): boolean {
  return cleanPrompt(left) === cleanPrompt(right);
}

export function canUseApplicationQuestionDraft(input: {
  identityTrust: ApplicationQuestionIdentityTrust;
  structuralIdentityTrust: ApplicationQuestionStructuralTrust;
  exactApplicationDraft: boolean;
}): boolean {
  return input.structuralIdentityTrust === 'stable' &&
    (input.identityTrust === 'stable' || input.exactApplicationDraft);
}
