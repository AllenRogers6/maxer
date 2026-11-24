import { createHash } from 'node:crypto';
import { getApplicationAdapterFieldSelector } from '../application-adapters.js';
import type { BrowserPage, BrowserProvider } from './browser-driver.js';
import { getReusableApplicationQuestionKey, humanizeVoluntarySelfIdentificationPrompt, isEmployerScopedApplicationQuestion, isVoluntarySelfIdentificationPrompt } from './application-question-intents.js';
import { cleanBrowserLabel, isConfirmedPhoneCountryControl, isConfirmedLocationAutocompleteControl, classifyConfirmedProfileField, fieldSignal } from './browser-assistance-profile.js';
import { normalizeApplicationAnswerOption } from './application-value-normalization.js';
export { normalizeApplicationAnswerOption };
import type { BrowserFormField, ConfirmedProfileField } from './browser-assistance-profile.js';
import { classifyJunkieControl, isJunkieControlCandidate } from './junkie/index.js';
import {
  buildApplicationQuestionIdentity,
  type ApplicationQuestionIdentityTrust,
  type ApplicationQuestionStructuralTrust
} from './application-question-identity.js';
import type { JunkieAnswerFormat } from './junkie/types.js';

export type BrowserApplicationQuestionKind =
  | 'short-text'
  | 'long-text'
  | 'single-choice'
  | 'multi-select'
  | 'checkbox'
  | 'date'
  | 'number';

export interface BrowserQuestionControlIdentity {
  reviewedUid?: string;
  id: string;
  name: string;
  testId: string;
  automationId: string;
  dataTest?: string;
  dataQa?: string;
  fieldId?: string;
  labelledBy?: string;
  tagName: string;
  type: string;
  role: string;
  label: string;
  optionLabel: string;
  optionValue: string;
}

export interface BrowserApplicationQuestion {
  id: string;
  structuralKey: string;
  semanticKey: string;
  identityTrust: ApplicationQuestionIdentityTrust;
  structuralIdentityTrust: ApplicationQuestionStructuralTrust;
  prompt: string;
  kind: BrowserApplicationQuestionKind;
  answerFormat: JunkieAnswerFormat;
  formatAmbiguous?: boolean;
  min?: string | number;
  max?: string | number;
  step?: string | number;
  constraintsAmbiguous?: boolean;
  required: boolean;
  options: string[];
  optionValues?: string[];
  optionsComplete?: boolean;
  optionsAmbiguous?: boolean;
  controlIndexes: number[];
  controlIdentities: BrowserQuestionControlIdentity[];
  controlOptionLabels: string[];
  answered: boolean;
  invalid?: boolean;
  profileKey?: string;
  profileField?: ConfirmedProfileField;
  employerScoped?: boolean;
  voluntaryDisclosure?: true;
}

const PROFILE_QUESTION_FIELDS = new Set<ConfirmedProfileField>([
  'fullName', 'firstName', 'middleName', 'middleInitial', 'lastName', 'nameSuffix', 'email', 'phone', 'phoneCountry', 'location', 'city', 'cityState', 'state', 'postalCode', 'country', 'applicationSource'
]);

export interface BrowserQuestionControl extends BrowserFormField {
  controlIndex?: number;
  reviewedUid?: string;
  required: boolean;
  labels: string[];
  choices?: string[];
  choiceValues?: string[];
  multiple?: boolean;
  answered?: boolean;
  invalid?: boolean;
  optionsComplete?: boolean;
  visible?: boolean;
  inViewport?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  formId?: string;
  formName?: string;
  formLabel?: string;
  sectionLabel?: string;
  stepLabel?: string;
  stepId?: string;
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
  maxLength?: number;
}

function isApplicationQuestionPlaceholder(value: string): boolean {
  return [
    'selectplaceholder',
    'selectanoption',
    'chooseanoption',
    'pleaseselect',
    'selectone'
  ].includes(normalizeApplicationAnswerOption(value));
}

export function cleanQuestionText(value: string | undefined): string {
  return cleanBrowserLabel(value);
}

export function humanizeQuestionName(value: string | undefined): string {
  return cleanQuestionText(value?.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' '));
}

export function shouldReplaceInvalidEmployerAnswer(
  questionWasMarkedInvalid: boolean,
  currentValueIsValid: boolean
): boolean {
  return questionWasMarkedInvalid && !currentValueIsValid;
}

export function filterRequiredUnansweredBrowserQuestions(
  questions: readonly BrowserApplicationQuestion[]
): BrowserApplicationQuestion[] {
  return questions.filter((question) =>
    (question.required && !question.answered) ||
    (question.voluntaryDisclosure === true && !question.answered) ||
    question.invalid === true
  );
}

export function filterBrowserApplicationQuestionsForPermissions(
  questions: readonly BrowserApplicationQuestion[],
  screeningAllowed: boolean
): BrowserApplicationQuestion[] {
  return screeningAllowed ? [...questions] : questions.filter((question) => Boolean(question.profileField) || question.voluntaryDisclosure === true);
}

