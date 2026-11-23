import { skillEquivalentPhrases } from './resume-matching.js';
import { buildStructuredResumeEntries } from './structured-resume.js';
import { normalizeApplicationAnswerOption } from './application-value-normalization.js';
import { parsePhoneExtension } from '../international-profile.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';

export type ConfirmedProfileField =
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'middleInitial'
  | 'lastName'
  | 'nameSuffix'
  | 'email'
  | 'phone'
  | 'phoneCountry'
  | 'phoneExtension'
  | 'location'
  | 'city'
  | 'cityState'
  | 'state'
  | 'postalCode'
  | 'country'
  | 'employer'
  | 'jobTitle'
  | 'linkedinUrl'
  | 'githubUrl'
  | 'portfolioUrl'
  | 'applicationSource'
  | 'profileSummary'
  | 'skillsSummary'
  | 'experienceSummary'
  | 'educationSummary'
  | 'certificationsSummary'
  | 'projectsSummary'
  | 'volunteerSummary'
  | 'awardsSummary'
  | 'languagesSummary'
  | 'experienceStartDate'
  | 'experienceEndDate'
  | 'experienceCurrent'
  | 'experienceDescription'
  | 'educationInstitution'
  | 'educationDegree'
  | 'educationField'
  | 'educationStartDate'
  | 'educationEndDate'
  | 'educationGraduationDate'
  | 'educationGpa';

export interface BrowserFormField {
  tagName: string;
  type: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  inputMode?: string;
  role?: string;
  groupLabel?: string;
  groupName?: string;
  optionLabel?: string;
  selectedValue?: string;
  value?: string;
  checked?: boolean;
  label?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  placeholder?: string;
  dataIntlTelInputId?: string;
  dataTestId?: string;
  dataAutomationId?: string;
  dataTest?: string;
  dataQa?: string;
  dataFieldId?: string;
  title?: string;
  description?: string;
  optionValue?: string;
  multiple?: boolean;
  contentEditable?: boolean;
  multiline?: boolean;
}

const SENSITIVE_FIELD_SIGNAL = /\b(work authorization|authorized to work|eligible to work|eligibility|work permit|sponsorship|visa|citizenship|work email|business email|employer email|work phone|office phone|alternate email|secondary email|alternate phone|secondary phone|alternate url|secondary url|other website|alternate website|secondary website|previous website|former website|reference website|referrer|maiden(?: first| given| middle| last| family| full)? name|former(?: first| given| middle| last| family| full)? name|previous(?: first| given| middle| last| family| full)? name|other(?: first| given| middle| last| family| full)? name|alias|nickname|spouse|parent|guardian|relative|friend|colleague|immigration|race|ethnicity|gender|sex|pronoun|disability|veteran|military|date of birth|birth date|age|social security|\bssn\b|criminal|background check|salary|compensation|desired pay|pay expectation|notice period|emergency|reference|current employer|previous employer|employer|company|organization|school|password|resume|cover letter|upload|legal|attestation|consent|privacy|demographic|accommodation|screening|preferred|desired|relocation|commute|street address|work location|manager|supervisor|recruiter|hiring manager|credit card|billing name|shipping name|other email|previous email|former email|reference email|other phone|previous phone|former phone|reference phone|other url|previous url|former url|reference url)\b/i;
export function cleanBrowserLabel(value: string | undefined): string {
  const normalized = (value ?? '').replace(/\s*\*+\s*/g, ' ').replace(/\s+/g, ' ').trim();
  const words = normalized.split(' ').filter(Boolean);
  if (words.length > 1 && words.length % 2 === 0) {
    const midpoint = words.length / 2;
    const first = words.slice(0, midpoint).join(' ');
    const second = words.slice(midpoint).join(' ');
    if (first.toLocaleLowerCase() === second.toLocaleLowerCase()) return first.slice(0, 400);
  }
  return normalized.slice(0, 400);
}

