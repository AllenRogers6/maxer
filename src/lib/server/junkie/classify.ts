import { junkiePromptFromControl, normalizeJunkieText } from './normalize.js';
import { analyzeJunkieQuestion } from './intent.js';
import type {
  JunkieControlAssessment,
  JunkieControlDescriptor,
  JunkieEvidenceSignal,
  JunkieProfileField,
  JunkieQuestionKind,
  JunkieWidget
} from './types.js';

const NATIVE_TAGS = new Set(['input', 'textarea', 'select']);
const SUPPORTED_ROLES = new Set([
  'textbox', 'searchbox', 'combobox', 'listbox', 'radio', 'checkbox',
  'menuitemradio', 'menuitemcheckbox', 'switch', 'spinbutton', 'slider'
]);

const PROFILE_MAPPING_BLOCKLIST = /\b(?:work authorization|authorized to work|authorised to work|sponsorship|visa|immigration|citizenship|nationality|race|ethnicity|hispanic|latino|gender|sex|pronoun|veteran|military|disability|disabled|religion|sexual orientation|date of birth|birth date|age|social security|ssn|criminal|background check|salary|compensation|desired pay|pay expectation|notice period|emergency contact|reference|password|attestation|consent|privacy|accommodation|medical|health condition|drug test|credit check|security clearance|relocation|relocate|work location|commute|street address|work email|business email|office email|alternate email|secondary email|work phone|office phone|alternate phone|secondary phone)\b/i;

const THIRD_PARTY_PROFILE_CONTEXT = /\b(?:references?|referees?|referrers?|emergency contacts?|spouse|partner|husband|wife|manager|recruiter|supervisor|team lead|former employer|previous employer|company contact|school contact|teacher|professor)\b/i;

export function isJunkieControlCandidate(input: Pick<JunkieControlDescriptor,
  'tagName' | 'role' | 'contentEditable' | 'ariaHasPopup' | 'ariaPressed'
>): boolean {
  const tagName = input.tagName.toLowerCase();
  const role = (input.role ?? '').toLowerCase() ||
    (input.ariaHasPopup?.toLowerCase() === 'listbox' ? 'combobox' :
      input.ariaPressed !== undefined ? 'switch' : '');
  return NATIVE_TAGS.has(tagName) || input.contentEditable === true ||
    SUPPORTED_ROLES.has(role);
}