export function buildBrowserApplicationQuestions(
  controls: readonly BrowserQuestionControl[],
  employerName = ''
): BrowserApplicationQuestion[] {
  const grouped = new Map<string, {
    prompt: string;
    kind: BrowserApplicationQuestionKind;
    answerFormat: JunkieAnswerFormat;
    formatAmbiguous: boolean;
    min?: string | number;
    max?: string | number;
    step?: string | number;
    constraintsAmbiguous: boolean;
    required: boolean;
    options: string[];
    optionValues: string[];
    optionsComplete: boolean;
    optionsAmbiguous: boolean;
    controlIndexes: number[];
    controlIdentities: BrowserQuestionControlIdentity[];
    controlOptionLabels: string[];
    answered: boolean;
    invalid: boolean;
    identity: string;
    identitySignals: string[];
    identityScope: string[];
    identityAmbiguous: boolean;
    profileField?: ConfirmedProfileField;
    voluntaryDisclosure?: true;
  }>();
  let optionalQuestionGroups = 0;

  for (const [index, control] of controls.entries()) {
    const controlIndex = control.controlIndex ?? index;
    if (control.visible === false || control.disabled === true || control.readOnly === true) continue;
    const tagName = control.tagName.toLowerCase();
    const type = control.type.toLowerCase();
    const nativeControl = ['input', 'textarea', 'select'].includes(tagName);
    if (!nativeControl && !isJunkieControlCandidate({
      tagName,
      ...(control.role !== undefined ? { role: control.role } : {}),
      ...(control.contentEditable !== undefined ? { contentEditable: control.contentEditable } : {})
    })) continue;
    if (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) continue;
    if (!control.required && control.answered === true && control.invalid !== true) continue;
    const isCustomSelect = control.role?.toLowerCase() === 'combobox' || control.role?.toLowerCase() === 'listbox' ||
      tagName === 'select' || (tagName === 'input' &&
        (type === 'text' && Boolean(control.choices?.length) ||
          type === 'text' && isConfirmedLocationAutocompleteControl(control)));
    const phoneCountry = isCustomSelect && isConfirmedPhoneCountryControl(control);
    const questionSignal = fieldSignal(control);
    const junkieAssessment = classifyJunkieControl(control);
    const profileField = classifyConfirmedProfileField(control) ??
      (junkieAssessment.profileField as ConfirmedProfileField | null);
    const voluntaryDisclosure = isVoluntarySelfIdentificationPrompt(questionSignal)
      ? true as const
      : undefined;
    if (/\b(?:longitude|latitude)\b/.test(questionSignal)) continue;
    const supportedProfileField = Boolean(profileField && PROFILE_QUESTION_FIELDS.has(profileField));
    const missingRequiredProfileField = Boolean(supportedProfileField && profileField &&
      (control.required || control.invalid === true) && (control.answered === false || control.invalid === true));
    const missingManualProfileField = Boolean(profileField && !supportedProfileField &&
      (control.required || control.invalid === true) && (control.answered === false || control.invalid === true));
    if (profileField && !phoneCountry && !missingRequiredProfileField && !missingManualProfileField) continue;
    if (phoneCountry && !control.choices?.length && !missingRequiredProfileField) continue;
    if (!control.required && !voluntaryDisclosure && /\b(?:race|ethnicity|hispanic|latino|gender|sex|pronoun|veteran|military|disability|religion|sexual orientation)\b/i.test(questionSignal)) continue;

    const isRadio = tagName === 'input' && type === 'radio' ||
      ['radio', 'menuitemradio'].includes(control.role?.toLowerCase() ?? '');
    const isCheckbox = tagName === 'input' && type === 'checkbox' ||
      ['checkbox', 'menuitemcheckbox', 'switch'].includes(control.role?.toLowerCase() ?? '');
    const isSelect = tagName === 'select' || isCustomSelect;
    const isChoice = isRadio || isCheckbox;
    const prompt = voluntaryDisclosure
      ? humanizeVoluntarySelfIdentificationPrompt(questionSignal)
      : cleanQuestionText(
      isChoice
        ? control.groupLabel || control.ariaLabel || control.label || control.labels.join(' ')
        : phoneCountry
          ? 'Phone country'
          : profileField === 'location' && isConfirmedLocationAutocompleteControl(control)
            ? 'Location'
            : control.ariaLabel || control.label || control.labels.join(' ') ||
            control.placeholder || control.title ||
            humanizeQuestionName(control.dataAutomationId || control.dataTestId || control.dataTest || control.groupName || control.name || control.id) ||
            (control.required ? 'Unlabeled required field' : 'Unlabeled field')
    );
    if (!prompt) continue;

    const kind: BrowserApplicationQuestionKind = isRadio || (isSelect && !control.multiple)
      ? 'single-choice'
      : isCheckbox
        ? 'checkbox'
        : isSelect
          ? 'multi-select'
          : tagName === 'textarea' || control.contentEditable === true ||
            control.multiline === true
            ? 'long-text'
            : type === 'date' || type === 'month' || junkieAssessment.questionKind === 'date'
              ? 'date'
              : type === 'number' || control.role?.toLowerCase() === 'spinbutton' ||
                control.role?.toLowerCase() === 'slider' || junkieAssessment.questionKind === 'number'
                ? 'number'
                : 'short-text';
    const formScope = [
      control.formId,
      control.frameUrl,
      control.stepLabel,
      control.stepId,
      control.sectionLabel,
      control.repeaterId,
      control.repeaterItemId
    ].map((value) => cleanQuestionText(value ?? '').toLowerCase()).filter(Boolean).join(':');
    const groupingKey = isRadio && control.groupName
      ? `radio:${formScope}:${control.groupName}`
      : isCheckbox && control.groupName && control.groupLabel
        ? `checkbox:${formScope}:${control.groupName}`
        : `field:${control.id || control.name || control.reviewedUid || index}`;
    const existing = grouped.get(groupingKey);
    const optionLabel = isChoice ? cleanQuestionText(control.optionLabel || control.labels.join(' ')) : '';
    const controlIdentity: BrowserQuestionControlIdentity = {
      ...(control.reviewedUid ? { reviewedUid: control.reviewedUid } : {}),
      id: control.id ?? '',
      name: control.name ?? '',
      testId: control.dataTestId ?? '',
      automationId: control.dataAutomationId ?? '',
      ...(control.dataTest ? { dataTest: control.dataTest } : {}),
      ...(control.dataQa ? { dataQa: control.dataQa } : {}),
      ...(control.dataFieldId ? { fieldId: control.dataFieldId } : {}),
      ...(control.ariaLabelledBy ? { labelledBy: control.ariaLabelledBy } : {}),
      tagName,
      type,
      role: control.role ?? '',
      label: cleanQuestionText(control.label || control.ariaLabel || ''),
      optionLabel,
      optionValue: control.optionValue ?? ''
    };
    const choices = isChoice
      ? [{ label: optionLabel, value: control.optionValue || optionLabel }]
      : (control.choices ?? []).map((label, choiceIndex) => {
        const cleanLabel = cleanQuestionText(label);
        const employerValue = control.choiceValues?.[choiceIndex]?.trim() ?? '';
        const normalizedCountry = profileField === 'country' || profileField === 'phoneCountry'
          ? normalizeApplicationCountryOption(cleanLabel)
          : '';
        const optionValue = normalizedCountry
          ? normalizedCountry === 'unitedstates'
            ? 'US'
            : normalizedCountry === normalizeApplicationCountryOption(employerValue)
              ? employerValue
              : cleanLabel
          : employerValue || cleanLabel;
        return { label: cleanLabel, value: optionValue };
      });
    const choicesComplete = control.optionsComplete !== false && choices.length <= 1000;
    let optionsAmbiguous = false;
    const validChoices = choices.filter((choice) =>
      choice.label && !isApplicationQuestionPlaceholder(choice.label) &&
      !isApplicationQuestionPlaceholder(choice.value)
    ).slice(0, 1000).reduce<Array<{ label: string; value: string }>>((result, choice) => {
      const existingChoice = result.find((item) => item.label === choice.label);
      if (!existingChoice) result.push(choice);
      else if (existingChoice.value !== choice.value) {
        existingChoice.value = choice.label;
        optionsAmbiguous = true;
      }
      return result;
    }, []);

    if (existing) {
      existing.required ||= control.required;
      if (existing.answerFormat !== junkieAssessment.analysis.answerFormat) {
        existing.answerFormat = 'unknown';
        existing.formatAmbiguous = true;
      }
      if (existing.min !== control.min || existing.max !== control.max || existing.step !== control.step) {
        existing.constraintsAmbiguous = true;
      }
      existing.answered ||= control.answered === true;
      existing.invalid ||= control.invalid === true;
      existing.optionsComplete &&= choicesComplete;
      existing.optionsAmbiguous ||= optionsAmbiguous;
      if (voluntaryDisclosure) existing.voluntaryDisclosure = true;
      if (missingRequiredProfileField && profileField) existing.profileField = profileField;
      existing.controlIndexes.push(controlIndex);
      existing.controlIdentities.push(controlIdentity);
      existing.controlOptionLabels.push(optionLabel);
      existing.identitySignals.push(...[
        control.id ? 'id:' + control.id : '',
        control.name ? 'name:' + control.name : '',
        control.groupName ? 'name:' + control.groupName : '',
        control.dataAutomationId ? 'automation:' + control.dataAutomationId : '',
        control.dataTestId ? 'testid:' + control.dataTestId : '',
        control.dataTest ? 'test:' + control.dataTest : '',
        control.dataQa ? 'qa:' + control.dataQa : '',
        control.dataFieldId ? 'field:' + control.dataFieldId : ''
      ].filter(Boolean));
      existing.identityAmbiguous ||= control.repeaterItemStable === false;
      for (const choice of validChoices) {
        const existingIndex = existing.options.indexOf(choice.label);
        if (existingIndex === -1 && existing.options.length < 1000) {
          existing.options.push(choice.label);
          existing.optionValues.push(choice.value);
        } else if (existingIndex === -1) {
          existing.optionsComplete = false;
        } else if (existing.optionValues[existingIndex] !== choice.value) {
          existing.optionValues[existingIndex] = choice.label;
          existing.optionsAmbiguous = true;
        }
      }
    } else {
      const optionalQuestion = !control.required && control.invalid !== true && !voluntaryDisclosure;
      if (optionalQuestion && optionalQuestionGroups >= 40) continue;
      grouped.set(groupingKey, {
        prompt,
        kind,
        answerFormat: junkieAssessment.analysis.answerFormat,
        formatAmbiguous: false,
        ...(control.min !== undefined ? { min: control.min } : {}),
        ...(control.max !== undefined ? { max: control.max } : {}),
        ...(control.step !== undefined ? { step: control.step } : {}),
        constraintsAmbiguous: false,
        required: control.required,
        options: validChoices.map((choice) => choice.label),
        optionValues: validChoices.map((choice) => choice.value),
        optionsComplete: choicesComplete,
        optionsAmbiguous,
        controlIndexes: [controlIndex],
        controlIdentities: [controlIdentity],
        controlOptionLabels: [optionLabel],
        answered: control.answered === true,
        invalid: control.invalid === true,
        identity: cleanQuestionText([
          control.groupName || control.name || control.id || '',
          control.formId || '',
          control.frameUrl || '',
          control.stepLabel || '',
          control.stepId || '',
          control.sectionLabel || '',
          control.repeaterId || '',
          control.repeaterItemId || ''
        ].filter(Boolean).join('|')),
        identitySignals: [
          control.id ? 'id:' + control.id : '',
          control.name ? 'name:' + control.name : '',
          control.groupName ? 'name:' + control.groupName : '',
          control.dataAutomationId ? 'automation:' + control.dataAutomationId : '',
          control.dataTestId ? 'testid:' + control.dataTestId : '',
          control.dataTest ? 'test:' + control.dataTest : '',
          control.dataQa ? 'qa:' + control.dataQa : '',
          control.dataFieldId ? 'field:' + control.dataFieldId : ''
        ].filter(Boolean),
        identityScope: [
          'form:' + (control.formId ?? ''),
          'frame:' + (control.frameUrl ?? ''),
          'step:' + (control.stepId || control.stepLabel || ''),
          'section:' + (control.sectionLabel ?? ''),
          'repeater:' + (control.repeaterId ?? ''),
          'repeater-item:' + (control.repeaterItemId ?? '')
        ],
        identityAmbiguous: control.repeaterItemStable === false,
        ...(missingRequiredProfileField && profileField ? { profileField } : {}),
        ...(voluntaryDisclosure ? { voluntaryDisclosure } : {})
      });
      if (optionalQuestion) optionalQuestionGroups += 1;
    }
    if (grouped.size >= 999) break;
  }

  const questionGroups = [...grouped.values()];
  const employerScopedFlags = questionGroups.map((question) => Boolean(isEmployerScopedApplicationQuestion(question.prompt)));
  const identities = questionGroups.map((question, index) => buildApplicationQuestionIdentity({
    prompt: question.prompt,
    answerKind: question.kind === 'date' ? question.answerFormat : question.kind,
    options: question.options.map((label, optionIndex) => ({
      label, value: question.optionValues[optionIndex] ?? label
    })),
    scope: question.identityScope,
    structuralSignals: question.identitySignals,
    repeaterItemStable: !question.identityAmbiguous,
    employerScoped: employerScopedFlags[index] ?? false,
    employerName
  }));
  const semanticCounts = new Map<string, number>();
  const legacySignatureCounts = new Map<string, number>();
  for (let index = 0; index < questionGroups.length; index += 1) {
    const question = questionGroups[index]!;
    const identity = identities[index]!;
    semanticCounts.set(identity.semanticKey, (semanticCounts.get(identity.semanticKey) ?? 0) + 1);
    const legacySignature = JSON.stringify([
      normalizeApplicationAnswerOption(question.prompt),
      question.kind,
      question.options.map(normalizeApplicationAnswerOption)
    ]);
    legacySignatureCounts.set(legacySignature, (legacySignatureCounts.get(legacySignature) ?? 0) + 1);
  }
  return questionGroups.map((question, index) => {
    const signature = [
      normalizeApplicationAnswerOption(question.prompt),
      question.kind,
      question.options.map(normalizeApplicationAnswerOption)
    ];
    const signatureKey = JSON.stringify(signature);
    const legacyIdentity = (legacySignatureCounts.get(signatureKey) ?? 0) > 1
      ? question.identity || 'control-order-' + index
      : '';
    const legacyHashInput = legacyIdentity ? [...signature, legacyIdentity] : signature;
    const hash = createHash('sha256').update(JSON.stringify(legacyHashInput)).digest('hex').slice(0, 20);
    const identity = buildApplicationQuestionIdentity({
      prompt: question.prompt,
      answerKind: question.kind === 'date' ? question.answerFormat : question.kind,
      options: question.options.map((label, optionIndex) => ({
        label, value: question.optionValues[optionIndex] ?? label
      })),
      scope: question.identityScope,
      structuralSignals: question.identitySignals,
      repeaterItemStable: !question.identityAmbiguous,
      duplicateSemanticIdentity: (semanticCounts.get(identities[index]!.semanticKey) ?? 0) > 1,
      employerScoped: employerScopedFlags[index] ?? false,
      employerName
    });
    const profileKey = identity.identityTrust === 'stable'
      ? getReusableApplicationQuestionKey(question.prompt, employerName)
      : null;
    const employerScoped = employerScopedFlags[index] ?? false;
    return {
      id: 'question-' + hash + '-' + (index + 1),
      structuralKey: identity.structuralKey,
      semanticKey: identity.semanticKey,
      identityTrust: identity.identityTrust,
      structuralIdentityTrust: identity.structuralIdentityTrust,
      prompt: question.prompt,
      kind: question.kind,
      answerFormat: question.answerFormat,
      ...(question.formatAmbiguous ? { formatAmbiguous: true } : {}),
      ...(question.min !== undefined ? { min: question.min } : {}),
      ...(question.max !== undefined ? { max: question.max } : {}),
      ...(question.step !== undefined ? { step: question.step } : {}),
      ...(question.constraintsAmbiguous ? { constraintsAmbiguous: true } : {}),
      required: question.voluntaryDisclosure ? false : question.required,
      options: question.options,
      ...(question.optionValues.some((value, optionIndex) => value !== question.options[optionIndex])
        ? { optionValues: question.optionValues } : {}),
      ...(question.optionsComplete ? {} : { optionsComplete: false }),
      ...(question.optionsAmbiguous ? { optionsAmbiguous: true } : {}),
      controlIndexes: question.controlIndexes,
      controlIdentities: question.controlIdentities,
      controlOptionLabels: question.controlOptionLabels,
      answered: question.answered,
      ...(question.invalid ? { invalid: true } : {}),
      ...(profileKey ? { profileKey } : {}),
      ...(question.profileField ? { profileField: question.profileField } : {}),
      ...(employerScoped ? { employerScoped: true } : {}),
      ...(question.voluntaryDisclosure ? { voluntaryDisclosure: true } : {})
    };
  });
}