export function fieldSignal(field: BrowserFormField): string {
  return [...new Set([field.name, field.id, field.autocomplete, field.inputMode, field.groupName, field.groupLabel, field.label, field.ariaLabel, field.placeholder, field.title, field.description, field.dataTestId, field.dataAutomationId, field.dataTest, field.dataQa, field.dataFieldId, field.optionLabel]
    .map((value) => cleanBrowserLabel(value))
    .filter(Boolean))]
    .join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[._\[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function isConfirmedLocationAutocompleteControl(field: BrowserFormField): boolean {
  return [field.name, field.id, field.dataAutomationId, field.dataTestId, field.dataTest, field.dataQa, field.label, field.ariaLabel, field.placeholder]
    .filter((value): value is string => Boolean(value))
    .some((value) => /^(?:location(?:[._-]label)?|locationlabel)$/i.test(
      value.trim().replace(/\s*\*+\s*$/, '').replace(/\s+/g, '').toLowerCase()
    ));
}

export function isCurrentEmploymentCheckbox(field: BrowserFormField): boolean {
  if (field.tagName.toLowerCase() !== 'input' || field.type.toLowerCase() !== 'checkbox') return false;
  const signal = fieldSignal(field);
  return /\b(?:i currently work here|i am currently employed|i'm currently employed|currently employed|currently working here|this is my current (?:job|position|role)|current (?:job|position|role) at this employer)\b/i.test(signal) &&
    !SENSITIVE_FIELD_SIGNAL.test(signal);
}

export function isExplicitManualEmploymentQuestion(field: BrowserFormField): boolean {
  const signal = fieldSignal(field);
  return /\b(?:who is your current or previous employer|current or previous employer)\b/i.test(signal) ||
    /\b(?:what is your current or previous job title|current or previous job title)\b/i.test(signal);
}

function classifyLocalizedCoreProfileField(field: BrowserFormField): ConfirmedProfileField | null {
  const label = [field.label, field.ariaLabel, field.placeholder]
    .map((value) => cleanBrowserLabel(value).normalize('NFKD').replace(/[\u0300-\u036f]/g, ''))
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  if (!label || label.length > 180) return null;

  if (/^(?:nombre|nombre de pila|prenom|vorname|primeiro nome)$/.test(label)) return 'firstName';
  if (/^(?:apellido|apellidos|nom de famille|nachname|sobrenome)$/.test(label)) return 'lastName';
  if (/^(?:nombre completo|nom complet|vollstandiger name|nome completo)$/.test(label)) return 'fullName';
  if (/^(?:correo electronico|direccion de correo electronico|courriel|adresse electronique|e mail adresse|email adresse)$/.test(label)) return 'email';
  if (/^(?:telefono|numero de telefono|telephone|numero de telephone|telefon|telefonnummer|telefone|numero de telefone)$/.test(label)) return 'phone';

  if (/^(?:ciudad actual|ciudad de residencia|ville actuelle|ville de residence|aktuelle stadt|wohnsitzstadt|cidade atual|cidade de residencia)$/.test(label)) return 'city';
  if (/^(?:estado actual|estado de residencia|etat actuel|etat de residence|aktuelles bundesland|bundesland des wohnsitzes|estado atual|estado de residencia atual)$/.test(label)) return 'state';
  if (/^(?:codigo postal actual|codigo postal de residencia|code postal actuel|code postal de residence|aktuelle postleitzahl|postleitzahl des wohnsitzes|cep atual|cep de residencia)$/.test(label)) return 'postalCode';
  if (/^(?:pais actual|pais de residencia|pays actuel|pays de residence|wohnland|land des wohnsitzes|pais atual|pais de residencia atual)$/.test(label)) return 'country';
  return null;
}

export function classifyConfirmedProfileField(field: BrowserFormField): ConfirmedProfileField | null {
  const tagName = field.tagName.toLowerCase();
  const type = field.type.toLowerCase();
  if (!['input', 'textarea', 'select'].includes(tagName)) return null;
  if (tagName === 'input' && !['text', 'email', 'tel', 'url', 'number', 'date', 'month'].includes(type)) return null;

  const signal = fieldSignal(field);
  const autocomplete = (field.autocomplete ?? '').toLowerCase().split(/\s+/);
  const explicitNameSuffix = autocomplete.includes('honorific-suffix');
  if (explicitNameSuffix && !SENSITIVE_FIELD_SIGNAL.test(signal)) return 'nameSuffix';
  if (autocomplete.includes('honorific-prefix') ||
      /^(?:prefix|salutation|honorific)$/.test(signal) ||
      /\b(?:name|salutation|honorific)\s+prefix\b|\bprefix\s+(?:of|for)\s+(?:your )?name\b/.test(signal)) return null;
  const textControl = tagName === 'textarea' || type === 'textarea';
  const multipleControl = field.multiple === true;
  const explicitSummaryRequest = /\b(?:list|summari[sz]e)\b/.test(signal);
  const explicitExperienceSummaryRequest = explicitSummaryRequest || /\b(?:include|provide|enter|add)\b/.test(signal);
  const employmentEmployerField = /\bwho is your current or previous employer\b|\bcurrent or previous employer\b/.test(signal);
  const employmentJobTitleField = /\bwhat is your current or previous job title\b|\bcurrent or previous job title\b/.test(signal);
  const employmentContext = employmentEmployerField || employmentJobTitleField ||
    /\b(?:work|employment|professional|career)\s*(?:experience|history|record|details|background)\b|\b(?:experience|employment)\s*(?:record|history|details)\b|\bexperience\b.{0,80}\b(?:employer|company|organization|organisation|job title|position title|role title)\b|\bemployment\s+(?:start|end|from|to)\s*(?:date|month|year)\b|\bemployment\b/i.test(signal);
  const educationContext = /\b(?:educat\w*|academic|school|university|college|institution|degree|graduat\w*|major|field of study|stud(?:y|ied|ying))\b/i.test(signal);
  const asksForEducationDetail =
    /\b(?:what|which|where)\s+(?:school|university|college|institution|degree|qualification|major|field|year)\b|\b(?:what|where) did you study\b|\bwhen did you graduate\b|\b(?:school|university|college|institution)\s+(?:name|attended)\b|\bname of (?:your )?(?:school|university|college|institution)\b/i.test(signal);
  const educationPresenceQuestion = educationContext &&
    /\b(?:have|has|did|do|are|were)\s+you\b/i.test(signal) && !asksForEducationDetail;
  if (educationPresenceQuestion) return null;
  const educationInstitutionField = educationContext &&
    (/\b(?:school|university|college|institution|academy)\b/i.test(signal) ||
      /\bwhere did you study\b/i.test(signal)) && !educationPresenceQuestion;
  const employerField = employmentEmployerField ||
    (employmentContext && /\b(?:employer|company|organization|organisation)\b/i.test(signal));
  const jobTitleField = employmentJobTitleField ||
    (employmentContext && /\b(?:job title|position title|role title|occupation|job role|position held|role held|what position did you hold|what role did you hold)\b/i.test(signal));
  const explicitLegalNameField = /\b(?:legal|government)\s+(?:full|first|given|last|family)\s+name\b|\b(legal|government)\b.*\b(first|given|last|family|full)\s+name\b|\b(first|given|last|family|full)\s+name\b.*\b(legal|government)\b/.test(signal);
  const explicitlyProfileExperience = employmentContext && (employerField || jobTitleField);
  if (/\blegal\b/.test(signal) && !explicitLegalNameField) return null;
  const sensitiveDecisionSignal = /\b(?:work authorization|authorized to work|authorised to work|eligible to work|work permit|sponsorship|visa|immigration|citizenship|nationality|race|ethnicity|hispanic|latino|gender|sex|pronoun|veteran|military|disability|religion|sexual orientation|date of birth|birth date|social security|ssn|criminal|background check|salary|compensation|desired pay|pay expectation|notice period|emergency|reference|password|attestation|consent|privacy|accommodation|relocation|preferred salary)\b/i;
  if (sensitiveDecisionSignal.test(signal)) return null;
  if (SENSITIVE_FIELD_SIGNAL.test(signal.replace(/\blegal\b/g, '')) &&
      !explicitlyProfileExperience && !educationInstitutionField) return null;
  const exampleBasedScreeningPrompt =
    /\b(?:tell us|describe|share|give|provide|walk us through)\b.{0,90}\b(?:a time|an example|a situation|a challenge|a conflict|a mistake|a failure|a problem|an obstacle)\b|\bhow (?:did|do|would|could) you\b.{0,90}\b(?:handle|manage|resolve|approach|respond|deal with)\b|\bwhat would you\b/i.test(signal);
  if (textControl && exampleBasedScreeningPrompt) return null;

  const phoneExtensionField = autocomplete.includes('tel-extension') ||
    /\b(?:phone|telephone|mobile|cell)(?: number)?\s*(?:extension|ext)\b|\b(?:extension|ext)\s*(?:for|of)\s*(?:phone|telephone|mobile|cell)\b/.test(signal) ||
    field.groupLabel?.trim().toLowerCase() === 'phone' && /\b(?:extension|ext)\b/.test(signal);
  if (phoneExtensionField) return 'phoneExtension';
  const phoneCountryCode = autocomplete.some((token) =>
    ['tel-country-code', 'tel-extension', 'tel-area-code', 'tel-local', 'tel-local-prefix', 'tel-local-suffix'].includes(token)
  ) || /\b(?:(?:phone|telephone|tel|mobile)\s*)?(?:country|dial(?:ing)?|area|local(?:\s+(?:prefix|suffix))?)\s*code\b|\b(?:country|dial(?:ing)?|area)\s*code(?:\s+for)?\s*(?:phone|telephone|mobile)\b|\b(?:phone|telephone|mobile)\s*(?:number\s*)?(?:extension|area code)\b/.test(signal);
  const phoneField = !phoneCountryCode && (type === 'tel' || field.inputMode?.toLowerCase() === 'tel' ||
    autocomplete.some((token) => token === 'tel' || token === 'tel-national') ||
    /\b(phone|telephone|mobile|cell(?:ular)?(?: phone)?|contact number|phone number)\b/.test(signal));
  if (tagName === 'input' && type === 'number' && !phoneField && !/\b(zip(?: code)?|postal code|post code|postcode)\b/.test(signal)) return null;

  const currentResidenceCountry = autocomplete.includes('country-name') ||
    /^(?:country|country name|current country|country of residence|residence country)$/.test(signal) ||
    /\bcountry\b.*\b(currently reside|current residence|residence)\b/.test(signal);
  const phoneCountry = !phoneCountryCode && !currentResidenceCountry && (
    (field.role?.toLowerCase() === 'combobox' &&
      field.groupLabel?.trim().toLowerCase() === 'phone' && /\bcountry\b/.test(signal)) ||
    /\bphone country\b/.test(signal)
  );
  const futureWorkCountry = /\b(anticipate|expect|plan|intend|working|work|role|locations?)\b/.test(signal) &&
    /\bcountr(?:y|ies)\b/.test(signal);
  const currentResidenceLocation = /\b(?:current|home|residential|residence)\s+(?:city|town|state|province|zip(?: code)?|postal code|location|address)\b|\bwhere (?:do|are) you (?:currently )?(?:live|reside|based)\b|\bcurrently (?:live|reside|based)\b/.test(signal);
  const targetWorkLocation = /\b(?:work|working|employment|job|role|position|office|target|preferred|intended|anticipated|prospective)\s+(?:city|town|state|province|zip(?: code)?|postal code|location|address)\b|\b(?:city|town|state|province|zip(?: code)?|postal code|location|address)\b.{0,80}\b(?:intend|plan|anticipate|expect|work|working|employment|role|job|position|office|commute|for this job|for this role)\b|\b(?:intend|plan|anticipate|expect)\b.{0,80}\b(?:work|working|employment|role|job|position|office)\b.{0,80}\b(?:city|town|state|province|zip|postal|location|address)\b/.test(signal);
  if (targetWorkLocation && !currentResidenceLocation) return null;
  if (isConfirmedLocationAutocompleteControl(field)) return 'location';
  const countryField = currentResidenceCountry && !futureWorkCountry;
  const referralField = /(where|how) did you hear (about|of)|application referral source|source of application/.test(signal);
  const selectLabelSignal = [field.groupLabel, field.label, field.ariaLabel, field.placeholder]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const selectHasLocationMetadata = autocomplete.some((token) =>
    ['address-level1', 'address-level2', 'postal-code'].includes(token)
  ) || /\b(city|town|state|province|zip|postal code)\b/.test(selectLabelSignal);

  if (phoneCountry && !futureWorkCountry) return 'phoneCountry';
  if (countryField) return 'country';
  if (autocomplete.includes('email') || type === 'email' || /\b(email|e mail)\b/.test(signal)) return 'email';
  if (phoneField) return 'phone';
  if (autocomplete.includes('given-name') || /\b(first|given)\s+name\b|\bforename\b/.test(signal)) return 'firstName';
  if (autocomplete.includes('additional-name') || /\bmiddle\s+name\b/.test(signal)) return 'middleName';
  if (/\bmiddle\s+initial\b/.test(signal)) return 'middleInitial';
  if (autocomplete.includes('family-name') || /\b(last\s+name|family\s+name|surname)\b/.test(signal)) return 'lastName';
  const conventionalNameAttribute = field.name?.trim().toLowerCase() === 'name' &&
    ![field.label, field.ariaLabel, field.placeholder].some((value) => value?.trim());
  if (autocomplete.includes('name') || conventionalNameAttribute ||
      /\b(full name|legal name|applicant name|candidate name|your full name|your legal name|name as it appears)\b/.test(signal)) return 'fullName';
  const localizedField = classifyLocalizedCoreProfileField(field);
  if (localizedField) return localizedField;

  if (educationContext) {
    if (/\b(?:gpa|grade point average)\b/.test(signal)) return 'educationGpa';
    if (/\b(?:graduation|completion)\s+(?:date|year)\b|\b(?:date|year) of (?:graduation|completion)\b|\bwhen did you graduate\b|\b(?:graduated|completed)\s+(?:in|on)\s+(?:19|20)\d{2}\b/.test(signal)) return 'educationGraduationDate';
    if (/\b(?:start|from|beginning)\s*(?:date|year)|\battended from\b/.test(signal)) return 'educationStartDate';
    if (/\b(?:end|to)\s*(?:date|year)|\battended to\b/.test(signal)) return 'educationEndDate';
    if (/\b(?:major|field of study|area of study|concentration|speciali[sz]ation|discipline|what did you study|what subject did you study)\b/.test(signal)) return 'educationField';
    if (/\b(?:degree|qualification|credential)\b|\b(?:highest|level of) education\b|\beducation level\b/.test(signal)) return 'educationDegree';
    if (educationInstitutionField) return 'educationInstitution';
    if (textControl && /\b(?:education|educational|academic|schooling)\b/.test(signal)) return 'educationSummary';
  }

  if (employmentContext) {
    if (employerField) return 'employer';
    if (jobTitleField) return 'jobTitle';
    if (/\b(?:start|from|beginning)\s*(?:date|month|year)|\bstarted\b|\bstart date\b/.test(signal)) return 'experienceStartDate';
    if (/\b(?:end|to)\s*(?:date|month|year)|\bended\b|\bend date\b/.test(signal)) return 'experienceEndDate';
    if (/\b(?:responsibilit|duties|achievements|accomplishments|job description|role description)\b/.test(signal)) return 'experienceDescription';
    if (textControl && explicitExperienceSummaryRequest &&
        /\b(?:work|employment|career)\b/.test(signal) &&
        /\b(?:experience|history|roles?|positions?|responsibilities|duties)\b/.test(signal)) return 'experienceSummary';
  }

  const behavioralStrengthPrompt = /\bstrengths?\b.{0,50}\bweakness(?:es)?\b|\bweakness(?:es)?\b.{0,50}\bstrengths?\b/.test(signal);
  const experienceNarrativeContext =
    /\b(?:work|employment|career|previous|prior|past)\b.{0,80}\b(?:experience|history|roles?|positions?|responsibilities|duties)\b|\b(?:experience|history|roles?|positions?|responsibilities|duties)\b.{0,80}\b(?:work|employment|career|previous|prior|past)\b/.test(signal);
  if (textControl && explicitSummaryRequest && experienceNarrativeContext &&
      !/\b(?:why|motivation|motivated|interest|interested|reason|passion|why should we hire)\b/.test(signal)) {
    return 'experienceSummary';
  }
  if (textControl && explicitSummaryRequest && /\b(?:about yourself|introduce yourself|professional background|professional summary|career summary)\b/.test(signal) &&
      !/\b(?:why|motivation|motivated|interest|interested|reason|passion)\b/.test(signal)) {
    return 'profileSummary';
  }

  const skillTarget = textControl || multipleControl || (tagName === 'input' && type === 'text');
  const certificationTarget = skillTarget ||
    /^(?:certifications?|certificates?|licenses?|licences?)$/.test(normalizeApplicationAnswerOption(field.name ?? field.id ?? ''));
  if (!behavioralStrengthPrompt && explicitSummaryRequest &&
      /\b(?:skills?|competenc(?:y|ies)|expertise|technical abilities|(?:technical )?capabilit(?:y|ies)|technical knowledge|proficienc(?:y|ies)|strengths|core strengths|areas of expertise|areas of strength|tools and platforms|tools and technologies|technology stack|technologies|platforms|software tools|programming languages)\b/.test(signal) &&
      skillTarget) {
    return 'skillsSummary';
  }
  if (explicitSummaryRequest &&
      /\b(?:certifications?|certificates?|licenses?|licences?|professional credentials)\b/.test(signal) &&
      certificationTarget) {
    return 'certificationsSummary';
  }
  if ((textControl || (tagName === 'input' && type === 'text')) && /\b(?:projects?|portfolio projects?|project portfolio|selected work)\b/.test(signal)) return 'projectsSummary';
  if ((textControl || (tagName === 'input' && type === 'text')) && /\bvolunteer(?:ing)? experience\b|\bcommunity (?:service|involvement|engagement)\b/.test(signal)) return 'volunteerSummary';
  if ((textControl || (tagName === 'input' && type === 'text')) && /\b(?:awards?|honors?|honours|achievements|recognition)\b/.test(signal)) return 'awardsSummary';
  if ((textControl || (tagName === 'input' && type === 'text')) && /\b(?:languages?|language proficiency|spoken languages|languages spoken)\b/.test(signal)) return 'languagesSummary';
  if (textControl && /\b(?:professional|career|profile)\s+(?:summary|profile|bio|overview)\b|\bprofessional overview\b|\bcareer overview\b|\b(?:brief|short) (?:professional )?(?:bio|introduction)\b(?!\s+of\s+yourself)/.test(signal)) return 'profileSummary';

  if (tagName === 'select' && !countryField && !referralField && !selectHasLocationMetadata &&
      !educationContext && !employmentContext && !multipleControl) return null;
  if (/\bcity\s*(?:(?:,|\/|\+)\s*|(?:and|&)\s+)(?:state|province)\b|\bcity\s+(?:state|province)\b/.test(signal)) return 'cityState';
  if (autocomplete.includes('address-level2') || /\b(city|town)\b/.test(signal)) return 'city';
  if (autocomplete.includes('address-level1') || /\b(state|province)\b/.test(signal)) return 'state';
  if (autocomplete.includes('postal-code') || /\b(zip(?: code)?|postal code|post code|postcode)\b/.test(signal)) return 'postalCode';
  if (/\blinkedin\b|\blinked\s+in\b/.test(signal)) return 'linkedinUrl';
  if (/\bgithub\b|\bgit\s+hub\b/.test(signal)) return 'githubUrl';
  if (/\b(portfolio|personal website|personal site|website|web site|personal url)\b/.test(signal)) return 'portfolioUrl';
  if (referralField) return 'applicationSource';
  if (/^(current )?location$/.test(signal)) return 'location';
  return null;
}
export function isConfirmedPhoneCountryControl(field: BrowserFormField): boolean {
  const groupLabel = field.groupLabel?.trim().toLowerCase() ?? '';
  return field.role?.toLowerCase() === 'combobox' &&
    /\bcountry\b/.test(fieldSignal(field)) &&
    !isConfirmedCurrentResidenceCountry(field) &&
    (groupLabel === 'phone' || /\bphone country\b/.test(fieldSignal(field)) || /\bphone\b/.test(groupLabel));
}

export function isConfirmedCurrentResidenceCountry(field: BrowserFormField): boolean {
  const signal = fieldSignal(field);
  const autocomplete = (field.autocomplete ?? '').toLowerCase().split(/\s+/);
  return autocomplete.includes('country-name') ||
    /\b(current country|country of residence|residence country)\b/.test(signal) ||
    /\bcountry\b.*\b(currently reside|current residence|residence)\b/.test(signal);
}

export function profileLocationParts(profile: ExtractedResumeProfile): { city: string; state: string; postalCode: string } {
  const location = profile.location.trim();
  const postalMatch = /\b(\d{5}(?:-\d{4})?)\s*$/.exec(location);
  const withoutPostal = postalMatch ? location.slice(0, postalMatch.index).trim() : location;
  const segments = withoutPostal.split(',').map((part) => part.trim()).filter(Boolean);
  const stateFromSegments = segments.length > 1 ? segments[1]!.replace(/\s+United States$/i, '').trim() : '';
  return {
    city: profile.city?.trim() || segments[0] || '',
    state: profile.state?.trim() || stateFromSegments,
    postalCode: profile.postalCode?.trim() || postalMatch?.[1] || ''
  };
}

export function parseConfirmedProfileName(fullName: string): {
  firstName: string;
  middleName: string;
  middleInitial: string;
  lastName: string;
  suffix: string;
} {
  const tokens = fullName.replace(/,/g, ' ').trim().split(/\s+/).filter(Boolean);
  if (/^(?:mr|mrs|ms|miss|dr|prof|rev)\.?$/i.test(tokens[0] ?? '')) tokens.shift();
  const suffixToken = tokens.at(-1) ?? '';
  const normalizedSuffix = suffixToken.replace(/\./g, '').toLowerCase();
  const suffix = ['jr', 'sr', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'phd', 'md', 'esq'].includes(normalizedSuffix)
    ? suffixToken
    : '';
  if (suffix) tokens.pop();
  if (tokens.length > 5) return { firstName: '', middleName: '', middleInitial: '', lastName: '', suffix };
  if (!tokens.length) return { firstName: '', middleName: '', middleInitial: '', lastName: '', suffix };

  let surnameStart = tokens.length > 1 ? tokens.length - 1 : 1;
  const multiWordParticles = ['de la', 'de las', 'de los', 'van der', 'van den', 'von der', 'von den'];
  const preceding = tokens.slice(0, -1).join(' ').toLowerCase();
  const matchedParticle = multiWordParticles.find((particle) => preceding.endsWith(particle));
  const hasSingleWordSurnameParticle = tokens.length > 2 &&
    /^(?:de|del|da|das|dos|do|di|du|van|von|la|le|bin|al|st|ter)$/i.test(tokens.at(-2)!);
  if (tokens.length > 3 && !matchedParticle && !hasSingleWordSurnameParticle) {
    return { firstName: '', middleName: '', middleInitial: '', lastName: '', suffix };
  }
  if (matchedParticle) {
    surnameStart = tokens.length - matchedParticle.split(' ').length - 1;
  } else if (hasSingleWordSurnameParticle) {
    surnameStart = tokens.length - 2;
  }
  surnameStart = Math.max(1, Math.min(tokens.length - 1, surnameStart));
  const middleName = tokens.slice(1, surnameStart).join(' ');
  const middleToken = middleName.split(/\s+/).filter(Boolean)[0] ?? '';
  return {
    firstName: tokens[0] ?? '',
    middleName,
    middleInitial: middleToken.replace(/[^a-z]/gi, '').slice(0, 1),
    lastName: tokens.slice(surnameStart).join(' '),
    suffix
  };
}
function confirmedProfileNameParts(profile: ExtractedResumeProfile): ReturnType<typeof parseConfirmedProfileName> {
  const parsed = parseConfirmedProfileName(profile.fullName);
  const stored = {
    firstName: profile.firstName?.trim() ?? '',
    middleName: profile.middleName?.trim() ?? '',
    middleInitial: profile.middleInitial?.trim() ?? '',
    lastName: profile.lastName?.trim() ?? '',
    suffix: profile.nameSuffix?.trim() ?? ''
  };
  const hasStoredParts = [
    profile.firstName, profile.middleName, profile.middleInitial, profile.lastName, profile.nameSuffix
  ].some((part) => part !== undefined);
  const storedFullName = [stored.firstName, stored.middleName || stored.middleInitial, stored.lastName, stored.suffix]
    .filter(Boolean).join(' ');
  return hasStoredParts && (!profile.fullName.trim() || storedFullName === profile.fullName.trim())
    ? stored
    : parsed;
}


type EducationProfileRecord = {
  institution: string;
  degree: string;
  field: string;
  startDate: string;
  endDate: string;
  graduationDate: string;
  gpa: string;
};

function parseEducationProfileRecords(profile: ExtractedResumeProfile): EducationProfileRecord[] {
  const records: EducationProfileRecord[] = [];
  let current: EducationProfileRecord = {
    institution: '', degree: '', field: '', startDate: '', endDate: '', graduationDate: '', gpa: ''
  };
  const hasData = (record: EducationProfileRecord) => Object.values(record).some(Boolean);
  const flush = () => {
    if (hasData(current)) records.push(current);
    current = { institution: '', degree: '', field: '', startDate: '', endDate: '', graduationDate: '', gpa: '' };
  };
  const degreePattern = /\b(?:associate(?: of (?:arts|science|applied science))?|bachelor(?: of (?:arts|science|engineering|fine arts|business administration))?|master(?: of (?:arts|science|business administration|engineering|fine arts))?|doctor(?: of (?:philosophy|medicine|education|law))?|ph\.?\s?d\.?|m\.?\s?b\.?\s?a\.?|b\.?\s?s\.?|b\.?\s?a\.?|m\.?\s?s\.?|diploma|ged)\b/i;
  const institutionPattern = /\b(?:university|college|institute|school|academy)\b/i;
  const datePattern = /\b(?:19|20)\d{2}\b/g;
  for (const line of profile.education.replace(/\r\n?/g, '\n').split('\n').map((item) => item.trim()).filter(Boolean).slice(0, 80)) {
    const segments = line.split(/\s*[,;|]\s*|\s+[—–]\s+/).map((item) => item.trim()).filter(Boolean);
    const hasDegree = segments.some((item) => degreePattern.test(item) || /^(?:degree|qualification|credential)\s*:/i.test(item));
    const hasInstitution = segments.some((item) => institutionPattern.test(item) || /^(?:school|institution|university|college)\s*:/i.test(item));
    if ((hasDegree && current.degree) || (hasInstitution && current.institution)) flush();

    for (const segment of segments) {
      const explicitInstitution = /^(?:school|institution|university|college)\s*:\s*(.+)$/i.exec(segment);
      const explicitDegree = /^(?:degree|qualification|credential)\s*:\s*(.+)$/i.exec(segment);
      const explicitField = /^(?:major|field of study|area of study|concentration|specialization|specialisation)\s*:\s*(.+)$/i.exec(segment);
      const explicitGpa = /^(?:gpa|grade point average)\s*:\s*([0-4](?:\.\d{1,2})?)/i.exec(segment);
      const explicitGraduation = /^(?:graduation|graduated|completion|completed)\s*(?:date|year)?\s*:\s*(.+)$/i.exec(segment);
      if (explicitInstitution?.[1]) current.institution = explicitInstitution[1].trim();
      else if (explicitDegree?.[1]) current.degree = explicitDegree[1].trim();
      else if (explicitField?.[1]) current.field = explicitField[1].trim();
      else if (explicitGpa?.[1]) current.gpa = explicitGpa[1].trim();
      else if (explicitGraduation?.[1]) current.graduationDate = explicitGraduation[1].trim();
      else if (institutionPattern.test(segment)) current.institution ||= segment;
      else if (degreePattern.test(segment)) {
        current.degree ||= segment;
        const major = /\b(?:in|major(?:ing)? in)\s+([^,;|—–]+)/i.exec(segment);
        if (major?.[1]) current.field ||= major[1].trim();
      } else if (!current.field && /\b(?:major|field of study|concentration|speciali[sz]ation)\b/i.test(segment)) {
        current.field = segment.replace(/^[^:]+:\s*/i, '').trim();
      }
      const gpa = /\b(?:gpa|grade point average)\s*[:=]?\s*([0-4](?:\.\d{1,2})?)/i.exec(segment);
      if (gpa?.[1]) current.gpa ||= gpa[1];
      const range = /((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?\s+)?(?:19|20)\d{2})\s*(?:-|–|—|to)\s*((?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?\s+)?(?:19|20)\d{2})/i.exec(segment);
      if (range) {
        current.startDate ||= range[1]!.trim();
        current.endDate ||= range[2]!.trim();
      } else {
        const years = [...segment.matchAll(datePattern)].map((match) => match[0]);
        if (years.length && !current.graduationDate) current.graduationDate = years.at(-1)!;
      }
      if (!current.graduationDate) {
        const graduation = /\b(?:graduated|graduation|completed)\b[^,;|]*(?:(?:19|20)\d{2})/i.exec(segment);
        if (graduation) current.graduationDate = (graduation[0].match(/(?:19|20)\d{2}/) ?? [''])[0]!;
      }
    }
  }
  flush();
  return records;
}

function profileExperienceEntries(profile: ExtractedResumeProfile) {
  return buildStructuredResumeEntries(profile)
    .filter((entry) => entry.section === 'experience' && entry.entryType === 'experience')
    .sort((left, right) => left.sortOrder - right.sortOrder);
}

export function parseProfileMonthYear(value: string): string | null {
  const source = value.trim();
  if (!source || /^(?:present|current|ongoing|now)$/i.test(source)) return null;
  let year = '';
  let month = '';
  let match = /^(\d{4})-(\d{2})(?:-\d{2})?$/.exec(source);
  if (match) {
    year = match[1]!;
    month = match[2]!;
  } else if ((match = /^(\d{1,2})[/-](\d{4})$/.exec(source))) {
    month = match[1]!.padStart(2, '0');
    year = match[2]!;
  } else if ((match = /^(\d{4})[/-](\d{1,2})$/.exec(source))) {
    year = match[1]!;
    month = match[2]!.padStart(2, '0');
  } else if ((match = /^([a-z]{3,9})[,\s]+(\d{4})$/i.exec(source))) {
    const months: Record<string, string> = {
      jan: '01', january: '01', feb: '02', february: '02',
      mar: '03', march: '03', apr: '04', april: '04',
      may: '05', jun: '06', june: '06', jul: '07', july: '07',
      aug: '08', august: '08', sep: '09', sept: '09', september: '09',
      oct: '10', october: '10', nov: '11', november: '11', dec: '12', december: '12'
    };
    month = months[match[1]!.toLowerCase()] ?? '';
    year = match[2]!;
  }
  const monthNumber = Number(month);
  if (!/^\d{4}$/.test(year) || monthNumber < 1 || monthNumber > 12) return null;
  return year + '-' + month;
}

export function formatProfileDateForControl(
  field: ConfirmedProfileField,
  value: string,
  controlType: string,
  label: string,
  placeholder: string
): string | null {
  const source = value.trim();
  if (!source) return '';
  if ((field === 'experienceEndDate' || field === 'educationEndDate') &&
      /^(?:present|current|ongoing|now)$/i.test(source)) return null;
  const type = controlType.toLowerCase();
  const isoDate = /^(\d{4})-(\d{2})-(\d{2})$/.exec(source);
  const validIsoDate = (match: RegExpExecArray): string | null => {
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
      ? match[0]
      : null;
  };
  if (type === 'date') return isoDate ? validIsoDate(isoDate) : null;
  const formatSignal = [label, placeholder].join(' ');
  const calendarFormat = /\b(mm\s*[/-]\s*dd\s*[/-]\s*yyyy|dd\s*[/-]\s*mm\s*[/-]\s*yyyy|yyyy\s*[/-]\s*mm\s*[/-]\s*dd)\b/i.exec(formatSignal)?.[1];
  if (calendarFormat && isoDate) {
    if (!validIsoDate(isoDate)) return null;
    const format = calendarFormat.toLowerCase().replace(/\s+/g, '');
    const separator = format.match(/[/-]/)?.[0] ?? '/';
    const [, year, month, day] = isoDate;
    if (format.startsWith('dd')) return [day, month, year].join(separator);
    if (format.startsWith('yyyy')) return [year, month, day].join(separator);
    return [month, day, year].join(separator);
  }
  if (type === 'month' || /\b(?:mm\s*[/-]\s*yyyy|month\s*[/-]\s*year)\b/i.test(formatSignal)) {
    const monthYear = parseProfileMonthYear(source);
    if (!monthYear) return null;
    if (type === 'month') return monthYear;
    return /mm\s*-\s*yyyy/i.test(formatSignal)
      ? monthYear.slice(5, 7) + '-' + monthYear.slice(0, 4)
      : monthYear.slice(5, 7) + '/' + monthYear.slice(0, 4);
  }
  return source;
}

function highestEducationRecordIndex(records: EducationProfileRecord[]): number {
  if (!records.length) return 0;
  const rank = (degree: string) => {
    if (/\b(?:doctorate|doctoral|doctor of|ph\.?d|md|edd|jd)\b/i.test(degree)) return 5;
    if (/\b(?:master|mba|msc|mfa|meng)\b/i.test(degree)) return 4;
    if (/\b(?:bachelor|bsc|beng|bfa|bba)\b/i.test(degree)) return 3;
    if (/\bassociate\b|\b(?:aas|aa|as)\b/i.test(degree)) return 2;
    if (/\b(?:ged|high school|secondary|diploma)\b/i.test(degree)) return 1;
    return 0;
  };
  return records.reduce((bestIndex, record, index) =>
    rank(record.degree) > rank(records[bestIndex]!.degree) ? index : bestIndex, 0);
}

function profileRecordIndex(
  field: ConfirmedProfileField,
  control: BrowserFormField | null,
  controls: readonly BrowserFormField[],
  recordCount: number
): number | null {
  if (recordCount < 1) return null;
  if (!control || recordCount === 1) return 0;
  const signal = fieldSignal(control);
  const identifiers = [control.name, control.id, control.dataAutomationId, control.dataTestId, control.dataTest, control.dataQa]
    .filter(Boolean).join(' ');
  const zeroBased = /(?:experience|employment|work|job|position|role|education|academic|school|skill|certification|certificate)[a-z_-]{0,24}[_\[](\d{1,2})(?:[\]_-]|$)/i.exec(identifiers);
  if (zeroBased) {
    const index = Number(zeroBased[1]);
    return index < recordCount ? index : null;
  }
  const ordinal = /\b(?:experience|employment|work|job|position|role|education|academic|school|skill|certification|certificate)\s*(?:entry|record|#|no\.?|number)?\s*(\d{1,2})\b/i.exec(signal);
  if (ordinal) {
    const index = Number(ordinal[1]) - 1;
    return index >= 0 && index < recordCount ? index : null;
  }
  if (/\b(?:current|latest|most recent|present|first|1st)\b/i.test(signal)) return 0;
  if (/\b(?:second|2nd|previous|prior|former)\b/i.test(signal)) return recordCount > 1 ? 1 : null;
  if (/\b(?:third|3rd)\b/i.test(signal)) return recordCount > 2 ? 2 : null;

  const peers = controls.filter((candidate) => classifyConfirmedProfileField(candidate) === field);
  if (peers.length > 1 && peers.length <= recordCount) {
    const index = peers.indexOf(control);
    if (index >= 0) return index;
  }
  return 0;
}

function profileTextValue(value: string | undefined, control: BrowserFormField | null): string {
  const normalized = (value ?? '').replace(/\r\n?/g, '\n').trim();
  if (!normalized) return '';
  return control?.tagName.toLowerCase() === 'textarea' ? normalized : normalized.replace(/\n+/g, ', ');
}

export function profileCollectionValues(field: ConfirmedProfileField, profile: ExtractedResumeProfile): string[] {
  const value = field === 'skillsSummary' ? profile.skills : field === 'certificationsSummary' ? profile.certifications : '';
  return [...new Set(value.replace(/\r\n?/g, '\n').split(/\n|[,;|]/).map((item) => item.trim()).filter(Boolean))].slice(0, 100);
}

function profileDateOptionMatches(
  field: ConfirmedProfileField,
  answer: string,
  optionLabel: string,
  optionValue: string,
  control: BrowserFormField
): boolean {
  if (!['experienceStartDate', 'experienceEndDate', 'educationStartDate', 'educationEndDate', 'educationGraduationDate'].includes(field)) return false;
  const monthYear = parseProfileMonthYear(answer);
  if (!monthYear) return false;
  const signal = fieldSignal(control);
  const options = [optionLabel, optionValue].map(normalizeApplicationAnswerOption).filter(Boolean);
  const year = monthYear.slice(0, 4);
  const month = Number(monthYear.slice(5, 7));
  if (/\bmonth\b/.test(signal)) {
    const names = [
      ['january', 'jan'], ['february', 'feb'], ['march', 'mar'], ['april', 'apr'],
      ['may'], ['june', 'jun'], ['july', 'jul'], ['august', 'aug'],
      ['september', 'sep', 'sept'], ['october', 'oct'], ['november', 'nov'], ['december', 'dec']
    ][month - 1] ?? [];
    const aliases = [String(month), String(month).padStart(2, '0'), ...names]
      .map(normalizeApplicationAnswerOption);
    return options.some((option) => aliases.includes(option));
  }
  if (/\b(?:year|yyyy)\b/.test(signal)) return options.includes(year);
  return false;
}

export function confirmedProfileOptionMatches(
  field: ConfirmedProfileField,
  answer: string,
  optionLabel: string,
  optionValue: string,
  control?: BrowserFormField
): boolean {
  if (control && profileDateOptionMatches(field, answer, optionLabel, optionValue, control)) return true;
  const target = normalizeApplicationAnswerOption(answer);
  const options = [optionLabel, optionValue].map(normalizeApplicationAnswerOption).filter(Boolean);
  if (!target) return false;
  if (options.includes(target)) return true;
  if (field !== 'skillsSummary') return false;
  return skillEquivalentPhrases(answer).some((phrase) => options.includes(normalizeApplicationAnswerOption(phrase)));
}

function profileCollectionValueForControl(
  field: ConfirmedProfileField,
  control: BrowserFormField | null,
  profile: ExtractedResumeProfile,
  controls: readonly BrowserFormField[]
): string {
  const values = profileCollectionValues(field, profile);
  if (!values.length) return '';
  if (!control) return values.join('\n');
  if (control.tagName.toLowerCase() === 'textarea' || control.multiple) {
    return values.join(control.tagName.toLowerCase() === 'textarea' ? '\n' : ', ');
  }
  const signal = fieldSignal(control);
  const peers = controls.filter((candidate) => classifyConfirmedProfileField(candidate) === field);
  const indexed = /(?:skill|certification|certificate)[a-z_-]{0,24}[_\[]\d{1,2}(?:[\]_-]|$)/i.test(
    [control.name, control.id, control.dataAutomationId, control.dataTestId, control.dataTest, control.dataQa].filter(Boolean).join(' ')
  );
  const singular = field === 'skillsSummary'
    ? /\bskill\b/.test(signal) && !/\bskills\b/.test(signal)
    : /\bcertification\b|\bcertificate\b|\blicen[cs]e\b/.test(signal) &&
      !/\bcertifications\b|\bcertificates\b|\blicenses\b|\blicences\b/.test(signal);
  if (indexed || peers.length > 1 || singular) {
    const index = profileRecordIndex(field, control, controls, values.length);
    return index === null ? '' : values[index] ?? '';
  }
  return values.join(', ');
}

export function confirmedProfileFieldValueForControl(
  field: ConfirmedProfileField,
  control: BrowserFormField | null,
  profile: ExtractedResumeProfile,
  controls: readonly BrowserFormField[] = []
): string {
  const names = confirmedProfileNameParts(profile);
  const location = profileLocationParts(profile);
  const experiences = profileExperienceEntries(profile);
  const education = parseEducationProfileRecords(profile);
  switch (field) {
    case 'fullName': return profile.fullName.trim();
    case 'firstName': return names.firstName;
    case 'middleName': return names.middleName;
    case 'middleInitial': return names.middleInitial;
    case 'lastName': return names.lastName;
    case 'nameSuffix': return names.suffix;
    case 'email': return profile.email.trim();
    case 'phone': return profile.phone.trim();
    case 'phoneExtension': {
      const extension = parsePhoneExtension(profile.phone);
      return extension.length <= 10 ? extension : '';
    }
    case 'location': return profile.location.trim() || [location.city, location.state, location.postalCode].filter(Boolean).join(', ');
    case 'city': return location.city;
    case 'cityState': return location.city && location.state ? location.city + ', ' + location.state : '';
    case 'state': return location.state;
    case 'postalCode': return location.postalCode;
    case 'country': return profile.country?.trim() ?? '';
    case 'phoneCountry': return profile.phoneCountry?.trim() ?? '';
    case 'employer':
    case 'jobTitle':
    case 'experienceStartDate':
    case 'experienceEndDate':
    case 'experienceDescription': {
      const index = profileRecordIndex(field, control, controls, experiences.length);
      if (index === null) return '';
      const entry = experiences[index];
      if (!entry) return '';
      if (field === 'employer') return entry.organization?.trim() ?? '';
      if (field === 'jobTitle') return entry.title?.trim() ?? '';
      if (field === 'experienceStartDate') return entry.startDate?.trim() ?? '';
      if (field === 'experienceEndDate') return entry.endDate?.trim() ?? '';
      return buildStructuredResumeEntries(profile)
        .filter((item) => item.section === 'experience' && item.entryType === 'experience_bullet' && item.groupId === entry.groupId)
        .map((item) => item.value.replace(/^\s*[•●▪◦*-]\s*/, '').trim())
        .filter(Boolean).join('\n');
    }
    case 'educationInstitution':
    case 'educationDegree':
    case 'educationField':
    case 'educationStartDate':
    case 'educationEndDate':
    case 'educationGraduationDate':
    case 'educationGpa': {
      const index = field === 'educationDegree' && control &&
        /\b(?:highest|most advanced|highest level)\b/i.test(fieldSignal(control))
        ? highestEducationRecordIndex(education)
        : profileRecordIndex(field, control, controls, education.length);
      if (index === null) return '';
      const entry = education[index];
      if (!entry) return '';
      if (field === 'educationInstitution') return entry.institution;
      if (field === 'educationDegree') return entry.degree;
      if (field === 'educationField') return entry.field;
      if (field === 'educationStartDate') return entry.startDate;
      if (field === 'educationEndDate') return entry.endDate;
      if (field === 'educationGraduationDate') return entry.graduationDate || entry.endDate;
      return entry.gpa;
    }
    case 'profileSummary': return profileTextValue(profile.summary, control);
    case 'skillsSummary':
    case 'certificationsSummary': return profileCollectionValueForControl(field, control, profile, controls);
    case 'experienceSummary': return profileTextValue(profile.experience, control);
    case 'educationSummary': return profileTextValue(profile.education, control);
    case 'projectsSummary': return profileTextValue(profile.projects, control);
    case 'volunteerSummary': return profileTextValue(profile.volunteerExperience, control);
    case 'awardsSummary': return profileTextValue(profile.awards, control);
    case 'languagesSummary': return profileTextValue(profile.languages, control);
    case 'linkedinUrl': return profile.linkedinUrl?.trim() ?? '';
    case 'githubUrl': return profile.githubUrl?.trim() ?? '';
    case 'portfolioUrl': return profile.portfolioUrl?.trim() ?? '';
    case 'applicationSource': return profile.applicationSource?.trim() ?? '';
  }
  return '';
}

export function confirmedProfileFieldValue(
  field: ConfirmedProfileField,
  profile: ExtractedResumeProfile
): string {
  return confirmedProfileFieldValueForControl(field, null, profile);
}
export interface ConfirmedProfileControlIdentity extends BrowserFormField {
  dataTestId?: string;
  dataAutomationId?: string;
  dataTest?: string;
  dataQa?: string;
  dataFieldId?: string;
  visible?: boolean;
}

export function matchesConfirmedProfileControl(
  expected: ConfirmedProfileControlIdentity,
  candidate: ConfirmedProfileControlIdentity
): boolean {
  if (expected.tagName !== candidate.tagName || expected.type !== candidate.type ||
      (expected.role && expected.role !== candidate.role)) return false;
  if (expected.id && expected.id === candidate.id) return true;
  if (expected.name && expected.name === candidate.name &&
    (!expected.autocomplete || expected.autocomplete === candidate.autocomplete)) return true;
  if (expected.dataAutomationId && expected.dataAutomationId === candidate.dataAutomationId) return true;
  if (expected.dataTestId && expected.dataTestId === candidate.dataTestId) return true;
  if (expected.dataTest && expected.dataTest === candidate.dataTest) return true;
  if (expected.dataQa && expected.dataQa === candidate.dataQa) return true;
  if (expected.dataFieldId && expected.dataFieldId === candidate.dataFieldId) return true;
  if (expected.ariaLabelledBy && expected.ariaLabelledBy === candidate.ariaLabelledBy) return true;
  if (expected.autocomplete && !['off', 'on'].includes(expected.autocomplete) &&
    expected.autocomplete === candidate.autocomplete) return true;
  const normalize = (value: string | undefined) => (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const expectedLabels = [expected.label, expected.ariaLabel, expected.placeholder, expected.description].map(normalize).filter(Boolean);
  const candidateLabels = [candidate.label, candidate.ariaLabel, candidate.placeholder, candidate.description].map(normalize).filter(Boolean);
  return expectedLabels.some((label) => candidateLabels.includes(label));
}

export function resolveConfirmedProfileControlIndex(
  expected: ConfirmedProfileControlIdentity,
  candidates: readonly ConfirmedProfileControlIdentity[]
): number | null {
  const compatible = candidates.map((candidate, index) => ({ candidate, index }))
    .filter(({ candidate }) => candidate.visible !== false &&
      candidate.tagName === expected.tagName && candidate.type === expected.type &&
      (!expected.role || candidate.role === expected.role));
  const uniqueMatch = (matches: typeof compatible): number | null => matches.length === 1 ? matches[0]!.index : null;
  const identifiers: Array<((candidate: ConfirmedProfileControlIdentity) => boolean) | null> = [
    expected.id ? (candidate) => candidate.id === expected.id : null,
    expected.name ? (candidate) => candidate.name === expected.name &&
      (!expected.autocomplete || candidate.autocomplete === expected.autocomplete) : null,
    expected.autocomplete && !['off', 'on'].includes(expected.autocomplete)
      ? (candidate) => candidate.autocomplete === expected.autocomplete : null,
    expected.dataAutomationId ? (candidate) => candidate.dataAutomationId === expected.dataAutomationId : null,
    expected.dataTestId ? (candidate) => candidate.dataTestId === expected.dataTestId : null,
    expected.dataTest ? (candidate) => candidate.dataTest === expected.dataTest : null,
    expected.dataQa ? (candidate) => candidate.dataQa === expected.dataQa : null,
    expected.dataFieldId ? (candidate) => candidate.dataFieldId === expected.dataFieldId : null,
    expected.ariaLabelledBy ? (candidate) => candidate.ariaLabelledBy === expected.ariaLabelledBy : null
  ];
  for (const identifier of identifiers) {
    if (!identifier) continue;
    const index = uniqueMatch(compatible.filter(({ candidate }) => identifier(candidate)));
    if (index !== null) return index;
  }
  const normalize = (value: string | undefined) => (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const expectedLabels = [expected.label, expected.ariaLabel, expected.placeholder, expected.description].map(normalize).filter(Boolean);
  for (const label of expectedLabels) {
    const index = uniqueMatch(compatible.filter(({ candidate }) =>
      [candidate.label, candidate.ariaLabel, candidate.placeholder, candidate.description].some((value) => normalize(value) === label)
    ));
    if (index !== null) return index;
  }
  return null;
}