export function classifyJunkieWidget(input: Pick<JunkieControlDescriptor,
  'tagName' | 'type' | 'role' | 'contentEditable' | 'multiline' | 'multiple' | 'ariaHasPopup' | 'ariaPressed'
>): JunkieWidget {
  const tagName = input.tagName.toLowerCase();
  const type = (input.type ?? '').toLowerCase();
  const role = (input.role ?? '').toLowerCase() ||
    (input.ariaHasPopup?.toLowerCase() === 'listbox' ? 'combobox' :
      input.ariaPressed !== undefined ? 'switch' : '');

  if (type === 'password' || ['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) return 'unsupported';
  if (type === 'file') return 'file-upload';
  if (type === 'radio' || role === 'radio' || role === 'menuitemradio') return 'radio';
  if (type === 'checkbox' || role === 'checkbox' || role === 'menuitemcheckbox') return 'checkbox';
  if (role === 'switch' || type === 'switch' || input.ariaPressed !== undefined) return 'switch';
  if (role === 'combobox') return 'combobox';
  if (role === 'listbox') return 'listbox';
  if (role === 'spinbutton' || type === 'number') return 'spinbutton';
  if (role === 'slider' || type === 'range') return 'slider';
  if (type === 'date' || type === 'month' || type === 'datetime-local' || type === 'time' || type === 'week') return 'date-picker';
  if (input.contentEditable === true) return 'contenteditable';
  if (tagName === 'select') return 'native-select';
  if (NATIVE_TAGS.has(tagName)) return 'native-text';
  if (SUPPORTED_ROLES.has(role)) return 'custom';
  return 'unsupported';
}

export function classifyJunkieQuestionKind(input: Pick<JunkieControlDescriptor,
  'tagName' | 'type' | 'role' | 'contentEditable' | 'multiline' | 'multiple' | 'ariaHasPopup' | 'ariaPressed'
>): JunkieQuestionKind {
  const widget = classifyJunkieWidget(input);
  const type = (input.type ?? '').toLowerCase();
  const role = (input.role ?? '').toLowerCase() ||
    (input.ariaHasPopup?.toLowerCase() === 'listbox' ? 'combobox' :
      input.ariaPressed !== undefined ? 'switch' : '');

  if (widget === 'file-upload') return 'file';
  if (widget === 'radio' || widget === 'combobox' && input.multiple !== true ||
      widget === 'native-select' && input.multiple !== true) return 'single-choice';
  if (widget === 'checkbox' || widget === 'switch') return 'checkbox';
  if (widget === 'listbox' || widget === 'combobox' && input.multiple === true ||
      widget === 'native-select' && input.multiple === true) return 'multi-select';
  if (widget === 'date-picker') return 'date';
  if (widget === 'spinbutton' || widget === 'slider' || type === 'number' || role === 'spinbutton') return 'number';
  if (type === 'email') return 'email';
  if (type === 'url') return 'url';
  if (type === 'tel') return 'telephone';
  if (widget === 'contenteditable' || input.multiline === true || role === 'textbox' && input.multiline === true ||
      input.tagName.toLowerCase() === 'textarea') return 'long-text';
  if (widget === 'native-text' || role === 'textbox' || role === 'searchbox') return 'short-text';
  return 'unknown';
}

function evidenceFor(input: JunkieControlDescriptor, prompt: string): JunkieEvidenceSignal[] {
  if (input.schemaName?.trim()) return [{ kind: 'schema', value: input.schemaName.trim().slice(0, 160) }];
  const evidence: JunkieEvidenceSignal[] = [];
  const identifier = [
    input.name ? 'name:' + input.name : '',
    input.id ? 'id:' + input.id : '',
    input.dataAutomationId ? 'data-automation-id:' + input.dataAutomationId : '',
    input.dataTestId ? 'data-testid:' + input.dataTestId : '',
    input.dataTest ? 'data-test:' + input.dataTest : '',
    input.dataQa ? 'data-qa:' + input.dataQa : '',
    input.dataFieldId ? 'data-field-id:' + input.dataFieldId : '',
    input.reviewedUid ? 'reviewed-control:' + input.reviewedUid : ''
  ].find(Boolean);
  if (identifier) evidence.push({ kind: 'identifier', value: identifier.slice(0, 160) });
  if (input.autocomplete?.trim() && !/^(?:on|off)$/i.test(input.autocomplete.trim())) {
    evidence.push({ kind: 'autocomplete', value: input.autocomplete.trim().slice(0, 160) });
  }
  if (prompt) evidence.push({ kind: 'accessible-name', value: prompt.slice(0, 160) });
  const role = input.role?.trim() ||
    (input.ariaHasPopup?.toLowerCase() === 'listbox' ? 'combobox' :
      input.ariaPressed !== undefined ? 'switch' : '');
  if (role) evidence.push({ kind: 'role', value: role.toLowerCase().slice(0, 40) });
  const type = (input.type ?? '').toLowerCase();
  if (['email', 'tel', 'url', 'date', 'number'].includes(type)) {
    evidence.push({ kind: 'specialized-type', value: type });
  }
  return evidence;
}

export function scoreJunkieEvidence(evidence: readonly JunkieEvidenceSignal[]): number {
  if (evidence.some((item) => item.kind === 'schema' && item.value.trim())) return 100;
  const weights: Record<JunkieEvidenceSignal['kind'], number> = {
    schema: 55,
    identifier: 35,
    autocomplete: 45,
    'accessible-name': 30,
    role: 20,
    'specialized-type': 35
  };
  const kinds = new Set(evidence.filter((item) => item.value.trim()).map((item) => item.kind));
  if (kinds.size < 2) return 0;
  return Math.min(100, [...kinds].reduce((total, kind) => total + weights[kind], 0));
}

export function inferJunkieProfileField(promptValue: string, autocompleteValue = ''): JunkieProfileField | null {
  const prompt = normalizeJunkieText(promptValue);
  const autocomplete = autocompleteValue.toLowerCase().split(/\s+/);
  if (!prompt || PROFILE_MAPPING_BLOCKLIST.test(prompt)) return null;
  if (/\b(?:phone|telephone|mobile|cell)\b.{0,30}\bcountry\b|\bcountry\b.{0,30}\b(?:phone|telephone|mobile|cell)\b/.test(prompt)) return null;
  if (/\b(?:work|working|employment|job|role|position|office|commute|relocat(?:e|ion)|preferred|desired|target|anticipated|prospective)\b/.test(prompt) &&
      /\b(?:city|town|state|province|region|zip|postal|post code|postcode|country|location|address)\b/.test(prompt)) return null;

  if (autocomplete.includes('email') || /\b(?:email|e mail)\b/.test(prompt)) return 'email';
  if (autocomplete.includes('given-name') || /\b(?:first|given) name\b|\bforename\b/.test(prompt)) return 'firstName';
  if (autocomplete.includes('additional-name') || /\bmiddle name\b/.test(prompt)) return 'middleName';
  if (autocomplete.includes('family-name') || /\b(?:last|family) name\b|\bsurname\b/.test(prompt)) return 'lastName';
  if (autocomplete.includes('name') || /\b(?:full name|candidate name|applicant name|legal name)\b/.test(prompt)) return 'fullName';
  if (autocomplete.includes('tel') || /\b(?:phone|telephone|mobile|cell(?:ular)? phone|contact number)\b/.test(prompt)) return 'phone';
  if (autocomplete.includes('address-level2') ||
      /\b(?:current|home|residential|residence)\s+(?:city|town)\b/.test(prompt)) return 'city';
  if (autocomplete.includes('address-level1') ||
      /\b(?:current|home|residential|residence)\s+(?:state|province|region)\b/.test(prompt)) return 'state';
  if (autocomplete.includes('postal-code') ||
      /\b(?:current|home|residential|residence)\s+(?:zip|postal code|postcode|post code)\b/.test(prompt)) return 'postalCode';
  if (autocomplete.includes('country-name') || /\b(?:current country|country of residence|residence country)\b/.test(prompt)) return 'country';
  if (/\blinkedin\b/.test(prompt)) return 'linkedinUrl';
  if (/\bgithub\b/.test(prompt)) return 'githubUrl';
  if (/\b(?:portfolio|personal website|personal site)\b/.test(prompt)) return 'portfolioUrl';
  return null;
}

export function classifyJunkieControl(input: JunkieControlDescriptor): JunkieControlAssessment {
  const prompt = junkiePromptFromControl(input);
  const normalizedPrompt = normalizeJunkieText(prompt);
  const widget = classifyJunkieWidget(input);
  const baseQuestionKind = classifyJunkieQuestionKind(input);
  const evidence = evidenceFor(input, prompt);
  const autocomplete = (input.autocomplete ?? '').toLowerCase().trim();
  const type = (input.type ?? '').toLowerCase();
  const initialProfileField = inferJunkieProfileField(prompt, input.autocomplete);
  const contextValues = [
    prompt,
    input.description,
    input.groupLabel,
    input.sectionLabel,
    input.formLabel,
    input.formName,
    ...((input.options ?? []).slice(0, 1000).flatMap((option) => [option.label, option.value ?? '']))
  ];
  const contextText = contextValues
    .map((value) => normalizeJunkieText(value ?? '').slice(0, 240))
    .filter(Boolean)
    .join(' ')
    .slice(0, 12000);
  const thirdPartyContext = THIRD_PARTY_PROFILE_CONTEXT.test(contextText);
  const profileField = thirdPartyContext ? null : initialProfileField;
  const questionKind: JunkieQuestionKind = profileField === 'email' ||
    baseQuestionKind === 'short-text' && /\b(?:email|e mail)\b/.test(normalizedPrompt)
    ? 'email'
    : profileField === 'phone' ||
      baseQuestionKind === 'short-text' && /\b(?:phone|telephone|mobile|cell(?:ular)?)\b/.test(normalizedPrompt)
      ? 'telephone'
      : profileField === 'linkedinUrl' || profileField === 'githubUrl' || profileField === 'portfolioUrl' ||
        baseQuestionKind === 'short-text' && /\b(?:url|website address|web address)\b/.test(normalizedPrompt)
        ? 'url'
        : baseQuestionKind;
  const analysis = analyzeJunkieQuestion(
    [prompt, input.description].filter(Boolean).join(' '),
    questionKind,
    { multiple: input.multiple === true, profileField, inputType: type }
  );
  const contextualAnalysis = analyzeJunkieQuestion(
    contextText,
    questionKind,
    { multiple: input.multiple === true, profileField: null, inputType: type }
  );
  const contextualSensitive = contextualAnalysis.risk === 'sensitive';
  const sensitive = analysis.risk === 'sensitive' || contextualSensitive || type === 'password' ||
    ['current-password', 'new-password', 'one-time-code', 'cc-number', 'cc-csc', 'cc-exp', 'cc-exp-month', 'cc-exp-year'].includes(autocomplete);
  const finalAnalysis = {
    ...analysis,
    ...(sensitive && analysis.risk !== 'sensitive' ? {
      risk: 'sensitive' as const,
      confidence: Math.max(analysis.confidence, contextualAnalysis.confidence),
      signals: [...new Set([
        ...analysis.signals,
        ...(contextualSensitive ? contextualAnalysis.signals : []),
        'sensitive-context-evidence'
      ])],
      requiresReview: true
    } : {}),
    ...(thirdPartyContext ? {
      signals: [...new Set([...analysis.signals, 'third-party-profile-context'])],
      requiresReview: true
    } : {})
  };
  const selected = Boolean(input.selectedValue?.trim() || input.checked || input.selected);
  const value = Boolean(input.value?.trim());
  return {
    widget,
    questionKind,
    prompt,
    normalizedPrompt,
    profileField,
    analysis: finalAnalysis,
    sensitive,
    requiresReview: sensitive || finalAnalysis.requiresReview || questionKind === 'unknown' || profileField === null,
    required: input.required === true,
    answered: selected || value,
    invalid: input.invalid === true,
    confidence: scoreJunkieEvidence(evidence),
    evidence
  };
}