function normalizeApplicationCityOption(value: string): string {
  return normalizeApplicationAnswerOption(value.replace(/\bst\.?\s/gi, 'saint '));
}

const US_STATE_OPTION_NAMES: Record<string, string> = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado',
  ct: 'connecticut', de: 'delaware', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho',
  il: 'illinois', in: 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana',
  me: 'maine', md: 'maryland', ma: 'massachusetts', mi: 'michigan', mn: 'minnesota',
  ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada',
  nh: 'newhampshire', nj: 'newjersey', nm: 'newmexico', ny: 'newyork', nc: 'northcarolina',
  nd: 'northdakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania',
  ri: 'rhodeisland', sc: 'southcarolina', sd: 'southdakota', tn: 'tennessee', tx: 'texas',
  ut: 'utah', vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'westvirginia',
  wi: 'wisconsin', wy: 'wyoming', dc: 'districtofcolumbia'
};

function applicationStateOptionAliases(value: string): string[] {
  const normalized = normalizeApplicationAnswerOption(value);
  const fullName = US_STATE_OPTION_NAMES[normalized];
  const abbreviation = Object.entries(US_STATE_OPTION_NAMES)
    .find(([, name]) => name === normalized)?.[0];
  return [...new Set([normalized, fullName ?? '', abbreviation ?? ''].filter(Boolean))];
}

export function applicationCityOptionMatches(city: string, state: string, optionLabel: string): boolean {
  const parts = optionLabel.split(/[,|·]/).map((part) => part.trim()).filter(Boolean);
  const optionCity = normalizeApplicationCityOption(parts[0] ?? optionLabel);
  if (!optionCity || optionCity !== normalizeApplicationCityOption(city)) return false;
  if (!state.trim()) return true;
  const aliases = applicationStateOptionAliases(state);
  return parts.slice(1).some((part) => aliases.includes(normalizeApplicationAnswerOption(part)));
}

const COUNTRY_ALPHA3_ALIASES: Record<string, string> = {
  usa: 'unitedstates', gbr: 'unitedkingdom', can: 'canada', aus: 'australia', nzl: 'newzealand',
  deu: 'germany', fra: 'france', esp: 'spain', ita: 'italy', nld: 'netherlands',
  che: 'switzerland', aut: 'austria', irl: 'ireland', pol: 'poland', prt: 'portugal',
  bra: 'brazil', mex: 'mexico', ind: 'india', chn: 'china', jpn: 'japan', kor: 'southkorea',
  sgp: 'singapore', zaf: 'southafrica', are: 'unitedarabemirates', sau: 'saudiarabia',
  egy: 'egypt', arg: 'argentina', bel: 'belgium', chl: 'chile', col: 'colombia',
  cri: 'costarica', cze: 'czechia', grc: 'greece', hkg: 'hongkong',
  hun: 'hungary', idn: 'indonesia', isl: 'iceland', isr: 'israel', ken: 'kenya',
  mys: 'malaysia', nga: 'nigeria', nor: 'norway', pak: 'pakistan', phl: 'philippines',
  rou: 'romania', rus: 'russia', swe: 'sweden', tha: 'thailand', tur: 'turkiye',
  ukr: 'ukraine', vnm: 'vietnam', twn: 'taiwan', hrv: 'croatia', fin: 'finland',
  dnk: 'denmark', per: 'peru', qat: 'qatar', lka: 'srilanka', bgd: 'bangladesh'
};

const COUNTRY_SEARCH_VARIANTS: Record<string, string[]> = {
  unitedstates: ['United States', 'US', 'USA', 'United States of America'],
  unitedkingdom: ['United Kingdom', 'UK', 'GB', 'GBR', 'Great Britain', 'Britain'],
  canada: ['Canada', 'CA', 'CAN'],
  australia: ['Australia', 'AU', 'AUS'],
  newzealand: ['New Zealand', 'NZ', 'NZL'],
  egypt: ['Egypt', 'EG', 'EGY'],
  germany: ['Germany', 'DE', 'DEU'],
  france: ['France', 'FR', 'FRA'],
  india: ['India', 'IN', 'IND'],
  japan: ['Japan', 'JP', 'JPN'],
  china: ['China', 'CN', 'CHN'],
  southkorea: ['South Korea', 'Korea, Republic of', 'KR', 'KOR'],
  northkorea: ['North Korea', 'Korea, Democratic People\'s Republic of', 'KP', 'PRK'],
  mexico: ['Mexico', 'MX', 'MEX'],
  brazil: ['Brazil', 'BR', 'BRA'],
  ireland: ['Ireland', 'IE', 'IRL'],
  italy: ['Italy', 'IT', 'ITA'],
  spain: ['Spain', 'ES', 'ESP'],
  netherlands: ['Netherlands', 'The Netherlands', 'NL', 'NLD'],
  switzerland: ['Switzerland', 'CH', 'CHE'],
  austria: ['Austria', 'AT', 'AUT'],
  portugal: ['Portugal', 'PT', 'PRT'],
  singapore: ['Singapore', 'SG', 'SGP'],
  southafrica: ['South Africa', 'ZA', 'ZAF'],
  unitedarabemirates: ['United Arab Emirates', 'UAE', 'AE', 'ARE'],
  saudiarabia: ['Saudi Arabia', 'SA', 'SAU'],
  sweden: ['Sweden', 'SE', 'SWE'],
  norway: ['Norway', 'NO', 'NOR'],
  denmark: ['Denmark', 'DK', 'DNK'],
  finland: ['Finland', 'FI', 'FIN'],
  poland: ['Poland', 'PL', 'POL'],
  turkey: ['Turkey', 'Türkiye', 'TR', 'TUR'],
  turkiye: ['Türkiye', 'Turkey', 'TR', 'TUR'],
  russia: ['Russia', 'Russian Federation', 'RU', 'RUS'],
  ukraine: ['Ukraine', 'UA', 'UKR'],
  israel: ['Israel', 'IL', 'ISR'],
  philippines: ['Philippines', 'PH', 'PHL'],
  pakistan: ['Pakistan', 'PK', 'PAK'],
  bangladesh: ['Bangladesh', 'BD', 'BGD'],
  indonesia: ['Indonesia', 'ID', 'IDN'],
  malaysia: ['Malaysia', 'MY', 'MYS'],
  thailand: ['Thailand', 'TH', 'THA'],
  vietnam: ['Vietnam', 'Viet Nam', 'VN', 'VNM'],
  taiwan: ['Taiwan', 'TW', 'TWN'],
  argentina: ['Argentina', 'AR', 'ARG'],
  chile: ['Chile', 'CL', 'CHL'],
  colombia: ['Colombia', 'CO', 'COL'],
  nigeria: ['Nigeria', 'NG', 'NGA'],
  kenya: ['Kenya', 'KE', 'KEN']
};

export function normalizeApplicationCountryOption(value: string): string {
  const countryLabel = value.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s*\+\s*\d+\s*$/, ' ');
  const normalized = normalizeApplicationAnswerOption(countryLabel);
  const aliases: Record<string, string> = {
    us: 'unitedstates',
    usa: 'unitedstates',
    unitedstatesofamerica: 'unitedstates',
    uk: 'unitedkingdom',
    greatbritain: 'unitedkingdom',
    britain: 'unitedkingdom',
    uae: 'unitedarabemirates',
    turkey: 'turkiye',
    czechrepublic: 'czechia',
    russianfederation: 'russia',
    vietnamsocialistrepublic: 'vietnam',
    republicofkorea: 'southkorea',
    korearepublicof: 'southkorea',
    democraticpeoplesrepublicofkorea: 'northkorea'
  };
  if (aliases[normalized]) return aliases[normalized]!;
  if (COUNTRY_ALPHA3_ALIASES[normalized]) return COUNTRY_ALPHA3_ALIASES[normalized]!;
  if (/^[a-z]{2}$/.test(normalized)) {
    const displayName = new Intl.DisplayNames(['en'], { type: 'region' }).of(normalized.toUpperCase());
    if (displayName && displayName.toLowerCase() !== normalized) {
      return normalizeApplicationAnswerOption(displayName);
    }
  }
  return normalized;
}

function applicationCountryOptionVariants(value: string): string[] {
  const expanded = value.replace(/\(([^)]*)\)/g, ' | $1');
  return [...new Set([
    value,
    ...expanded.split(/[|•·/;,()[\]]|\s+(?:[-–—:])\s+/).filter(Boolean)
  ].map(normalizeApplicationCountryOption).filter(Boolean))];
}

export function applicationCountrySearchVariants(value: string): string[] {
  const cleaned = value.trim();
  if (!cleaned) return [];
  const canonical = normalizeApplicationCountryOption(cleaned);
  const aliases = COUNTRY_SEARCH_VARIANTS[canonical] ?? [];
  const normalizedInput = normalizeApplicationAnswerOption(cleaned);
  const displayName = /^[a-z]{2}$/.test(normalizedInput)
    ? new Intl.DisplayNames(['en'], { type: 'region' }).of(normalizedInput.toUpperCase()) ?? ''
    : '';
  return [...new Set([cleaned, displayName, ...aliases].map((item) => item.trim()).filter(Boolean))].slice(0, 8);
}


export function shouldPersistConfirmedCountryOptionValue(existing: string, selected: string): boolean {
  return Boolean(existing.trim() && selected.trim() &&
    existing.trim() !== selected.trim() &&
    normalizeApplicationCountryOption(existing) === normalizeApplicationCountryOption(selected));
}

export function applicationCountryOptionMatches(answer: string, optionLabel: string, optionValue: string): boolean {
  const target = applicationCountryOptionVariants(answer);
  const options = [...applicationCountryOptionVariants(optionLabel), ...applicationCountryOptionVariants(optionValue)];
  return target.some((candidate) => options.includes(candidate));
}

export function applicationPhoneCountryOptionMatches(answer: string, optionLabel: string, optionValue: string): boolean {
  return applicationCountryOptionMatches(answer, optionLabel, optionValue);
}

export function mergeReviewedApplicationOptionValues(
  existingValues: readonly string[],
  requestedValues: readonly string[],
  replaceExisting = false
): string[] {
  const retained = replaceExisting ? [] : existingValues;
  return [...new Set([...retained, ...requestedValues].map((value) => value.trim()).filter(Boolean))].sort();
}

export function shouldRetainReviewedApplicationCheckbox(
  currentlyChecked: boolean,
  requested: boolean,
  replaceExisting = false
): boolean {
  return requested || (!replaceExisting && currentlyChecked);
}

export function confirmedProfileValueForMaxLength(
  field: ConfirmedProfileField,
  value: string,
  maxLength: number
): string {
  if (field === 'postalCode' && maxLength === 5) {
    const zipPlusFour = /^(\d{5})-\d{4}$/.exec(value.trim());
    if (zipPlusFour) return zipPlusFour[1]!;
  }
  return value;
}

export function browserTextValueFitsMaxLength(value: string, maxLength: number): boolean {
  return !Number.isInteger(maxLength) || maxLength < 0 || value.length <= maxLength;
}

export function reviewedApplicationValueReadbackMatches(expected: string, actual: string): boolean {
  return expected.replace(/\s+/g, ' ').trim() === actual.replace(/\s+/g, ' ').trim();
}

export function splitApplicationMultiSelectAnswer(value: string): string[] {
  return [...new Set(value.split(/[\r\n;]+/).map((item) => item.trim()).filter(Boolean))];
}

function educationDegreeLevel(value: string): string | null {
  const normalized = normalizeApplicationAnswerOption(value);
  if (/\b(?:associate|aas|aa|as)\b/i.test(value) || /^(?:aas|aa|as)$/.test(normalized)) return 'associate';
  if (/\b(?:bachelor|bachelors|bsc|beng|bfa|bba)\b/i.test(value) || /^(?:bs|ba|bsc|beng|bfa|bba)$/.test(normalized)) return 'bachelor';
  if (/\b(?:master|masters|msc|mba|mfa|meng)\b/i.test(value) || /^(?:ms|ma|msc|mba|mfa|meng)$/.test(normalized)) return 'master';
  if (/\b(?:doctor|doctorate|doctoral|phd|md|edd|jd)\b/i.test(value) || /^(?:phd|md|edd|jd)$/.test(normalized)) return 'doctorate';
  if (/\b(?:professional|postsecondary|trade|vocational) certificate\b|\bcertificate\b/i.test(value)) return 'certificate';
  if (/\b(?:ged|high school diploma|high school equivalency|secondary school diploma|secondary education certificate)\b/i.test(value)) return 'secondary';
  return null;
}

export function applicationAnswerMatchesOption(
  prompt: string,
  answer: string,
  optionLabel: string,
  optionValue: string
): boolean {
  const target = normalizeApplicationAnswerOption(answer);
  const label = normalizeApplicationAnswerOption(optionLabel);
  const value = normalizeApplicationAnswerOption(optionValue);
  if (target && label && target === label) return true;
  if (!label && target && target === value) return true;
  if (/\b(?:degree|qualification|education level|credential)\b/i.test(prompt)) {
    const answerLevel = educationDegreeLevel(answer);
    if (answerLevel && answerLevel === educationDegreeLevel(optionLabel || optionValue)) return true;
  }
  if (/\b(?:state|province|region)\b/i.test(prompt)) {
    const targetAliases = applicationStateOptionAliases(answer);
    const labelAliases = applicationStateOptionAliases(optionLabel);
    const valueAliases = applicationStateOptionAliases(optionValue);
    return targetAliases.some((alias) => labelAliases.includes(alias)) ||
      (!label && targetAliases.some((alias) => valueAliases.includes(alias)));
  }
  if (!/\bcountr(?:y|ies)\b/i.test(prompt)) return false;
  const countryTarget = normalizeApplicationCountryOption(answer);
  const countryLabel = normalizeApplicationCountryOption(optionLabel);
  const countryValue = normalizeApplicationCountryOption(optionValue);
  return Boolean(countryTarget && (
    countryTarget === countryLabel || (!countryLabel && countryTarget === countryValue)
  ));
}


export function resolveBrowserQuestionControlIndices(
  expected: readonly BrowserQuestionControlIdentity[],
  live: readonly (BrowserQuestionControlIdentity & { index: number })[]
): number[] | null {
  if (!expected.length || expected.length > 2000 || live.length > 2000) return null;
  const normalize = (value: string) => normalizeApplicationAnswerOption(value);
  const compatible = (candidate: BrowserQuestionControlIdentity, target: BrowserQuestionControlIdentity) => {
    if (candidate.tagName !== target.tagName || candidate.type !== target.type) return false;
    if (target.role && candidate.role !== target.role) return false;
    if (target.optionValue && candidate.optionValue !== target.optionValue) return false;
    return true;
  };
  const labelsCompatible = (candidate: BrowserQuestionControlIdentity, target: BrowserQuestionControlIdentity) => {
    const expectedLabel = normalize(target.optionLabel || target.label);
    const actualLabel = normalize(candidate.optionLabel || candidate.label);
    return !expectedLabel || !actualLabel || expectedLabel === actualLabel ||
      (expectedLabel.length >= 8 && actualLabel.includes(expectedLabel)) ||
      (actualLabel.length >= 8 && expectedLabel.includes(actualLabel));
  };
  const resolved: number[] = [];
  for (const target of expected) {
    const attributes: Array<[keyof BrowserQuestionControlIdentity, string | undefined]> = [
      ['id', target.id],
      ['automationId', target.automationId],
      ['testId', target.testId],
      ['dataTest', target.dataTest],
      ['dataQa', target.dataQa],
      ['fieldId', target.fieldId],
      ['labelledBy', target.labelledBy ?? ''],
      ['name', target.name]
    ];
    let match: (typeof live)[number] | undefined;
    for (const [attribute, value] of attributes) {
      if (!value) continue;
      const matches = live.filter((candidate) =>
        candidate[attribute] === value && compatible(candidate, target)
      );
      if (matches.length === 1) {
        match = matches[0];
        break;
      }
    }
    if (!match) {
      const matches = live.filter((candidate) => compatible(candidate, target) &&
        Boolean(target.label || target.optionLabel) && labelsCompatible(candidate, target));
      if (matches.length === 1) match = matches[0];
    }
    if (!match || resolved.includes(match.index)) return null;
    resolved.push(match.index);
  }
  return resolved;
}

export async function resolveApplicationFormFieldSelector(
  page: BrowserPage,
  provider: BrowserProvider
): Promise<string> {
  const scopedSelector = getApplicationAdapterFieldSelector(provider);
  return await page.locator(scopedSelector).count() > 0
    ? scopedSelector
    : 'input, textarea, select';
}
