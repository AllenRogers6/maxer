import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { normalizePublicHttpsUrl } from '../application-platforms.js';
import { parseInternationalProfilePhone, validateInternationalProfilePhone } from '../international-profile.js';
import { APPLICATION_PROFILE_FIELDS, resolveConfiguredProfileField, resolveConfiguredEmployerApplicationLandingUrl, type ApplicationProfileField } from '../application-adapter-config.js';
import { buildApplicationFormModel, classifyApplicationFormWidget, type ApplicationFormModel } from './application-form-model.js';
import { buildApplicationFillPlan, type ApplicationFillPlan } from './application-fill-plan.js';
import {
  getApplicationAdapterFieldSelector,
  getApplicationAdapterSubmissionSpec,
  getApplicationAdapterUploadSpec,
  isApplicationAdapterHost,
  isApplicationAdapterUploadFileAllowed,
  isApplicationAdapterUploadContentAllowed,
  resolveApplicationAdapterUrl,
  resolveApplicationAdapterUrlFromCandidates,
  resolveEmployerApplicationLandingUrl
} from '../application-adapters.js';
export { resolveEmployerApplicationLandingUrl } from '../application-adapters.js';
import { getBrowserDriver, type BrowserDriverAttention, type BrowserDriverSession, type BrowserLocator, type BrowserPage, type BrowserPageInspection, type BrowserProvider, type BrowserUploadNetworkDiagnostic } from './browser-driver.js';
import { createSubmissionPayloadSnapshot, type SubmissionPayloadSnapshot } from './application-submission-payload.js';
export type { BrowserProvider } from './browser-driver.js';
import { getDatabase } from './db/index.js';
import { buildStructuredResumeEntries } from './structured-resume.js';
import { skillEquivalentPhrases } from './resume-matching.js';
import { getSearchPreferences } from './jobs.js';
import { recordBrowserDebug } from './browser-debug.js';
import { getConnectedAccount } from './connected-accounts.js';
import { getConfirmedResumeProfile, getResumeDocument } from './resumes.js';
import { getResumeTailoring } from './resume-tailorings.js';
import { getCoverLetter } from './cover-letters.js';
import { getApplicationPreparationReview } from './application-preparation.js';
import { buildCoverLetterDocumentBlocks, buildResumeDocumentBlocks, renderDocumentPdf } from './document-rendering.js';
import {
  listApplicationAnswerDrafts,
  getApplicationAdapterMappingConfig,
  stableApplicationAnswerQuestionKey,
  pauseApplicationSessionsForInterruption,
  pauseApplicationSessionsForVerification,
  requireApplicationCapability,
  resumeApplicationSessionsAfterVerification
} from './application-automation.js';
import { isVaultUnlocked, registerVaultLockHandler, requireRecentVaultAuthentication } from './vault.js';
import type { ExtractedResumeProfile } from './resume-parsing.js';
import { getReusableApplicationQuestionKey, isEmployerScopedApplicationQuestion } from './application-question-intents.js';
import {
  buildBrowserFieldIdentitySignals,
  scoreBrowserFieldIdentitySignals,
  createBrowserFieldEvidenceRecord,
  mayWriteBrowserField,
  type BrowserFieldEvidenceRecord,
  type BrowserFieldMappingRule
} from './application-field-evidence.js';

export type BrowserVerificationKind = BrowserDriverAttention['kind'] | 'captcha' | 'mfa' | 'access_denied' | 'rate_limit' | 'session_interrupted';

export interface BrowserVerificationAttention {
  kind: BrowserVerificationKind;
  message: string;
  detectedAt: string;
}

export interface BrowserAssistanceSession {
  id: string;
  applicationId: string;
  accountId: string | null;
  provider: BrowserProvider;
  employerName: string;
  title: string;
  host: string;
  startedAt: string;
  status: 'running' | 'paused' | 'interrupted' | 'stopped';
  attention: BrowserVerificationAttention | null;
  recovered?: boolean;
  headless: boolean;
}

interface BrowserTarget extends Omit<BrowserAssistanceSession, 'accountId' | 'status' | 'attention' | 'recovered' | 'headless'> {
  url: string;
}

interface VerifiedEmployerAttachment {
  controlIdentity: string;
  label: string;
  files: Array<{ name: string; sizeBytes: number; contentType: string }>;
}

interface ActiveBrowserSession {
  details: BrowserAssistanceSession;
  driverSession: BrowserDriverSession;
  page: BrowserPage;
  monitor: NodeJS.Timeout | null;
  leaseHeartbeat: NodeJS.Timeout | null;
  evidenceLedger: BrowserFieldEvidenceRecord[];
  verifiedAttachments: VerifiedEmployerAttachment[];
  submissionPayloadKey: string;
  submissionPayloadSnapshot: SubmissionPayloadSnapshot | null;
  questionCache: { pageUrl: string; selector: string; mutationVersion: string; questions: BrowserApplicationQuestion[] } | null;
  formModelSnapshot?: ApplicationFormModel | null;
  fillPlanSnapshot?: ApplicationFillPlan | null;
}

interface BrowserHandoffField {
  index: number;
  tagName: string;
  type: string;
  id: string;
  name: string;
  autocomplete: string;
  label: string;
  value: string;
}

interface BrowserHandoffState {
  url: string;
  scrollX: number;
  scrollY: number;
  fields: BrowserHandoffField[];
}

const MAX_BROWSER_HANDOFF_FIELDS = 150;
const MAX_BROWSER_HANDOFF_BYTES = 256 * 1024;
const MAX_BROWSER_HANDOFF_FIELD_LENGTH = 8192;
const MAX_EMPLOYER_UPLOAD_FILE_BYTES = 10 * 1024 * 1024;
const MAX_EMPLOYER_UPLOAD_TOTAL_BYTES = 30 * 1024 * 1024;
const MAX_GREENHOUSE_UPLOAD_FILE_BYTES = 100 * 1000 * 1000;
const MAX_GREENHOUSE_UPLOAD_TOTAL_BYTES = 100 * 1000 * 1000;
const BROWSER_SESSION_LEASE_MS = 45_000;
const BROWSER_SESSION_HEARTBEAT_MS = 10_000;

export type BrowserAssistanceErrorCode = 'BROWSER_ASSISTANCE_FAILED' | 'VAULT_REAUTH_REQUIRED' | 'UPLOAD_CONTROLS_MISSING' | 'AUTO_APPLY_CANCELLED';

export class BrowserAssistanceError extends Error {
  constructor(message: string, readonly status: number, readonly code: BrowserAssistanceErrorCode = 'BROWSER_ASSISTANCE_FAILED') {
    super(message);
    this.name = 'BrowserAssistanceError';
  }
}

export class BrowserSubmissionPayloadRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BrowserSubmissionPayloadRejectedError';
  }
}

const AUXILIARY_HOSTS = new Set([
  'www.google.com',
  'www.gstatic.com',
  'www.recaptcha.net',
  'recaptcha.net',
  'www.hcaptcha.com',
  'hcaptcha.com'
]);
const GREENHOUSE_GEOCODING_HOST = 'api-geocode-earth-proxy.greenhouse.io';


export type ConfirmedProfileField =
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'middleInitial'
  | 'lastName'
  | 'nameSuffix'
  | 'email'
  | 'phone'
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

export function isCurrentEmploymentCheckbox(field: BrowserFormField): boolean {
  if (field.tagName.toLowerCase() !== 'input' || field.type.toLowerCase() !== 'checkbox') return false;
  const signal = fieldSignal(field);
  return /\b(?:i currently work here|i am currently employed|i'm currently employed|currently employed|currently working here|this is my current (?:job|position|role)|current (?:job|position|role) at this employer)\b/i.test(signal) &&
    !SENSITIVE_FIELD_SIGNAL.test(signal);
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
  const explicitNameSuffix = autocomplete.includes('honorific-suffix') ||
    /\b(?:name|last name|family name)\s+suffix\b|\bsuffix\s+(?:of|for)\s+(?:your )?name\b/.test(signal);
  if (explicitNameSuffix && !SENSITIVE_FIELD_SIGNAL.test(signal)) return 'nameSuffix';
  if (autocomplete.includes('honorific-prefix') ||
      /^(?:prefix|salutation|honorific)$/.test(signal) ||
      /\b(?:name|salutation|honorific)\s+prefix\b|\bprefix\s+(?:of|for)\s+(?:your )?name\b/.test(signal)) return null;
  const textControl = tagName === 'textarea' || type === 'textarea';
  const multipleControl = field.multiple === true;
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
  const explicitLegalNameField = /\b(?:legal|government)\s+name\b|\b(legal|government)\b.*\b(first|given|last|family|full)\s+name\b|\b(first|given|last|family|full)\s+name\b.*\b(legal|government)\b/.test(signal);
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

  const phoneCountry = !phoneCountryCode && ((field.role?.toLowerCase() === 'combobox' &&
    field.groupLabel?.trim().toLowerCase() === 'phone' && /\bcountry\b/.test(signal)) ||
    /\bphone country\b/.test(signal));
  const currentResidenceCountry = autocomplete.includes('country-name') ||
    /^(?:country|country name|current country|country of residence|residence country)$/.test(signal) ||
    /\bcountry\b.*\b(currently reside|current residence|residence)\b/.test(signal);
  const futureWorkCountry = /\b(anticipate|expect|plan|intend|working|work|role|locations?)\b/.test(signal) &&
    /\bcountr(?:y|ies)\b/.test(signal);
  const currentResidenceLocation = /\b(?:current|home|residential|residence)\s+(?:city|town|state|province|zip(?: code)?|postal code|location|address)\b|\bwhere (?:do|are) you (?:currently )?(?:live|reside|based)\b|\bcurrently (?:live|reside|based)\b/.test(signal);
  const targetWorkLocation = /\b(?:work|working|employment|job|role|position|office|target|preferred|intended|anticipated|prospective)\s+(?:city|town|state|province|zip(?: code)?|postal code|location|address)\b|\b(?:city|town|state|province|zip(?: code)?|postal code|location|address)\b.{0,80}\b(?:intend|plan|anticipate|expect|work|working|employment|role|job|position|office|commute|for this job|for this role)\b|\b(?:intend|plan|anticipate|expect)\b.{0,80}\b(?:work|working|employment|role|job|position|office)\b.{0,80}\b(?:city|town|state|province|zip|postal|location|address)\b/.test(signal);
  if (targetWorkLocation && !currentResidenceLocation) return null;
  const countryField = (currentResidenceCountry || phoneCountry) && !futureWorkCountry;
  const referralField = /(where|how) did you hear (about|of)|application referral source|source of application/.test(signal);
  const selectLabelSignal = [field.groupLabel, field.label, field.ariaLabel, field.placeholder]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const selectHasLocationMetadata = autocomplete.some((token) =>
    ['address-level1', 'address-level2', 'postal-code'].includes(token)
  ) || /\b(city|town|state|province|zip|postal code)\b/.test(selectLabelSignal);

  if (countryField) return 'country';
  if (autocomplete.includes('email') || type === 'email' || /\b(email|e mail)\b/.test(signal)) return 'email';
  if (phoneField) return 'phone';
  if (autocomplete.includes('given-name') || /\b(first|given)\s+name\b|\bforename\b/.test(signal)) return 'firstName';
  if (autocomplete.includes('additional-name') || /\bmiddle\s+name\b/.test(signal)) return 'middleName';
  if (/\bmiddle\s+initial\b/.test(signal)) return 'middleInitial';
  if (autocomplete.includes('family-name') || /\b(last\s+name|family\s+name|surname)\b/.test(signal)) return 'lastName';
  if (autocomplete.includes('name') || /\b(full name|legal name|applicant name|candidate name|your full name|your legal name|name as it appears)\b/.test(signal)) return 'fullName';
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
    if (textControl && /\b(?:work|employment|professional|career)\b/.test(signal)) return 'experienceSummary';
  }

  const explicitSummaryRequest = /\b(?:list|summari[sz]e)\b/.test(signal);
  const behavioralStrengthPrompt = /\bstrengths?\b.{0,50}\bweakness(?:es)?\b|\bweakness(?:es)?\b.{0,50}\bstrengths?\b/.test(signal);
  const experienceNarrativeContext =
    /\b(?:work|employment|professional|career|previous|prior|past)\b.{0,80}\b(?:experience|history|background|roles?|positions?|responsibilities|duties)\b|\b(?:experience|history|roles?|positions?|responsibilities|duties)\b.{0,80}\b(?:work|employment|professional|career|previous|prior|past)\b/.test(signal);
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
  if (textControl && /\b(?:professional|career|profile)\s+(?:summary|profile|bio|overview)\b|\bprofessional overview\b|\bcareer overview\b|\bdescribe your professional background\b|\b(?:brief|short) (?:professional )?(?:bio|introduction)\b|\bbrief introduction of yourself\b/.test(signal)) return 'profileSummary';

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

function profileLocationParts(profile: ExtractedResumeProfile): { city: string; state: string; postalCode: string } {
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
  if (matchedParticle) {
    surnameStart = tokens.length - matchedParticle.split(' ').length - 1;
  } else if (tokens.length > 2 &&
      /^(?:de|del|da|das|dos|do|di|du|van|von|la|le|bin|al|st|ter)$/i.test(tokens.at(-2)!)) {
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
  return parseConfirmedProfileName(profile.fullName);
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

function profileCollectionValues(field: ConfirmedProfileField, profile: ExtractedResumeProfile): string[] {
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
    case 'location': return profile.location.trim();
    case 'city': return location.city;
    case 'cityState': return location.city && location.state ? location.city + ', ' + location.state : '';
    case 'state': return location.state;
    case 'postalCode': return location.postalCode;
    case 'country': return profile.country?.trim() ?? '';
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

const BROWSER_PROCESS_INSTANCE_ID = randomUUID();
let activeSession: ActiveBrowserSession | null = null;
let startingSession: Promise<BrowserAssistanceSession> | null = null;
let recoveryInitialized = false;

function initializeBrowserSessionRecovery(): void {
  if (recoveryInitialized) return;
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const interrupted = client.transaction(() => {
    const expired = client.prepare(
      "SELECT application_id AS applicationId FROM browser_assistance_sessions WHERE state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?)"
    ).all(timestamp) as Array<{ applicationId: string }>;
    client.prepare(
      "UPDATE browser_assistance_sessions SET state = 'interrupted', instance_id = NULL, attention_type = COALESCE(attention_type, 'session_interrupted'), attention_message = COALESCE(attention_message, 'The previous browser process ended unexpectedly. Start the assisted browser to restore its last encrypted profile checkpoint, then review the employer page manually.'), interrupted_at = ?, heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?)"
    ).run(timestamp, timestamp, timestamp, timestamp, timestamp);
    return expired;
  }).immediate();
  recoveryInitialized = true;
  for (const applicationId of new Set(interrupted.map((item) => item.applicationId))) {
    pauseApplicationSessionsForInterruption(applicationId, 'The previous browser process ended unexpectedly. Reopen the browser to restore its last encrypted checkpoint, inspect the live employer page, and continue this application.');
  }
}

function claimBrowserSessionLease(details: BrowserAssistanceSession): boolean {
  const client = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const leaseExpiresAt = new Date(Date.now() + BROWSER_SESSION_LEASE_MS).toISOString();
  return client.transaction(() => {
    const active = client.prepare(
      "SELECT id FROM browser_assistance_sessions WHERE application_id = ? AND state IN ('running','paused') AND lease_expires_at > ? ORDER BY updated_at DESC LIMIT 1"
    ).get(details.applicationId, timestamp) as { id: string } | undefined;
    if (active) {
      throw new BrowserAssistanceError('Another Maxer process currently owns this employer browser session. Close it there or wait for its lease to expire before reopening it.', 409);
    }
    const prior = client.prepare(
      "SELECT id FROM browser_assistance_sessions WHERE application_id = ? AND (state = 'interrupted' OR (state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?))) ORDER BY updated_at DESC LIMIT 1"
    ).get(details.applicationId, timestamp) as { id: string } | undefined;
    if (prior) {
      const changed = client.prepare(
        "UPDATE browser_assistance_sessions SET account_id = ?, provider = ?, state = 'running', headless = ?, attention_type = NULL, attention_message = NULL, started_at = ?, interrupted_at = NULL, instance_id = ?, heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE id = ? AND (state = 'interrupted' OR (state IN ('running','paused') AND (lease_expires_at IS NULL OR lease_expires_at <= ?)))"
      ).run(
        details.accountId, details.provider, details.headless ? 1 : 0, details.startedAt,
        BROWSER_PROCESS_INSTANCE_ID, timestamp, leaseExpiresAt, timestamp, prior.id, timestamp
      ).changes;
      if (changed !== 1) throw new BrowserAssistanceError('The previous browser session was claimed by another Maxer process. Refresh its status before continuing.', 409);
      details.id = prior.id;
      return true;
    }
    client.prepare(
      'INSERT INTO browser_assistance_sessions (id, application_id, account_id, provider, state, headless, attention_type, attention_message, started_at, interrupted_at, instance_id, heartbeat_at, lease_expires_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, NULL, ?, ?, ?, ?)'
    ).run(
      details.id, details.applicationId, details.accountId, details.provider, 'running', details.headless ? 1 : 0,
      details.startedAt, BROWSER_PROCESS_INSTANCE_ID, timestamp, leaseExpiresAt, timestamp
    );
    return false;
  }).immediate();
}

function persistBrowserSession(details: BrowserAssistanceSession): boolean {
  const timestamp = new Date().toISOString();
  const active = details.status === 'running' || details.status === 'paused';
  const leaseExpiresAt = active
    ? new Date(Date.now() + BROWSER_SESSION_LEASE_MS).toISOString()
    : timestamp;
  const result = getDatabase().sqlite.prepare(
    'INSERT INTO browser_assistance_sessions (id, application_id, account_id, provider, state, headless, attention_type, attention_message, started_at, interrupted_at, instance_id, heartbeat_at, lease_expires_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET account_id = excluded.account_id, provider = excluded.provider, state = excluded.state, headless = excluded.headless, attention_type = excluded.attention_type, attention_message = excluded.attention_message, started_at = excluded.started_at, interrupted_at = excluded.interrupted_at, heartbeat_at = excluded.heartbeat_at, lease_expires_at = excluded.lease_expires_at, updated_at = excluded.updated_at WHERE browser_assistance_sessions.instance_id = excluded.instance_id'
  ).run(
    details.id, details.applicationId, details.accountId, details.provider, details.status, details.headless ? 1 : 0,
    details.attention?.kind ?? null, details.attention?.message ?? null, details.startedAt,
    details.status === 'interrupted' ? timestamp : null, BROWSER_PROCESS_INSTANCE_ID, timestamp, leaseExpiresAt, timestamp
  );
  return result.changes === 1;
}

function refreshBrowserSessionLease(session: ActiveBrowserSession): boolean {
  const timestamp = new Date().toISOString();
  const leaseExpiresAt = new Date(Date.now() + BROWSER_SESSION_LEASE_MS).toISOString();
  const changed = getDatabase().sqlite.prepare(
    "UPDATE browser_assistance_sessions SET heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE id = ? AND instance_id = ? AND state IN ('running','paused') AND lease_expires_at > ?"
  ).run(timestamp, leaseExpiresAt, timestamp, session.details.id, BROWSER_PROCESS_INSTANCE_ID, timestamp).changes;
  return changed === 1;
}

async function handleLostBrowserSessionLease(session: ActiveBrowserSession): Promise<void> {
  if (activeSession !== session) return;
  activeSession = null;
  if (session.monitor) clearInterval(session.monitor);
  if (session.leaseHeartbeat) clearInterval(session.leaseHeartbeat);
  session.monitor = null;
  session.leaseHeartbeat = null;
  const timestamp = new Date().toISOString();
  const message = 'The employer browser session lease expired or changed owners. This browser was closed to prevent two processes from acting on the same application.';
  session.details.status = 'interrupted';
  session.details.attention = {
    kind: 'session_interrupted',
    message,
    detectedAt: timestamp
  };
  await session.driverSession.close().catch(() => undefined);
  const changed = getDatabase().sqlite.prepare(
    "UPDATE browser_assistance_sessions SET state = 'interrupted', attention_type = 'session_interrupted', attention_message = ?, interrupted_at = ?, heartbeat_at = ?, lease_expires_at = ?, updated_at = ? WHERE id = ? AND instance_id = ? AND state IN ('running','paused')"
  ).run(message, timestamp, timestamp, timestamp, timestamp, session.details.id, BROWSER_PROCESS_INSTANCE_ID).changes;
  if (changed) pauseApplicationSessionsForInterruption(session.details.applicationId, message);
}

function persistedBrowserSession(applicationId: string, target: BrowserTarget | null = getBrowserTarget(applicationId)): BrowserAssistanceSession | null {
  initializeBrowserSessionRecovery();
  const row = getDatabase().sqlite.prepare(
    'SELECT b.id, b.application_id AS applicationId, b.account_id AS accountId, b.provider, b.state, b.headless, b.attention_type AS attentionType, b.attention_message AS attentionMessage, b.started_at AS startedAt, j.employer_name AS employerName, j.title FROM browser_assistance_sessions b JOIN applications a ON a.id = b.application_id JOIN job_postings j ON j.id = a.job_posting_id WHERE b.application_id = ? ORDER BY b.updated_at DESC LIMIT 1'
  ).get(applicationId) as {
    id: string; applicationId: string; accountId: string | null; provider: BrowserProvider; state: BrowserAssistanceSession['status']; headless: number;
    attentionType: BrowserVerificationKind | null; attentionMessage: string | null; startedAt: string;
    employerName: string; title: string;
  } | undefined;
  if (!row) return null;
  const host = target?.host ?? '';
  return {
    id: row.id, applicationId: row.applicationId, accountId: row.accountId, provider: row.provider,
    employerName: row.employerName, title: row.title, host, startedAt: row.startedAt,
    status: row.state,
    headless: Boolean(row.headless),
    attention: row.attentionType && row.attentionMessage
      ? { kind: row.attentionType, message: row.attentionMessage, detectedAt: row.startedAt }
      : null
  };
}

export function detectBrowserVerification(inspection: BrowserPageInspection): BrowserVerificationAttention | null {
  const signals = inspection.verificationSignals;
  const detectedAt = new Date().toISOString();
  if (inspection.httpStatus === 429) {
    return { kind: 'rate_limit', message: 'The employer is rate-limiting this session. Follow the employer’s instructions and wait before continuing. Maxer has paused browser assistance and will not retry or bypass the restriction.', detectedAt };
  }
  if (signals?.captchaChallengeVisible) {
    return { kind: 'captcha', message: 'Complete the CAPTCHA or human verification in the visible employer browser. Do not bypass it. Then select “Resume after verification”; Maxer will check that the challenge is gone first.', detectedAt };
  }
  if (signals?.otpInputVisible) {
    return { kind: 'mfa', message: 'Complete the employer’s MFA or identity verification in the visible browser. Then select “Resume after verification”; Maxer will check that the challenge is gone first.', detectedAt };
  }
  if ([401, 403].includes(inspection.httpStatus ?? 0)) {
    return { kind: 'access_denied', message: 'The employer has denied access to this page. Follow the employer’s instructions or contact the employer. Maxer has paused browser assistance and will not retry or bypass the restriction.', detectedAt };
  }
  return null;
}

export type BrowserPageKind =
  | 'job_posting'
  | 'application_form'
  | 'login'
  | 'account_creation'
  | 'verification'
  | 'confirmation'
  | 'closed_posting'
  | 'session_expired'
  | 'already_applied'
  | 'email_verification'
  | 'error'
  | 'unknown';

export interface BrowserPageControlSignal {
  type: string;
  formSignal: string;
  label: string;
}

function hasBrowserApplicationForm(controls: readonly BrowserPageControlSignal[]): boolean {
  return controls.some((control) => control.type === 'file') ||
    controls.some((control) => /\b(application|candidate|job application)\b/i.test(control.formSignal)) ||
    controls.filter((control) =>
      /\b(first name|last name|given name|family name|email|phone|resume|cover letter|work authorization|years of experience)\b/i.test(control.label)
    ).length >= 2;
}

async function getBrowserPageControlSignals(page: BrowserPage, provider: BrowserProvider): Promise<BrowserPageControlSignal[]> {
  const selector = await resolveApplicationFormFieldSelector(page, provider);
  return page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : control.tagName.toLowerCase();
      const style = getComputedStyle(control);
      if (control.disabled || control.getClientRects().length === 0 || style.visibility === 'hidden' ||
          style.display === 'none' || control.getAttribute('aria-hidden') === 'true' ||
          control.closest('[aria-hidden="true"]') ||
          (control instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image'].includes(type))) return [];
      const form = control.closest('form');
      const applicationContainer = control.closest(
        '[data-automation-id*="application"], [data-testid*="application"], [data-test*="application"], [class*="application"], main, [role="main"]'
      );
      const formSignal = [
        form?.id, form?.getAttribute('name'), form?.className, form?.getAttribute('action'),
        applicationContainer?.id, applicationContainer?.getAttribute('data-automation-id'),
        applicationContainer?.getAttribute('data-testid'), applicationContainer?.getAttribute('class')
      ].filter(Boolean).join(' ');
      const metadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      const label = metadata?.label || [
        ...Array.from(control.labels ?? []).map((item) => item.textContent ?? ''),
        control.getAttribute('aria-label') ?? '',
        control.getAttribute('placeholder') ?? '',
        control.getAttribute('name') ?? '',
        control.id
      ].join(' ').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
      return [{ type, formSignal, label }];
    })
  );
}

export function classifyBrowserPageKind(
  inspection: BrowserPageInspection,
  controls: readonly BrowserPageControlSignal[]
): BrowserPageKind {
  const pageUrl = inspection.url.toLowerCase();
  const content = (inspection.title + ' ' + inspection.text).slice(0, 10_000);
  if (/verify (?:your )?email|email verification|confirm (?:your )?email address|check your email to (?:verify|continue)|enter the (?:verification )?code (?:we )?sent to your email|check your inbox to verify/i.test(content)) return 'email_verification';
  if (/you (?:have already|already) applied|application already submitted|already submitted an application|you previously applied|application on file|already applied for this (?:job|role|position)/i.test(content)) return 'already_applied';
  if (/session (?:has )?expired|your session has expired|please sign in again|sign in to continue|log in to continue|authentication required/i.test(content) || /(?:session-expired|session_timeout|reauthenticate)/i.test(pageUrl)) return 'session_expired';
  if (detectBrowserVerification(inspection)) return 'verification';
  const hasFileInput = controls.some((control) => control.type === 'file');
  const passwordFields = controls.filter((control) => control.type === 'password').length;
  const hasProfileControls = controls.filter((control) =>
    /\b(first name|last name|given name|family name|email|phone|resume|cover letter|work authorization|years of experience)\b/i.test(control.label)
  ).length;
  if (!hasFileInput && passwordFields >= 2) return 'account_creation';
  if (!hasFileInput && passwordFields === 1 && hasProfileControls < 2) return 'login';
  const hasApplicationForm = hasBrowserApplicationForm(controls);
  if ([404, 410].includes(inspection.httpStatus ?? 0) ||
      (!hasApplicationForm && /no longer accepting applications|position has been filled|job posting (?:is )?closed|applications are no longer being accepted|position (?:is )?no longer available|job (?:is )?no longer available|this role has been filled|applications for (?:this|the) (?:position|role) have closed|vacancy is no longer open|no longer taking applications/i.test(content))) {
    return 'closed_posting';
  }
  if ((inspection.httpStatus ?? 0) >= 500) return 'error';
  if (!hasApplicationForm &&
      (/(?:confirmation|thank-you|application-received|submission-success)/i.test(pageUrl) ||
       /thank you for applying|application (?:has been )?submitted|successfully submitted|we received your application|application received|your application was received/i.test(content))) {
    return 'confirmation';
  }
  if (hasApplicationForm) return 'application_form';
  return controls.length ? 'job_posting' : 'unknown';
}

async function markBrowserSessionInterrupted(session: ActiveBrowserSession): Promise<void> {
  if (session.monitor) clearInterval(session.monitor);
  if (session.leaseHeartbeat) clearInterval(session.leaseHeartbeat);
  session.monitor = null;
  session.leaseHeartbeat = null;
  if (activeSession === session) activeSession = null;
  session.details.status = 'interrupted';
  session.details.attention = {
    kind: 'session_interrupted',
    message: 'The browser process stopped unexpectedly. Start the assisted browser to restore the last encrypted profile checkpoint. Review the employer page manually; unsaved form changes may not be recoverable.',
    detectedAt: new Date().toISOString()
  };
  const persisted = persistBrowserSession(session.details);
  if (persisted) pauseApplicationSessionsForInterruption(session.details.applicationId, session.details.attention.message);
}

async function inspectActiveBrowserSession(session: ActiveBrowserSession): Promise<void> {
  if (activeSession !== session) return;
  if (!refreshBrowserSessionLease(session)) {
    await handleLostBrowserSessionLease(session);
    return;
  }
  if (!(await session.driverSession.isConnected().catch(() => false))) {
    await markBrowserSessionInterrupted(session);
    return;
  }
  let inspection: BrowserPageInspection;
  try { inspection = await session.page.inspect(); }
  catch {
    if (!(await session.driverSession.isConnected().catch(() => false))) await markBrowserSessionInterrupted(session);
    return;
  }
  const attention = detectBrowserVerification(inspection);
  if (!attention) return;
  if (session.details.attention?.kind === attention.kind && session.details.status === 'paused') return;
  session.details.attention = attention;
  session.details.status = 'paused';
  await session.driverSession.pause().catch(() => undefined);
  persistBrowserSession(session.details);
  pauseApplicationSessionsForVerification(session.details.applicationId, attention.message);
}

async function requireRunningBrowserSession(session: ActiveBrowserSession): Promise<void> {
  await inspectActiveBrowserSession(session);
  if (session.details.status === 'interrupted') {
    throw new BrowserAssistanceError(session.details.attention?.message ?? 'The browser session was interrupted. Reopen it to restore the last encrypted profile checkpoint.', 503);
  }
  if (session.details.attention) throw new BrowserAssistanceError(session.details.attention.message, 423);
  if (session.details.status === 'paused' || await session.driverSession.isPaused()) {
    throw new BrowserAssistanceError('Browser assistance is paused. Resume it from Applications after reviewing the visible employer page.', 423);
  }
}

async function monitorBrowserSession(session: ActiveBrowserSession): Promise<void> {
  await inspectActiveBrowserSession(session);
}

registerVaultLockHandler(async () => {
  const current = activeSession;
  if (!current?.details.accountId) return;
  try { await stopApplicationBrowserAssistance(current.details.applicationId); }
  catch { /* Driver cleanup still runs; vault lock remains mandatory. */ }
});


export function resolveSupportedApplicationUrl(
  value: string | null | undefined,
  sourceKind: string | null = null
): { provider: BrowserProvider; url: string; host: string } | null {
  const resolved = resolveApplicationAdapterUrl(value);
  if (!resolved || (sourceKind !== null && sourceKind !== resolved.adapter.id)) return null;
  return { provider: resolved.adapter.id, url: resolved.url, host: resolved.host };
}

export function resolveSupportedApplicationUrlFromCandidates(
  values: readonly (string | null | undefined)[],
  customCandidates: readonly (string | null | undefined)[] = values
): { provider: BrowserProvider; url: string; host: string } | null {
  const resolved = resolveApplicationAdapterUrlFromCandidates(values, false) ??
    resolveApplicationAdapterUrlFromCandidates(customCandidates);
  return resolved
    ? { provider: resolved.adapter.id, url: resolved.url, host: resolved.host }
    : null;
}

export function isPermittedBrowserRequestUrl(value: string, provider: BrowserProvider, expectedHost?: string): boolean {
  let url: URL;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  const hostname = url.hostname.toLowerCase();
  if (AUXILIARY_HOSTS.has(hostname) || (provider === 'greenhouse' && hostname === GREENHOUSE_GEOCODING_HOST)) return true;
  if (provider === 'custom') return Boolean(expectedHost && hostname === expectedHost.toLowerCase() && isApplicationAdapterHost(hostname, 'custom'));
  if (expectedHost && hostname !== expectedHost.toLowerCase()) return false;
  return isApplicationAdapterHost(hostname, provider);
}


function getBrowserTarget(applicationId: string): BrowserTarget | null {
  const client = getDatabase().sqlite;
  const row = client.prepare(
    'SELECT a.id AS applicationId, a.job_posting_id AS jobId, a.browser_application_url AS browserApplicationUrl, ' +
    'j.title, j.employer_name AS employerName, j.manual_url AS manualUrl ' +
    'FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id = ?'
  ).get(applicationId) as {
    applicationId: string;
    jobId: string;
    browserApplicationUrl: string | null;
    title: string;
    employerName: string;
    manualUrl: string | null;
  } | undefined;

  if (!row) return null;
  const sourceRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM job_source_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const customFeedRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM custom_feed_job_records WHERE job_posting_id = ? ORDER BY retrieved_at DESC, id DESC'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const federatedRecords = client.prepare(
    'SELECT apply_url AS applyUrl, source_url AS sourceUrl FROM federated_job_records WHERE job_posting_id = ? ORDER BY last_synced_at DESC, origin_node_id, remote_job_id'
  ).all(row.jobId) as Array<{ applyUrl: string | null; sourceUrl: string | null }>;
  const applyCandidates = [
    row.browserApplicationUrl,
    ...sourceRecords.map((record) => record.applyUrl),
    ...customFeedRecords.map((record) => record.applyUrl),
    ...federatedRecords.map((record) => record.applyUrl)
  ];
  const resolved = resolveSupportedApplicationUrlFromCandidates([
    ...applyCandidates,
    ...sourceRecords.map((record) => record.sourceUrl),
    ...customFeedRecords.map((record) => record.sourceUrl),
    ...federatedRecords.map((record) => record.sourceUrl),
    row.manualUrl
  ], [...applyCandidates, row.manualUrl]);
  if (!resolved) return null;
  const employerLandingUrl = resolveEmployerApplicationLandingUrl(resolved.url);
  const routed = employerLandingUrl ? resolveSupportedApplicationUrl(employerLandingUrl) : null;
  const target = routed ?? resolved;

  return {
    id: '',
    applicationId: row.applicationId,
    provider: target.provider,
    employerName: row.employerName,
    title: row.title,
    host: target.host,
    startedAt: '',
    url: target.url
  };
}
export function getApplicationBrowserAssistanceState(applicationId: string): {
  supported: boolean;
  session: BrowserAssistanceSession | null;
  url: string | null;
  provider: BrowserProvider | null;
} {
  const target = getBrowserTarget(applicationId);
  const session = activeSession?.details.applicationId === applicationId ? activeSession.details : persistedBrowserSession(applicationId, target);
  return { supported: target !== null, session, url: target?.url ?? null, provider: target?.provider ?? session?.provider ?? null };
}

export async function hasLiveApplicationBrowserAssistanceSession(applicationId: string): Promise<boolean> {
  const current = activeSession;
  if (!current || current.details.applicationId !== applicationId) return false;
  const connected = await current.driverSession.isConnected().catch(() => false);
  const pageOpen = connected && !(await current.page.isClosed().catch(() => true));
  if (pageOpen) return true;
  await markBrowserSessionInterrupted(current);
  return false;
}

export function setApplicationBrowserAssistanceUrl(applicationId: string, value: string): string {
  const normalized = normalizePublicHttpsUrl(value);
  if (!normalized) {
    throw new BrowserAssistanceError('Enter a public HTTPS application-page URL. Local, private, and non-HTTPS destinations are not allowed.', 400);
  }
  const resolved = resolveSupportedApplicationUrl(normalized, null);
  const savedUrl = resolved?.url ?? normalized;
  const result = getDatabase().sqlite.prepare(
    'UPDATE applications SET browser_application_url = ?, updated_at = ? WHERE id = ?'
  ).run(savedUrl, new Date().toISOString(), applicationId);
  if (result.changes === 0) throw new BrowserAssistanceError('Application was not found.', 404);
  return savedUrl;
}

async function captureBrowserHandoffState(session: ActiveBrowserSession): Promise<BrowserHandoffState> {
  const url = await session.page.url();
  if (!isPermittedBrowserRequestUrl(url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The active employer page is outside the permitted host; its page state cannot be transferred.', 403);
  }
  const scroll = await session.page.locator('body').evaluate((element) => {
    const view = element.ownerDocument.defaultView;
    return {
      x: Math.max(0, Math.min(200_000, Math.round(view?.scrollX ?? 0))),
      y: Math.max(0, Math.min(200_000, Math.round(view?.scrollY ?? 0)))
    };
  });
  const controls = await session.page.locator('input, textarea, select').evaluateAll((elements) =>
    elements.slice(0, 150).flatMap((element, index) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      const autocomplete = control.getAttribute('autocomplete') ?? '';
      const label = Array.from(control.labels ?? []).map((item) => item.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      const name = control.getAttribute('name') ?? '';
      const identity = [control.id, name, autocomplete, label, control.getAttribute('aria-label') ?? '', control.getAttribute('placeholder') ?? '']
        .join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[._\[\]-]+/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
      const autocompleteTokens = autocomplete.toLowerCase().split(/\s+/);
      const excluded = /\b(work authorization|authorized to work|eligible to work|eligibility|work permit|sponsorship|visa|citizenship|immigration|race|ethnicity|gender|sex|pronoun|disability|veteran|military|date of birth|birth date|age|social security|ssn|criminal|background check|salary|compensation|desired pay|pay expectation|notice period|emergency|reference|current employer|previous employer|employer|company|organization|school|password|resume|cover letter|upload|legal|attestation|consent|privacy|demographic|accommodation|screening|question|preferred|desired|relocation|commute|work email|business email|employer email|work phone|office phone|alternate email|secondary email|alternate phone|secondary phone|street address|work location|manager|supervisor|recruiter|hiring manager|credit card|cc name|billing name|shipping name)\b/i.test(identity);
      const emailField = type === 'email' || autocompleteTokens.includes('email') || /\b(e mail|email)\b/i.test(identity);
      const phoneField = type === 'tel' || autocompleteTokens.includes('tel') || /\b(phone|telephone|mobile)\b/i.test(identity);
      const nameField = ['name', 'given-name', 'family-name'].some((token) => autocompleteTokens.includes(token)) ||
        /\b(full name|first name|given name|last name|family name|surname|applicant name|candidate name|name)\b/i.test(identity);
      const locationField = ['address-level2', 'address-level1', 'postal-code', 'country-name'].some((token) => autocompleteTokens.includes(token)) ||
        /\b(city|town|state|province|postal code|zip|country|current location)\b/i.test(identity);
      const countrySelect = tagName === 'select' &&
        (autocompleteTokens.includes('country-name') || /\bcountry\b/i.test(identity));
      if (excluded || control.disabled || control.getClientRects().length === 0 ||
          getComputedStyle(control).visibility === 'hidden' || control.value.length > 8192 ||
          (control instanceof HTMLInputElement && control.readOnly) ||
          (control instanceof HTMLSelectElement && control.multiple) ||
          autocompleteTokens.includes('off') ||
          !(emailField || phoneField || nameField || locationField) ||
          (tagName === 'select' && !countrySelect) ||
          (tagName === 'input' && !['text', 'email', 'tel'].includes(type)) ||
          !['input', 'select'].includes(tagName)) return [];
      return [{
        index,
        tagName,
        type,
        id: control.id,
        name,
        autocomplete,
        label,
        value: control.value
      }];
    })
  ) as BrowserHandoffField[];
  const state: BrowserHandoffState = {
    url,
    scrollX: scroll.x,
    scrollY: scroll.y,
    fields: controls.filter((field) => {
      const profileField = classifyConfirmedProfileField({
        tagName: field.tagName, type: field.type, id: field.id, name: field.name,
        autocomplete: field.autocomplete, label: field.label
      });
      return profileField !== null && profileField !== 'applicationSource' && field.value.length <= MAX_BROWSER_HANDOFF_FIELD_LENGTH;
    }).slice(0, MAX_BROWSER_HANDOFF_FIELDS)
  };
  while (state.fields.length && Buffer.byteLength(JSON.stringify(state), 'utf8') > MAX_BROWSER_HANDOFF_BYTES) {
    state.fields.pop();
  }
  return state;
}

async function restoreBrowserHandoffState(session: ActiveBrowserSession, state: BrowserHandoffState): Promise<number> {
  if (!isPermittedBrowserRequestUrl(state.url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The saved employer page URL is outside the permitted host.', 403);
  }
  await new Promise((resolve) => setTimeout(resolve, 400));
  const controls = session.page.locator('input, textarea, select');
  const count = await controls.count();
  let restored = 0;
  for (const field of state.fields) {
    if (field.index >= count) continue;
    const locator = controls.nth(field.index);
    try {
      const identity = await locator.evaluate((element) => {
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const tagName = control.tagName.toLowerCase();
        const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
        const autocomplete = control.getAttribute('autocomplete') ?? '';
        const label = Array.from(control.labels ?? []).map((item) => item.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
        return {
          tagName,
          type,
          id: control.id,
          name: control.getAttribute('name') ?? '',
          autocomplete,
          label,
          disabled: control.disabled
        };
      });
      if (identity.disabled || identity.tagName !== field.tagName || identity.type !== field.type ||
          identity.id !== field.id || identity.name !== field.name || identity.autocomplete !== field.autocomplete ||
          (field.label && identity.label !== field.label) ||
          classifyConfirmedProfileField(identity) === null) continue;

      if (field.tagName === 'select') {
        const selected = await locator.inputValue();
        if (selected.trim() || !field.value) continue;
        await locator.selectOption(field.value);
        restored += 1;
        continue;
      }
      if (!field.value || (await locator.inputValue()).trim()) continue;
      await locator.fill(field.value);
      restored += 1;
    } catch {
      continue;
    }
  }
  await session.page.scrollTo(state.scrollX, state.scrollY).catch(() => undefined);
  return restored;
}

export async function reopenApplicationBrowserAssistanceVisible(
  applicationId: string,
  accountId: string | null = null
): Promise<{ session: BrowserAssistanceSession; pageUrl: string; restoredFieldCount: number; hadLiveSession: boolean }> {
  const target = getBrowserTarget(applicationId);
  if (!target) throw new BrowserAssistanceError('Open a direct employer application page before reopening the visible browser.', 422);
  let pageUrl = target.url;
  let state: BrowserHandoffState | null = null;
  const current = activeSession;
  const hadLiveSession = current?.details.applicationId === applicationId;
  if (hadLiveSession && current) {
    try {
      const currentUrl = await current.page.url();
      pageUrl = resolveEmployerApplicationLandingUrl(currentUrl) ?? currentUrl;
      state = await captureBrowserHandoffState(current);
    } catch {
      state = null;
    }
  }
  if (!isPermittedBrowserRequestUrl(pageUrl, target.provider, target.host)) {
    throw new BrowserAssistanceError('The current employer page cannot be reopened because it is outside the permitted host.', 403);
  }
  await stopApplicationBrowserAssistance(applicationId);
  const session = await startApplicationBrowserAssistance(applicationId, accountId, false, pageUrl);
  let restoredFieldCount = 0;
  if (state && session.status === 'running' && !session.attention) {
    const handoffSession = activeSession;
    if (handoffSession?.details.applicationId === applicationId) {
      restoredFieldCount = await restoreBrowserHandoffState(handoffSession, state).catch(() => 0);
    }
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'visible browser handoff completed', { hadLiveSession, restoredFields: restoredFieldCount, host: new URL(pageUrl).hostname });
  return { session, pageUrl, restoredFieldCount, hadLiveSession };
}

export async function startApplicationBrowserAssistance(applicationId: string, accountId: string | null = null, headlessOverride?: boolean, startUrlOverride?: string): Promise<BrowserAssistanceSession> {
  initializeBrowserSessionRecovery();
  const target = getBrowserTarget(applicationId);
  if (!target) throw new BrowserAssistanceError('Open a direct employer application page. Job-board listings are not automated.', 422);
  const launchUrl = startUrlOverride ?? target.url;
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'browser session requested', { provider: target.provider, host: target.host, headless: headlessOverride ?? getSearchPreferences().browserHeadless ?? false });
  if (!isPermittedBrowserRequestUrl(launchUrl, target.provider, target.host)) throw new BrowserAssistanceError('The requested employer page is outside the permitted host.', 403);
  let profileAccountId = accountId;
  if (profileAccountId) {
    const account = getConnectedAccount(profileAccountId);
    if (!account || account.platformId !== target.provider) throw new BrowserAssistanceError('Choose a saved account for the same destination platform.', 400);
    if (!isVaultUnlocked()) profileAccountId = null;
  }
  try { requireApplicationCapability(applicationId, 'open'); }
  catch (error) { throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Employer browser access is not permitted.', 403); }

  if (activeSession) {
    if (!(await activeSession.driverSession.isConnected().catch(() => false))) {
      await markBrowserSessionInterrupted(activeSession);
    } else if (activeSession.details.applicationId === applicationId && activeSession.details.host === target.host) {
      await inspectActiveBrowserSession(activeSession);
      return activeSession.details;
    } else {
      throw new BrowserAssistanceError('Another assisted browser session is already open. Stop it before opening another application.', 409);
    }
  }
  if (startingSession) throw new BrowserAssistanceError('A browser session is already starting. Try again after it opens.', 409);

  const launch = (async (): Promise<BrowserAssistanceSession> => {
    const details: BrowserAssistanceSession = {
      id: randomUUID(),
      applicationId: target.applicationId,
      accountId: profileAccountId,
      provider: target.provider,
      employerName: target.employerName,
      title: target.title,
      host: target.host,
      startedAt: new Date().toISOString(),
      status: 'running',
      attention: null,
      recovered: false,
      headless: headlessOverride ?? getSearchPreferences().browserHeadless ?? false
    };

    let driverSession: BrowserDriverSession | null = null;
    const onDriverAttention = (attention: BrowserDriverAttention): void => {
      const alreadyPausedForDialog = details.attention?.kind === attention.kind && details.status === 'paused';
      details.attention = attention;
      details.status = 'paused';
      if (driverSession) void driverSession.pause().catch(() => undefined);
      if (persistBrowserSession(details) && !alreadyPausedForDialog) {
        pauseApplicationSessionsForVerification(details.applicationId, attention.message);
      }
    };
    try {
      details.recovered = claimBrowserSessionLease(details);
      driverSession = await getBrowserDriver().start(details.id, launchUrl, target.provider, profileAccountId ?? undefined, details.headless, target.host, onDriverAttention);
      if (details.attention) await driverSession.pause();
      const current: ActiveBrowserSession = {
        details, driverSession, page: driverSession.page, monitor: null, leaseHeartbeat: null,
        evidenceLedger: [], verifiedAttachments: [], submissionPayloadKey: randomBytes(32).toString('hex'), submissionPayloadSnapshot: null, questionCache: null
      };
      activeSession = current;
      if (!persistBrowserSession(details)) throw new BrowserAssistanceError('The employer browser session lease was lost during startup. Reopen it from this Maxer process.', 409);
      current.leaseHeartbeat = setInterval(() => {
        if (activeSession === current && !refreshBrowserSessionLease(current)) {
          void handleLostBrowserSessionLease(current);
        }
      }, BROWSER_SESSION_HEARTBEAT_MS);
      current.leaseHeartbeat.unref?.();
      current.monitor = setInterval(() => { void monitorBrowserSession(current); }, 3000);
      current.monitor.unref?.();
      await inspectActiveBrowserSession(current);
      return details;
    } catch (error) {
      const failedSession = activeSession?.details.id === details.id ? activeSession : null;
      if (failedSession?.monitor) clearInterval(failedSession.monitor);
      if (failedSession?.leaseHeartbeat) clearInterval(failedSession.leaseHeartbeat);
      if (failedSession) activeSession = null;
      await driverSession?.close().catch(() => undefined);
      details.status = 'interrupted';
      details.attention = {
        kind: 'session_interrupted',
        message: 'Browser startup did not complete. The browser process was closed; restore this session to continue.',
        detectedAt: new Date().toISOString()
      };
      try { persistBrowserSession(details); } catch { /* Keep the original startup error. */ }
      throw new BrowserAssistanceError(
        error instanceof Error ? error.message : 'A browser could not be started. Verify the selected driver and graphical desktop.',
        503
      );
    }
  })();

  startingSession = launch;
  try { return await launch; }
  finally { if (startingSession === launch) startingSession = null; }
}

export async function inspectApplicationBrowserAssistanceSession(applicationId: string): Promise<BrowserAssistanceSession | null> {
  initializeBrowserSessionRecovery();
  const current = activeSession;
  if (current?.details.applicationId === applicationId) await inspectActiveBrowserSession(current);
  return current?.details.applicationId === applicationId ? current.details : persistedBrowserSession(applicationId);
}

export async function pauseApplicationBrowserAssistance(applicationId: string): Promise<BrowserAssistanceSession> {
  const current = activeSession;
  if (!current || current.details.applicationId !== applicationId) throw new BrowserAssistanceError('Open the assisted browser before pausing it.', 409);
  if (!(await current.driverSession.isConnected().catch(() => false))) {
    await markBrowserSessionInterrupted(current);
    throw new BrowserAssistanceError('The browser process stopped unexpectedly. Reopen it to restore the last encrypted profile checkpoint.', 503);
  }
  await requireRunningBrowserSession(current);
  await current.driverSession.pause();
  current.details.status = 'paused';
  if (!persistBrowserSession(current.details)) {
    await handleLostBrowserSessionLease(current);
    throw new BrowserAssistanceError('The browser session lease was lost. Reopen the employer page before continuing.', 503);
  }
  return current.details;
}

export async function resumeApplicationBrowserAssistance(applicationId: string): Promise<BrowserAssistanceSession> {
  const current = activeSession;
  if (!current || current.details.applicationId !== applicationId) throw new BrowserAssistanceError('Reopen the assisted browser before resuming it.', 409);
  if (!(await current.driverSession.isConnected().catch(() => false))) {
    await markBrowserSessionInterrupted(current);
    throw new BrowserAssistanceError('The browser process stopped unexpectedly. Reopen it to restore the last encrypted profile checkpoint.', 503);
  }
  if (!refreshBrowserSessionLease(current)) {
    await handleLostBrowserSessionLease(current);
    throw new BrowserAssistanceError('The browser session lease expired. Reopen the employer page before continuing.', 503);
  }
  const resolvingJavaScriptDialog = current.details.attention?.kind === 'javascript_dialog';
  if (resolvingJavaScriptDialog) await current.driverSession.resume();
  const attention = detectBrowserVerification(await current.page.inspect());
  if (attention) {
    current.details.attention = attention;
    current.details.status = 'paused';
    await current.driverSession.pause().catch(() => undefined);
    if (persistBrowserSession(current.details)) {
      pauseApplicationSessionsForVerification(applicationId, attention.message);
    }
    throw new BrowserAssistanceError(attention.message, 423);
  }
  if (!resolvingJavaScriptDialog) await current.driverSession.resume();
  current.details.attention = null;
  current.details.status = 'running';
  if (!persistBrowserSession(current.details)) {
    await handleLostBrowserSessionLease(current);
    throw new BrowserAssistanceError('The browser session lease was lost. Reopen the employer page before continuing.', 503);
  }
  resumeApplicationSessionsAfterVerification(applicationId);
  return current.details;
}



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
  prompt: string;
  kind: BrowserApplicationQuestionKind;
  required: boolean;
  options: string[];
  controlIndexes: number[];
  controlIdentities: BrowserQuestionControlIdentity[];
  controlOptionLabels: string[];
  answered: boolean;
  profileKey?: string;
  employerScoped?: boolean;
}

export interface BrowserQuestionControl extends BrowserFormField {
  controlIndex?: number;
  reviewedUid?: string;
  required: boolean;
  labels: string[];
  choices?: string[];
  multiple?: boolean;
  answered?: boolean;
}

function cleanQuestionText(value: string | undefined): string {
  return cleanBrowserLabel(value);
}

function humanizeQuestionName(value: string | undefined): string {
  return cleanQuestionText(value?.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' '));
}

export function buildBrowserApplicationQuestions(
  controls: readonly BrowserQuestionControl[],
  employerName = ''
): BrowserApplicationQuestion[] {
  const grouped = new Map<string, {
    prompt: string;
    kind: BrowserApplicationQuestionKind;
    required: boolean;
    options: string[];
    controlIndexes: number[];
    controlIdentities: BrowserQuestionControlIdentity[];
    controlOptionLabels: string[];
    answered: boolean;
    identity: string;
  }>();

  for (const [index, control] of controls.entries()) {
    const controlIndex = control.controlIndex ?? index;
    const tagName = control.tagName.toLowerCase();
    const type = control.type.toLowerCase();
    if (!['input', 'textarea', 'select'].includes(tagName)) continue;
    if (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) continue;
    const isCustomSelect = tagName === 'input' &&
      (control.role?.toLowerCase() === 'combobox' || (type === 'text' && Boolean(control.choices?.length)));
    const phoneCountry = isCustomSelect && isConfirmedPhoneCountryControl(control);
    if (phoneCountry && !control.choices?.length) continue;
    const profileField = classifyConfirmedProfileField(control);
    if (profileField && !phoneCountry) continue;
    const questionSignal = fieldSignal(control);
    if (!control.required && /\b(?:race|ethnicity|hispanic|latino|gender|sex|pronoun|veteran|military|disability|religion|sexual orientation)\b/i.test(questionSignal)) continue;

    const isRadio = tagName === 'input' && type === 'radio';
    const isCheckbox = tagName === 'input' && type === 'checkbox';
    const isSelect = tagName === 'select' || isCustomSelect;
    const isChoice = isRadio || isCheckbox;
    const prompt = cleanQuestionText(
      isChoice
        ? control.groupLabel || control.ariaLabel || control.label || control.labels.join(' ')
        : phoneCountry
          ? 'Phone country'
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
          : tagName === 'textarea'
            ? 'long-text'
            : type === 'date' || type === 'month'
              ? 'date'
              : type === 'number'
                ? 'number'
                : 'short-text';
    const groupingKey = isRadio && control.groupName
      ? `radio:${control.groupName}`
      : isCheckbox && control.groupName && control.groupLabel
        ? `checkbox:${control.groupName}`
        : `field:${control.id || control.name || index}`;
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
    const options = isChoice
      ? [optionLabel]
      : (control.choices ?? []).map(cleanQuestionText);
    const validOptions = options.filter(Boolean).slice(0, 30);

    if (existing) {
      existing.required ||= control.required;
      existing.answered ||= control.answered === true;
      existing.controlIndexes.push(controlIndex);
      existing.controlIdentities.push(controlIdentity);
      existing.controlOptionLabels.push(optionLabel);
      for (const option of validOptions) {
        if (!existing.options.includes(option) && existing.options.length < 30) existing.options.push(option);
      }
    } else {
      grouped.set(groupingKey, {
        prompt,
        kind,
        required: control.required,
        options: [...new Set(validOptions)],
        controlIndexes: [controlIndex],
        controlIdentities: [controlIdentity],
        controlOptionLabels: [optionLabel],
        answered: control.answered === true,
        identity: cleanQuestionText(control.groupName || control.name || control.id || '')
      });
    }
    if (grouped.size >= 40) break;
  }

  const questionGroups = [...grouped.values()];
  const signatureCounts = new Map<string, number>();
  for (const question of questionGroups) {
    const signature = JSON.stringify([
      normalizeApplicationAnswerOption(question.prompt),
      question.kind,
      question.options.map(normalizeApplicationAnswerOption)
    ]);
    signatureCounts.set(signature, (signatureCounts.get(signature) ?? 0) + 1);
  }
  return questionGroups.map((question, index) => {
    const signature = [
      normalizeApplicationAnswerOption(question.prompt),
      question.kind,
      question.options.map(normalizeApplicationAnswerOption)
    ];
    const signatureKey = JSON.stringify(signature);
    const identity = (signatureCounts.get(signatureKey) ?? 0) > 1
      ? question.identity || 'control-order-' + index
      : '';
    const hashInput = identity ? [...signature, identity] : signature;
    const hash = createHash('sha256').update(JSON.stringify(hashInput)).digest('hex').slice(0, 20);
    const profileKey = getReusableApplicationQuestionKey(question.prompt, employerName);
    const employerScoped = isEmployerScopedApplicationQuestion(question.prompt);
    return {
      id: 'question-' + hash + '-' + (index + 1),
      prompt: question.prompt,
      kind: question.kind,
      required: question.required,
      options: question.options,
      controlIndexes: question.controlIndexes,
      controlIdentities: question.controlIdentities,
      controlOptionLabels: question.controlOptionLabels,
      answered: question.answered,
      ...(profileKey ? { profileKey } : {}),
      ...(employerScoped ? { employerScoped: true } : {})
    };
  });
}

function normalizeApplicationAnswerOption(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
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
  usa: 'unitedstates',
  gbr: 'unitedkingdom',
  can: 'canada',
  aus: 'australia',
  nzl: 'newzealand',
  deu: 'germany',
  fra: 'france',
  esp: 'spain',
  ita: 'italy',
  nld: 'netherlands',
  che: 'switzerland',
  aut: 'austria',
  irl: 'ireland',
  pol: 'poland',
  prt: 'portugal',
  bra: 'brazil',
  mex: 'mexico',
  ind: 'india',
  chn: 'china',
  jpn: 'japan',
  kor: 'southkorea',
  sgp: 'singapore',
  zaf: 'southafrica',
  are: 'unitedarabemirates',
  sau: 'saudiarabia'
};

function normalizeApplicationCountryOption(value: string): string {
  const countryLabel = value.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s*\+\s*\d+\s*$/, ' ');
  const normalized = normalizeApplicationAnswerOption(countryLabel);
  const aliases: Record<string, string> = {
    us: 'unitedstates',
    usa: 'unitedstates',
    unitedstatesofamerica: 'unitedstates',
    uk: 'unitedkingdom',
    greatbritain: 'unitedkingdom',
    britain: 'unitedkingdom',
    uae: 'unitedarabemirates'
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
  if (!expected.length || expected.length > 40 || live.length > 500) return null;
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

async function resolveApplicationFormFieldSelector(
  page: BrowserPage,
  provider: BrowserProvider
): Promise<string> {
  const scopedSelector = getApplicationAdapterFieldSelector(provider);
  return await page.locator(scopedSelector).count() > 0
    ? scopedSelector
    : 'input, textarea, select';
}

export async function fillReviewedApplicationAnswers(
  applicationId: string,
  questionKeys: string[]
): Promise<{ filledCount: number; filledQuestions: string[]; skipped: Array<{ prompt: string; reason: string }> }> {
  if (!Array.isArray(questionKeys) || questionKeys.length < 1 || questionKeys.length > 40 ||
    questionKeys.some((key) => typeof key !== 'string' || !/^question-[a-f0-9]{20}-\d{1,3}$/.test(key)) ||
    new Set(questionKeys).size !== questionKeys.length) {
    throw new BrowserAssistanceError('Select between 1 and 40 distinct reviewed questions.', 400);
  }
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before filling saved answers.', 409);
  }
  try {
    requireApplicationCapability(applicationId, 'autofill');
  } catch (error) {
    throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Autofill is not permitted.', 423);
  }
  try {
    requireRecentVaultAuthentication();
  } catch {
    throw new BrowserAssistanceError('Re-authenticate your vault to use reviewed application answers. No saved answers were inserted.', 423, 'VAULT_REAUTH_REQUIRED');
  }
  await requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on the permitted host. Saved answers were not filled.', 403);
  }

  const drafts = listApplicationAnswerDrafts(applicationId);
  const draftsByKey = new Map(drafts.map((draft) => [stableApplicationAnswerQuestionKey(draft.questionKey), draft]));
  const selector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const questions = await getApplicationBrowserQuestions(applicationId);
  const debugEnabled = getSearchPreferences().browserDebugEnabled ?? false;
  const filledQuestions: string[] = [];
  const skipped: Array<{ prompt: string; reason: string }> = [];

  for (const key of questionKeys) {
    const question = questions.find((item) => item.id === key) ??
      (() => {
        const matches = questions.filter((item) => stableApplicationAnswerQuestionKey(item.id) === stableApplicationAnswerQuestionKey(key));
        return matches.length === 1 ? matches[0] : undefined;
      })();
    const saved = draftsByKey.get(stableApplicationAnswerQuestionKey(key)) ??
      (question?.profileKey ? draftsByKey.get(question.profileKey) : undefined);
    if (!question) {
      skipped.push({ prompt: key, reason: 'The employer form no longer contains this question. Scan the current form again.' });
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
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const tagName = control.tagName.toLowerCase();
        const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
        return {
          reviewedUid: control.getAttribute('data-maxer-question-uid') ?? '',
          id: control.id,
          name: control.getAttribute('name') ?? '',
          tagName,
          type,
          role: (() => {
            const rawRole = control.getAttribute('role') ?? '';
            const hasComboboxSignals = control instanceof HTMLInputElement && control.type === 'text' && (
              Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
              ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
              Boolean(control.closest('[class*="select__container"], [class*="select__control"], [class*="select__input"], [data-testid*="select"], [data-automation-id*="select"]'))
            );
            return rawRole === 'combobox' || (!rawRole && hasComboboxSignals) ? 'combobox' : rawRole;
          })(),
          selectedValue: Array.from(control.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]')?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
          .map((item) => (item.textContent ?? '').trim()).filter(Boolean).join(', '),
          value: control.value,
          checked: control instanceof HTMLInputElement && control.checked,
          selectedOptionsCount: control instanceof HTMLSelectElement ? control.selectedOptions.length : 0,
          maxLength: control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ? control.maxLength : -1,
          disabled: control.disabled,
          readOnly: control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement ? control.readOnly : false,
          options: control instanceof HTMLSelectElement
            ? Array.from(control.options).filter((option) => !option.disabled).map((option) => ({ value: option.value, label: option.label || option.textContent || '' }))
            : []
        };
      })));
      const identityMismatch = meta.some((item, index) => {
        const expected = question.controlIdentities[index]!;
        return item.reviewedUid !== expected.reviewedUid ||
          item.id !== expected.id ||
          item.name !== expected.name ||
          item.tagName !== expected.tagName ||
          item.type !== expected.type ||
          Boolean(expected.role && item.role !== expected.role);
      });
      if (identityMismatch) {
        skipped.push({ prompt: question.prompt, reason: 'The employer replaced or changed a matched control after the question scan. Rescan the current form before retrying this answer.' });
        continue;
      }
      if (meta.some((item) => item.disabled || item.readOnly)) {
        skipped.push({ prompt: question.prompt, reason: 'One or more matching controls are disabled or read-only.' });
        continue;
      }
      if (question.kind === 'short-text' || question.kind === 'long-text' || question.kind === 'date' || question.kind === 'number') {
        if (locators.length !== 1 || meta[0]!.tagName === 'select' || meta[0]!.type === 'radio' || meta[0]!.type === 'checkbox') {
          skipped.push({ prompt: question.prompt, reason: 'The employer form uses an unsupported control for this saved response.' });
          continue;
        }
        if (meta[0]!.value.trim()) {
          skipped.push({ prompt: question.prompt, reason: 'The employer field already contains a value; it was not overwritten.' });
          continue;
        }
        const expectedValue = saved.answer.trim();
        if (!browserTextValueFitsMaxLength(expectedValue, meta[0]!.maxLength)) {
          skipped.push({ prompt: question.prompt, reason: 'The reviewed answer exceeds the employer field character limit. Maxer did not truncate it.' });
          continue;
        }
        await locators[0]!.fill(expectedValue, { timeout: 2500 });
        await new Promise((resolve) => setTimeout(resolve, 300));
        await locators[0]!.evaluate((element) => (element as HTMLElement).blur());
        const [retainedValue, validity] = await Promise.all([
          locators[0]!.inputValue({ timeout: 1500 }),
          locators[0]!.evaluate(readBrowserControlValidity)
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
        if (locators.length === 1 && (
          meta[0]!.role === 'combobox' ||
          (meta[0]!.tagName === 'input' && meta[0]!.type === 'text' && question.options.length > 0)
        )) {
          if (meta[0]!.selectedValue) {
            skipped.push({ prompt: question.prompt, reason: 'A choice is already selected; it was not overwritten.' });
            continue;
          }
          const selected = await selectBrowserComboboxOption(session.page, locators[0]!, question.prompt, saved.answer);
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
          const validity = await locators[0]!.evaluate(readBrowserControlValidity);
          if (!validity.valid) {
            skipped.push({ prompt: question.prompt, reason: 'The selected employer choice failed validation after selection.' });
            continue;
          }
          filledQuestions.push(question.prompt);
          continue;
        }
        if (locators.length === 1 && meta[0]!.tagName === 'select') {
          if (meta[0]!.value) {
            skipped.push({ prompt: question.prompt, reason: 'A choice is already selected; it was not overwritten.' });
            continue;
          }
          const matches = meta[0]!.options.filter((option) =>
            applicationAnswerMatchesOption(question.prompt, saved.answer, option.label, option.value)
          );
          if (matches.length !== 1) {
            skipped.push({ prompt: question.prompt, reason: 'The saved response does not exactly match one available employer option.' });
            continue;
          }
          await locators[0]!.selectOption(matches[0]!.value, { timeout: 2500 });
          const [retainedValue, selectedLabel, validity] = await Promise.all([
            locators[0]!.inputValue({ timeout: 1500 }),
            locators[0]!.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.label ?? ''),
            locators[0]!.evaluate(readBrowserControlValidity)
          ]);
          if (retainedValue !== matches[0]!.value ||
              !applicationAnswerMatchesOption(question.prompt, saved.answer, selectedLabel, retainedValue) ||
              !validity.valid) {
            skipped.push({ prompt: question.prompt, reason: 'The selected employer option did not retain the reviewed answer or failed validation.' });
            continue;
          }
          filledQuestions.push(question.prompt);
          continue;
        }
        if (meta.some((item) => item.checked)) {
          skipped.push({ prompt: question.prompt, reason: 'A choice is already selected; it was not overwritten.' });
          continue;
        }
        const matches = question.controlOptionLabels.map((label, index) => ({ label, index }))
          .filter((item) => normalizeApplicationAnswerOption(item.label) === target);
        if (matches.length !== 1) {
          skipped.push({ prompt: question.prompt, reason: 'The saved response does not exactly match one available employer option.' });
          continue;
        }
        const optionIndex = matches[0]!.index;
        const option = await locators[optionIndex]!.evaluate((element) => ({
          type: (element as HTMLInputElement).type.toLowerCase(),
          tagName: element.tagName.toLowerCase()
        }));
        if (option.tagName !== 'input' || option.type !== 'radio') {
          skipped.push({ prompt: question.prompt, reason: 'The employer control is not a supported radio option.' });
          continue;
        }
        await locators[optionIndex]!.click({ timeout: 1500 });
        const [checked, validity] = await Promise.all([
          locators[optionIndex]!.evaluate((element) => (element as HTMLInputElement).checked),
          locators[optionIndex]!.evaluate(readBrowserControlValidity)
        ]);
        if (!checked || !validity.valid) {
          skipped.push({ prompt: question.prompt, reason: 'The employer did not retain the reviewed radio selection or the control failed validation.' });
          continue;
        }
        filledQuestions.push(question.prompt);
        continue;
      }
      if (question.kind === 'multi-select') {
        if (locators.length !== 1 || meta[0]!.tagName !== 'select' || meta[0]!.selectedOptionsCount > 0) {
          skipped.push({ prompt: question.prompt, reason: 'The employer field is not an empty supported multi-select control.' });
          continue;
        }
        const requested = splitApplicationMultiSelectAnswer(saved.answer);
        const matches = requested.map((answer) => {
          return meta[0]!.options.filter((option) =>
            applicationAnswerMatchesOption(question.prompt, answer, option.label, option.value)
          );
        });
        if (!requested.length || matches.some((options) => options.length !== 1)) {
          skipped.push({ prompt: question.prompt, reason: 'Every saved response must exactly match one available employer option. Separate choices with new lines or semicolons.' });
          continue;
        }
        const expectedValues = matches.map((options) => options[0]!.value).sort();
        await locators[0]!.selectOption(expectedValues, { timeout: 2500 });
        const [selectedValues, validity] = await Promise.all([
          locators[0]!.evaluate((element) =>
            Array.from((element as HTMLSelectElement).selectedOptions).map((option) => option.value).sort()
          ),
          locators[0]!.evaluate(readBrowserControlValidity)
        ]);
        if (!reviewedApplicationValueReadbackMatches(expectedValues.join('|'), selectedValues.join('|')) || !validity.valid) {
          skipped.push({ prompt: question.prompt, reason: 'The employer multi-select did not retain every reviewed choice or failed validation.' });
          continue;
        }
        filledQuestions.push(question.prompt);
        continue;
      }
      if (question.kind === 'checkbox') {
        if (meta.some((item) => item.checked)) {
          skipped.push({ prompt: question.prompt, reason: 'At least one checkbox is already selected; existing choices were not changed.' });
          continue;
        }
        const values = saved.answer.split(/[\r\n;,]+/).map((value) => normalizeApplicationAnswerOption(value)).filter(Boolean);
        const singleExplicitCheck = locators.length === 1 && ['checked', 'yes', 'true', 'agree', 'iagree', 'acknowledge', 'iacknowledge'].includes(normalizeApplicationAnswerOption(saved.answer));
        const targets = question.controlOptionLabels.map((label, index) => ({ label, index }))
          .filter((item) => singleExplicitCheck || values.includes(normalizeApplicationAnswerOption(item.label)));
        if (!targets.length || targets.some((item) => !item.label && !singleExplicitCheck)) {
          skipped.push({ prompt: question.prompt, reason: 'The saved answer does not exactly identify a checkbox choice.' });
          continue;
        }
        const targetControls = await Promise.all(targets.map((item) =>
          locators[item.index]!.evaluate((element) => ({
            tagName: element.tagName.toLowerCase(),
            type: (element as HTMLInputElement).type.toLowerCase()
          }))
        ));
        if (targetControls.some((control) => control.tagName !== 'input' || control.type !== 'checkbox')) {
          skipped.push({ prompt: question.prompt, reason: 'The employer checkbox group contains unsupported controls.' });
          continue;
        }
        for (const item of targets) await locators[item.index]!.click({ timeout: 1500 });
        const [checked, validity] = await Promise.all([
          Promise.all(targets.map((item) =>
            locators[item.index]!.evaluate((element) => (element as HTMLInputElement).checked)
          )),
          locators[targets[0]!.index]!.evaluate(readBrowserControlValidity)
        ]);
        if (checked.some((value) => !value) || !validity.valid) {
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

interface BrowserComboboxOption {
  id: string;
  label: string;
  value: string;
  index: number;
  listboxId?: string;
}

interface BrowserComboboxRead {
  options: BrowserComboboxOption[];
  visibleOptionCount: number;
  visibleListboxCount: number;
  keyboardOpenFailed: boolean;
  pointerOpenRetried: boolean;
  keyboardOpenRetried: boolean;
  scopeMode: 'controlled-listbox' | 'single-listbox' | 'single-expanded-combobox' | 'ambiguous' | 'empty';
}

export function shouldRetryBrowserComboboxPointerOpen(
  expanded: boolean,
  visibleOptionCount: number,
  visibleListboxCount: number,
  scopeMode: BrowserComboboxRead['scopeMode'],
  alreadyRetried: boolean
): boolean {
  return !alreadyRetried && !expanded && visibleOptionCount === 0 &&
    visibleListboxCount <= 1 && scopeMode !== 'ambiguous';
}

export function shouldRetryBrowserComboboxKeyboardOpen(
  visibleOptionCount: number,
  visibleListboxCount: number,
  scopeMode: BrowserComboboxRead['scopeMode'],
  alreadyRetried: boolean
): boolean {
  return !alreadyRetried && visibleOptionCount === 0 &&
    visibleListboxCount <= 1 && scopeMode !== 'ambiguous';
}

async function readBrowserComboboxOptions(
  locator: BrowserLocator,
  waitForOptionsMs = 500
): Promise<BrowserComboboxRead> {
  const state = await locator.evaluate((element) => ({
    expanded: element.getAttribute('aria-expanded') === 'true'
  }));
  let keyboardOpenFailed = false;
  if (!state.expanded) {
    try { await locator.press('ArrowDown', { timeout: 1500 }); }
    catch { keyboardOpenFailed = true; }
  }

  const deadline = Date.now() + Math.max(0, Math.min(waitForOptionsMs, 5000));
  let options: BrowserComboboxOption[] = [];
  let visibleOptionCount = 0;
  let visibleListboxCount = 0;
  let scopeMode: BrowserComboboxRead['scopeMode'] = 'empty';
  let previousSnapshot = '';
  let stableSince = Date.now();
  let triedPointerOpen = false;
  let triedKeyboardOpen = false;

  do {
    const snapshot = await locator.evaluate((combobox) => {
      const visible = (element: Element) => {
        const style = getComputedStyle(element);
        return element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
          !element.closest('[aria-hidden="true"]');
      };
      const optionSelector = '[role="option"], [class*="select__option"], [data-option-index], [data-testid*="option"], [data-test*="option"], [data-qa*="option"], [data-value], [aria-selected="true"], [aria-selected="false"], button, li, div, span, p, a';
      const fallbackOptionSelector = '[class*="select__option"], [data-option-index], [data-testid*="option"], [data-test*="option"], [data-qa*="option"], [data-value], [aria-selected="true"], [aria-selected="false"], button, li, div, span, p, a';
      const controlledIds = [...new Set([
        ...(combobox.getAttribute('aria-controls') ?? '').split(/\s+/),
        ...(combobox.getAttribute('aria-owns') ?? '').split(/\s+/)
      ].filter(Boolean))].slice(0, 8);
      const controlledRoots = controlledIds.map((id) => document.getElementById(id)).filter((root): root is HTMLElement => Boolean(root));
      const listboxes = Array.from(document.querySelectorAll('[role="listbox"]')).filter(visible);
      const allOptions = Array.from(document.querySelectorAll(optionSelector));
      const visibleRoleOptions = allOptions.filter((option) => option.getAttribute('role') === 'option' && visible(option));
      const expandedComboboxes = Array.from(document.querySelectorAll('[role="combobox"][aria-expanded="true"]')).filter(visible);
      let scopedOptions: Element[] = [];
      let fallbackRoot: Element | null = null;
      let scopeMode: 'controlled-listbox' | 'single-listbox' | 'single-expanded-combobox' | 'ambiguous' | 'empty' = 'empty';
      const active = expandedComboboxes.includes(combobox) || document.activeElement === combobox;

      if (controlledRoots.length) {
        scopedOptions = visibleRoleOptions.filter((option) => controlledRoots.some((root) =>
          root === option || root.contains(option) || root === option.closest('[role="listbox"]')
        ));
        if (scopedOptions.length) {
          scopeMode = 'controlled-listbox';
        } else {
          const controlledListboxes = listboxes.filter((listbox) => controlledRoots.some((root) =>
            root === listbox || root.contains(listbox) || listbox.contains(root)
          ));
          if (active && controlledListboxes.length === 1) {
            fallbackRoot = controlledListboxes[0]!;
            scopeMode = 'controlled-listbox';
          } else if (active && listboxes.length === 1) {
            fallbackRoot = listboxes[0]!;
            scopeMode = 'single-listbox';
          } else if (active && controlledRoots.length === 1) {
            fallbackRoot = controlledRoots[0]!;
            scopeMode = 'controlled-listbox';
          }
        }
      } else if (listboxes.length === 1 && active) {
        scopedOptions = visibleRoleOptions.filter((option) => option.closest('[role="listbox"]') === listboxes[0]);
        fallbackRoot = listboxes[0]!;
        scopeMode = 'single-listbox';
      } else if (listboxes.length > 1) {
        const activeId = combobox.getAttribute('aria-activedescendant') ?? '';
        const activeOption = activeId ? document.getElementById(activeId) : null;
        const activeListbox = activeOption?.closest('[role="listbox"]');
        if (activeListbox && listboxes.includes(activeListbox)) {
          scopedOptions = visibleRoleOptions.filter((option) => option.closest('[role="listbox"]') === activeListbox);
          fallbackRoot = activeListbox;
          scopeMode = 'single-listbox';
        } else {
          scopeMode = 'ambiguous';
        }
      } else if (expandedComboboxes.length === 1 && expandedComboboxes[0] === combobox) {
        const container = combobox.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]');
        const localOptions = container ? visibleRoleOptions.filter((option) => container.contains(option)) : [];
        if (localOptions.length) {
          scopedOptions = localOptions;
          scopeMode = 'single-expanded-combobox';
        } else if (container) {
          fallbackRoot = container;
          scopeMode = 'single-expanded-combobox';
        }
      } else if (visibleRoleOptions.length) {
        scopeMode = 'ambiguous';
      }

      if (!scopedOptions.length && fallbackRoot) {
        scopedOptions = Array.from(fallbackRoot.querySelectorAll(fallbackOptionSelector))
          .filter(visible)
          .filter((option) => !Array.from(option.querySelectorAll(fallbackOptionSelector)).some(visible));
      }

      return {
        visibleOptionCount: scopedOptions.length,
        visibleListboxCount: listboxes.length,
        scopeMode,
        options: scopedOptions.map((option) => {
          const item = option as HTMLElement;
          return {
            id: item.id,
            label: (item.innerText || item.textContent || '').replace(/\s+/g, ' ').trim(),
            value: item.getAttribute('data-value') ?? item.getAttribute('data-option-value') ?? item.getAttribute('value') ?? item.id,
            index: allOptions.indexOf(item),
            listboxId: item.closest('[role="listbox"]')?.id ?? ''
          };
        }).filter((option) => option.label)
      };
    });

    visibleOptionCount = snapshot.visibleOptionCount;
    visibleListboxCount = snapshot.visibleListboxCount;
    scopeMode = snapshot.scopeMode;
    if (shouldRetryBrowserComboboxPointerOpen(
      state.expanded,
      snapshot.options.length,
      snapshot.visibleListboxCount,
      snapshot.scopeMode,
      triedPointerOpen
    )) {
      triedPointerOpen = true;
      await locator.click({ timeout: 1200 }).catch(() => undefined);
      await locator.press('ArrowDown', { timeout: 1200 }).catch(() => undefined);
      previousSnapshot = '';
      stableSince = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 120));
      continue;
    }
    if (shouldRetryBrowserComboboxKeyboardOpen(
      snapshot.options.length,
      snapshot.visibleListboxCount,
      snapshot.scopeMode,
      triedKeyboardOpen
    )) {
      triedKeyboardOpen = true;
      await locator.press('ArrowDown', { timeout: 1200 }).catch(() => undefined);
      previousSnapshot = '';
      stableSince = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 160));
      continue;
    }
    const key = snapshot.options.map((option) => [option.id, option.value, option.label].join(':')).join('\u001f');
    if (key !== previousSnapshot) {
      previousSnapshot = key;
      stableSince = Date.now();
    } else if (snapshot.options.length && Date.now() - stableSince >= 250) {
      options = snapshot.options;
      break;
    }
    if (Date.now() >= deadline) {
      options = snapshot.options;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 80));
  } while (Date.now() <= deadline);

  if (!state.expanded) await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
  return {
    options,
    visibleOptionCount,
    visibleListboxCount,
    keyboardOpenFailed,
    pointerOpenRetried: triedPointerOpen,
    keyboardOpenRetried: triedKeyboardOpen,
    scopeMode
  };
}
interface BrowserControlValidity {
  valid: boolean;
  message: string;
  invalid: boolean;
  hiddenRequiredInvalid: boolean;
  nativeFlags: {
    valueMissing: boolean;
    typeMismatch: boolean;
    patternMismatch: boolean;
    tooShort: boolean;
    tooLong: boolean;
    badInput: boolean;
    customError: boolean;
  };
  intlTelInputValid: boolean | null;
  intlTelInputErrorCode: number | null;
}

function readBrowserControlValidity(element: Element): BrowserControlValidity {
  const input = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
  const hiddenRequiredInput = input.getAttribute('role') === 'combobox'
    ? input.closest('[class*="select__container"]')?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null
    : null;
  const native = 'validity' in input ? input.validity : null;
  const phoneApi = (window as Window & {
    intlTelInputGlobals?: {
      getInstance?: (control: HTMLInputElement) => {
        isValidNumber?: () => boolean;
        getValidationError?: () => number;
      } | undefined;
    };
  }).intlTelInputGlobals;
  const phoneInstance = input instanceof HTMLInputElement && input.type === 'tel'
    ? phoneApi?.getInstance?.(input)
    : undefined;
  let intlTelInputValid: boolean | null = null;
  let intlTelInputErrorCode: number | null = null;
  try {
    if (typeof phoneInstance?.isValidNumber === 'function') intlTelInputValid = phoneInstance.isValidNumber();
    if (typeof phoneInstance?.getValidationError === 'function') {
      const code = phoneInstance.getValidationError();
      if (Number.isInteger(code) && code >= 0 && code <= 20) intlTelInputErrorCode = code;
    }
  } catch {
    intlTelInputValid = null;
    intlTelInputErrorCode = null;
  }
  const hiddenRequiredInvalid = Boolean(hiddenRequiredInput && !hiddenRequiredInput.checkValidity());
  const invalid = input.getAttribute('aria-invalid') === 'true';
  return {
    valid: input.checkValidity() && !hiddenRequiredInvalid && !invalid && intlTelInputValid !== false,
    message: input.validationMessage || hiddenRequiredInput?.validationMessage || '',
    invalid,
    hiddenRequiredInvalid,
    nativeFlags: {
      valueMissing: native?.valueMissing ?? false,
      typeMismatch: native?.typeMismatch ?? false,
      patternMismatch: native?.patternMismatch ?? false,
      tooShort: native?.tooShort ?? false,
      tooLong: native?.tooLong ?? false,
      badInput: native?.badInput ?? false,
      customError: native?.customError ?? false
    },
    intlTelInputValid,
    intlTelInputErrorCode
  };
}

async function readBrowserDatalistOptions(locator: BrowserLocator): Promise<BrowserComboboxOption[]> {
  return locator.evaluate((element) => {
    if (!(element instanceof HTMLInputElement) || !element.list) return [];
    return Array.from(element.list.options).slice(0, 300).flatMap((option, index) => {
      const value = option.value.trim();
      const label = (option.label || value).replace(/\s+/g, ' ').trim();
      return value && label ? [{ id: option.id, label, value, index }] : [];
    });
  });
}

function applicationComboboxSearchValue(value: string, prompt: string): string {
  if (!/\bcountr(?:y|ies)\b/i.test(prompt)) return value;
  const aliases: Record<string, string> = {
    us: 'United States',
    usa: 'United States',
    unitedstatesofamerica: 'United States',
    uk: 'United Kingdom',
    greatbritain: 'United Kingdom',
    britain: 'United Kingdom',
    uae: 'United Arab Emirates'
  };
  const normalized = normalizeApplicationAnswerOption(value);
  return aliases[normalized] ?? value;
}

type BrowserComboboxStage = 'ok' | 'no_options' | 'no_match' | 'ambiguous' | 'not_retained' | 'invalid';

interface BrowserComboboxSelection {
  stage: BrowserComboboxStage;
  selected: string;
  optionCount: number;
  matchCount: number;
  reason?: string;
}

async function selectBrowserComboboxOption(
  page: BrowserPage,
  locator: BrowserLocator,
  prompt: string,
  answer: string,
  profileField?: ConfirmedProfileField,
  profile?: ExtractedResumeProfile,
  profileControl?: BrowserFormField
): Promise<BrowserComboboxSelection> {
  const location = profile ? profileLocationParts(profile) : null;
  const existing = await locator.evaluate((element) => {
    const container = element.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]');
        const visibleLabels = Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
          .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
        const hiddenValues = Array.from(container?.querySelectorAll('input[type="hidden"][value], input[aria-hidden="true"][value]') ?? [])
          .map((item) => (item as HTMLInputElement).value.trim()).filter(Boolean);
        return visibleLabels.length
          ? visibleLabels.join(', ')
          : hiddenValues.length === 1
            ? hiddenValues[0]!
            : element instanceof HTMLInputElement ? element.value.trim() : '';
  });
  if (existing) {
    const matchesConfirmedValue = profileField === 'city' && location?.city
      ? applicationCityOptionMatches(location.city, location.state, existing) ||
        confirmedProfileReadbackMatches('city', location.city, existing)
      : applicationAnswerMatchesOption(prompt, answer, existing, existing) ||
        (profileField ? confirmedProfileOptionMatches(profileField, answer, existing, existing, profileControl) : false);
    return matchesConfirmedValue
      ? { stage: 'ok', selected: existing, optionCount: 0, matchCount: 1 }
      : {
          stage: 'not_retained', selected: '', optionCount: 0, matchCount: 0,
          reason: 'The employer field already contains a value that does not match the confirmed profile. Maxer left it unchanged.'
        };
  }
  const citySearch = profileField === 'city' && location?.city
    ? [location.city, location.state].filter(Boolean).join(', ')
    : answer;
  const search = applicationComboboxSearchValue(citySearch, prompt);
  const datalistOptions = await readBrowserDatalistOptions(locator);
  if (datalistOptions.length) {
    const datalistMatches = datalistOptions.filter((option) =>
      profileField === 'city' && location?.city
        ? applicationCityOptionMatches(location.city, location.state, option.label)
        : applicationAnswerMatchesOption(prompt, answer, option.label, option.value) ||
          (profileField ? confirmedProfileOptionMatches(profileField, answer, option.label, option.value, profileControl) : false)
    );
    if (datalistMatches.length === 1) {
      await locator.fill(datalistMatches[0]!.value, { timeout: 2500 });
      const selected = (await locator.inputValue()).trim();
      const retained = profileField === 'city' && location?.city
        ? applicationCityOptionMatches(location.city, location.state, selected)
        : applicationAnswerMatchesOption(prompt, answer, selected, selected) ||
          (profileField ? confirmedProfileOptionMatches(profileField, answer, selected, selected, profileControl) : false);
      recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'combobox datalist selection completed', {
        fieldType: profileField ?? 'screening',
        optionCount: datalistOptions.length,
        matchCount: datalistMatches.length,
        retained
      }, retained ? 'info' : 'warn');
      if (retained) return { stage: 'ok', selected, optionCount: datalistOptions.length, matchCount: 1 };
      return {
        stage: 'not_retained', selected: '', optionCount: datalistOptions.length, matchCount: 1,
        reason: 'The employer datalist did not retain the confirmed profile option. Maxer left the field unchanged.'
      };
    }
    if (datalistMatches.length > 1) {
      return {
        stage: 'ambiguous', selected: '', optionCount: datalistOptions.length, matchCount: datalistMatches.length,
        reason: 'Multiple employer datalist options matched the confirmed profile value. Maxer left the field unchanged.'
      };
    }
  }
  try {
    await locator.click({ timeout: 1500 }).catch(() => undefined);
    await locator.fill(search, { timeout: 4000 });
  } catch (error) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'combobox search input rejected', {
      fieldType: profileField ?? 'screening',
      errorType: error instanceof Error ? error.name : 'unknown'
    }, 'warn');
    return {
      stage: 'invalid', selected: '', optionCount: 0, matchCount: 0,
      reason: 'The employer combobox could not accept the confirmed profile search. Maxer left it unchanged.'
    };
  }

  const menu = await readBrowserComboboxOptions(locator, 4000);
  const debugEnabled = getSearchPreferences().browserDebugEnabled ?? false;
  if (!menu.options.length) {
    const inspection = profileField === 'city' ? await page.inspect().catch(() => null) : null;
    const diagnostics = inspection?.geocodingNetworkIssues?.slice(-5) ?? [];
    const diagnosticMessage = diagnostics.length
      ? ' Greenhouse location service diagnostics: ' + diagnostics.join(', ') + '.'
      : '';
    recordBrowserDebug(debugEnabled, 'browser', 'combobox options unavailable', {
      fieldType: profileField ?? 'screening',
      stage: 'no_options',
      optionCount: menu.visibleOptionCount,
      listboxCount: menu.visibleListboxCount,
      scopeMode: menu.scopeMode,
      keyboardOpenFailed: menu.keyboardOpenFailed,
      pointerOpenRetried: menu.pointerOpenRetried,
      keyboardOpenRetried: menu.keyboardOpenRetried,
      hasGeocodingDiagnostics: diagnostics.length > 0
    }, 'warn');
    const freeTextState = await locator.evaluate((element) => {
      const field = element.closest(
        '#application_form .field, #application_form .application-field, ' +
        '[data-automation-id="formField"], [data-testid*="field"], [data-testid*="question"], ' +
        '[data-test*="field"], [data-test*="question"], [data-field], [data-field-id]'
      );
      const requiredHiddenControl = Boolean(field?.querySelector(
        'input[type="hidden"][required], input[required][aria-hidden="true"]'
      ));
      return {
        textInput: element instanceof HTMLInputElement && element.type === 'text' &&
          element.getAttribute('role') === 'combobox',
        customSelect: Boolean(element.closest(
          '[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]'
        )),
        hasDatalist: element instanceof HTMLInputElement && Boolean(element.getAttribute('list')),
        hasRequiredHiddenControl: requiredHiddenControl,
        autocomplete: element.getAttribute('aria-autocomplete') ?? ''
      };
    });
    const keyboardFallbackState = await locator.evaluate((element) => ({
      role: element.getAttribute('role') ?? '',
      expanded: element.getAttribute('aria-expanded') === 'true',
      activeDescendant: element.getAttribute('aria-activedescendant') ?? ''
    }));
    if (['country', 'city'].includes(profileField ?? '') &&
        menu.visibleListboxCount === 1 &&
        keyboardFallbackState.role === 'combobox') {
      if (!keyboardFallbackState.expanded) {
        await locator.click({ timeout: 1500 }).catch(() => undefined);
      }
      await locator.press('ArrowDown', { timeout: 1500 }).catch(() => undefined);
      const activeSuggestion = await locator.evaluate((element) => ({
        expanded: element.getAttribute('aria-expanded') === 'true',
        activeDescendant: element.getAttribute('aria-activedescendant') ?? ''
      }));
      if (activeSuggestion.expanded && activeSuggestion.activeDescendant) {
        await locator.press('Enter', { timeout: 1500 });
        const selected = (await locator.inputValue()).trim();
        const matches = profileField === 'city' && location?.city
          ? applicationCityOptionMatches(location.city, location.state, selected) ||
            confirmedProfileReadbackMatches('city', location.city, selected)
          : applicationAnswerMatchesOption(prompt, answer, selected, selected) ||
            (profileField ? confirmedProfileOptionMatches(profileField, answer, selected, selected, profileControl) : false);
        await locator.evaluate((element) => (element as HTMLElement).blur());
        const validity = await locator.evaluate(readBrowserControlValidity);
        const accepted = matches && validity.valid;
        recordBrowserDebug(debugEnabled, 'browser', 'combobox keyboard selection fallback completed', {
          fieldType: profileField ?? 'unknown',
          stage: accepted ? 'verified' : 'rejected',
          hasActiveSuggestion: true,
          valid: validity.valid
        }, accepted ? 'info' : 'warn');
        if (accepted) {
          return { stage: 'ok', selected, optionCount: 1, matchCount: 1 };
        }
        const current = (await locator.inputValue()).trim();
        if (current === selected) {
          await locator.fill('', { timeout: 1500 }).catch(() => undefined);
          await locator.evaluate((element) => (element as HTMLElement).blur()).catch(() => undefined);
        }
      } else {
        await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
      }
    }
    if (profileField === 'city' && location?.city && freeTextState.textInput &&
        !freeTextState.customSelect && !freeTextState.hasDatalist &&
        !freeTextState.hasRequiredHiddenControl &&
        !['list', 'both'].includes(freeTextState.autocomplete.toLowerCase())) {
      await locator.fill(location.city, { timeout: 2500 });
      const retained = (await locator.inputValue()).trim();
      await locator.evaluate((element) => (element as HTMLElement).blur());
      const validity = await locator.evaluate(readBrowserControlValidity);
      const accepted = confirmedProfileReadbackMatches('city', location.city, retained) && validity.valid;
      recordBrowserDebug(debugEnabled, 'browser', 'city free-text fallback completed', {
        stage: accepted ? 'verified' : 'rejected',
        valid: validity.valid,
        inputType: 'text',
        listboxCount: menu.visibleListboxCount
      }, accepted ? 'info' : 'warn');
      if (accepted) {
        return { stage: 'ok', selected: retained, optionCount: 0, matchCount: 1 };
      }
      if (retained === location.city) {
        await locator.fill('', { timeout: 1500 }).catch(() => undefined);
        await locator.evaluate((element) => (element as HTMLElement).blur()).catch(() => undefined);
      }
    }
    await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
    return {
      stage: 'no_options', selected: '', optionCount: menu.visibleOptionCount, matchCount: 0,
      reason: 'The employer combobox exposed no readable options in its active listbox. Maxer left the field unchanged.' + diagnosticMessage
    };
  }

  let matches = menu.options.filter((option) =>
    applicationAnswerMatchesOption(prompt, answer, option.label, option.value) ||
    (profileField ? confirmedProfileOptionMatches(profileField, answer, option.label, option.value, profileControl) : false)
  );
  if (profileField === 'city' && location?.city) {
    matches = menu.options.filter((option) =>
      applicationCityOptionMatches(location.city, location.state, option.label)
    );
  }

  if (matches.length !== 1) {
    await locator.press('Escape', { timeout: 1500 }).catch(() => undefined);
    const stage = matches.length ? 'ambiguous' : 'no_match';
    recordBrowserDebug(debugEnabled, 'browser', 'combobox option matching completed', {
      fieldType: profileField ?? 'screening',
      stage,
      optionCount: menu.options.length,
      matchCount: matches.length,
      scopeMode: menu.scopeMode
    }, 'warn');
    return {
      stage, selected: '', optionCount: menu.options.length, matchCount: matches.length,
      reason: matches.length
        ? 'Multiple employer suggestions matched the confirmed profile value; Maxer left the field unchanged.'
        : 'No employer suggestion matched the confirmed profile value; Maxer left the field unchanged.'
    };
  }

  const currentMenu = await readBrowserComboboxOptions(locator, 1000);
  const expectedOption = matches[0]!;
  const currentTargets = currentMenu.options.filter((option) =>
    expectedOption.id
      ? option.id === expectedOption.id && option.label === expectedOption.label
      : option.label === expectedOption.label && option.value === expectedOption.value
  );
  if (currentTargets.length !== 1) {
    recordBrowserDebug(debugEnabled, 'browser', 'combobox option identity changed before selection', {
      fieldType: profileField ?? 'screening',
      stage: currentTargets.length ? 'ambiguous' : 'not_retained',
      optionCount: currentMenu.options.length,
      matchCount: currentTargets.length,
      scopeMode: currentMenu.scopeMode
    }, 'warn');
    return {
      stage: currentTargets.length ? 'ambiguous' : 'not_retained',
      selected: '',
      optionCount: currentMenu.options.length,
      matchCount: currentTargets.length,
      reason: 'The employer option list changed before Maxer could safely select the matching option. The field was left unchanged.'
    };
  }
  await page.locator('[role="option"], [class*="select__option"], [data-option-index], [data-testid*="option"], [data-test*="option"], [data-qa*="option"], [data-value], [aria-selected="true"], [aria-selected="false"], button, li, div, span, p, a')
    .nth(currentTargets[0]!.index).click({ timeout: 1500 });
  const selectedDeadline = Date.now() + 1500;
  let selected = '';
  let selectedMatches = false;
  while (Date.now() < selectedDeadline) {
    selected = await locator.evaluate((element) => {
      const container = element.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]');
          const visibleLabels = Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
            .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean);
          const hiddenValues = Array.from(container?.querySelectorAll('input[type="hidden"][value], input[aria-hidden="true"][value]') ?? [])
            .map((item) => (item as HTMLInputElement).value.trim()).filter(Boolean);
          return visibleLabels.length
            ? visibleLabels.join(', ')
            : hiddenValues.length === 1
              ? hiddenValues[0]!
              : element instanceof HTMLInputElement ? element.value.trim() : '';
    });
    selectedMatches = profileField === 'city' && location?.city
      ? applicationCityOptionMatches(location.city, location.state, selected) ||
        confirmedProfileReadbackMatches('city', location.city, selected)
      : applicationAnswerMatchesOption(prompt, answer, selected, selected) ||
        (profileField ? confirmedProfileOptionMatches(profileField, answer, selected, selected, profileControl) : false);
    if (selected && selectedMatches) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const stage = selected && selectedMatches ? 'ok' : 'not_retained';
  recordBrowserDebug(debugEnabled, 'browser', 'combobox selection completed', {
    fieldType: profileField ?? 'screening',
    stage,
    optionCount: menu.options.length,
    matchCount: matches.length,
    scopeMode: menu.scopeMode
  }, selected ? 'info' : 'warn');
  return selected && selectedMatches
    ? { stage: 'ok', selected, optionCount: menu.options.length, matchCount: matches.length }
    : {
        stage: 'not_retained', selected: '', optionCount: menu.options.length, matchCount: matches.length,
        reason: 'The employer dropdown did not retain the selected suggestion. Maxer left the field unchanged.'
      };
}

async function ensureInternationalPhoneCountry(
  page: BrowserPage,
  locator: BrowserLocator,
  confirmedCountry: string
): Promise<{ code: string; dialCode: string } | null> {
  const widgetSelector = await locator.evaluate((element) => {
    const id = element.getAttribute('data-intl-tel-input-id') ?? '';
    return /^\d{1,4}$/.test(id)
      ? '.iti:has(input[data-intl-tel-input-id="' + id + '"]) .iti__selected-country'
      : '';
  });
  if (!widgetSelector) return null;
  const countryButton = page.locator(widgetSelector);
  if (await countryButton.count() !== 1) return null;
  const readSelectedCountry = () => locator.evaluate((element) => {
    const button = element.closest('.iti')?.querySelector('.iti__selected-country');
    const flag = button?.querySelector('.iti__flag');
    const countryClass = Array.from(flag?.classList ?? []).find((name) => /^iti__[a-z]{2}$/.test(name));
    return { hasButton: Boolean(button), code: countryClass?.slice(5) ?? '' };
  });
  let selected = await readSelectedCountry();
  if (!selected.hasButton) return null;

  const expectedCountry = normalizeApplicationCountryOption(confirmedCountry);
  let countries: Array<{ label: string; code: string; dialCode: string }> = [];
  if (expectedCountry) {
    const list = page.locator('.iti__country-list:visible');
    if (!(await list.count())) {
      await countryButton.click({ timeout: 1500 });
      await new Promise((resolve) => setTimeout(resolve, 120));
    }
    countries = await page.locator('.iti__country[data-country-code]').evaluateAll((elements) =>
      elements.flatMap((element) => {
        const option = element as HTMLElement;
        if (option.getClientRects().length === 0 || getComputedStyle(option).visibility === 'hidden' ||
            getComputedStyle(option).display === 'none' || option.closest('[aria-hidden="true"]')) return [];
        const label = option.querySelector('.iti__country-name')?.textContent?.trim() ?? '';
        const code = option.getAttribute('data-country-code') ?? '';
        const dialCode = option.getAttribute('data-dial-code') ?? '';
        return label && /^[a-z]{2}$/.test(code) && /^\d{1,4}$/.test(dialCode)
          ? [{ label, code, dialCode }]
          : [];
      }).slice(0, 300)
    );
    const matches = countries.filter((country) => normalizeApplicationCountryOption(country.label) === expectedCountry);
    if (matches.length !== 1) {
      await countryButton.click({ timeout: 1500 }).catch(() => undefined);
      return null;
    }
    const target = matches[0]!;
    if (selected.code !== target.code) {
      const countryOption = page.locator('.iti__country[data-country-code="' + target.code + '"]');
      if (await countryOption.count() !== 1 || !(await countryOption.isVisible())) {
        await countryButton.click({ timeout: 1500 }).catch(() => undefined);
        return null;
      }
      await countryOption.click({ timeout: 1500 });
      await new Promise((resolve) => setTimeout(resolve, 100));
      selected = await readSelectedCountry();
    } else {
      await countryButton.click({ timeout: 1500 }).catch(() => undefined);
    }
    if (selected.code !== target.code) return null;
  }

  if (!selected.code) return null;
  const dialCode = countries.find((country) => country.code === selected.code)?.dialCode ??
    await page.locator('.iti__country[data-country-code="' + selected.code + '"]')
      .evaluate((element) => element.getAttribute('data-dial-code') ?? '').catch(() => '');
  return /^\d{1,4}$/.test(dialCode) ? { code: selected.code, dialCode } : null;
}
function parsePhoneExtension(value: string): string {
  return /(?:\s|(?<=\d))(?:ext\.?|extension|x|#)\s*(\d{1,32})$/i.exec(value.trim())?.[1] ?? '';
}

function phoneNumberWithoutExtension(value: string): string {
  return value.trim().replace(/\s*(?:ext\.?|extension|x|#)\s*\d{1,32}$/i, '').trim();
}

export function parseInternationalPhoneValue(value: string, selectedDialCode: string): {
  e164: string;
  nationalNumber: string;
  extension?: string;
} | null {
  const extension = parsePhoneExtension(value);
  if (extension.length > 10) return null;
  const parsed = validateInternationalProfilePhone(phoneNumberWithoutExtension(value), selectedDialCode);
  return parsed ? { e164: parsed.e164, nationalNumber: parsed.nationalNumber, ...(extension ? { extension } : {}) } : null;
}

export function validateInternationalPhoneValue(value: string, selectedDialCode: string): boolean {
  return parseInternationalProfilePhone(phoneNumberWithoutExtension(value), selectedDialCode)?.valid === true;
}
function phoneWidgetNationalValue(value: string, dialCode: string): string | null {
  return parseInternationalPhoneValue(value, dialCode)?.nationalNumber ?? null;
}

function confirmedProfileReadbackMatches(field: ConfirmedProfileField, expected: string, actual: string): boolean {
  const normalizedExpected = expected.trim();
  const normalizedActual = actual.trim();
  if (!normalizedExpected || !normalizedActual) return false;
  if (field === 'phone') return normalizedExpected.replace(/\D/g, '') === normalizedActual.replace(/\D/g, '');
  if (field === 'email') return normalizedExpected.toLowerCase() === normalizedActual.toLowerCase();
  return normalizedExpected === normalizedActual;
}

export interface GreenhouseSchemaField {
  name: string;
  label: string;
  type: string;
  required: boolean;
  options: string[];
}

export interface GreenhouseApplicationSchema {
  fields: GreenhouseSchemaField[];
  questionCount: number;
  locationQuestionCount: number;
  complianceQuestionCount: number;
  demographicQuestionCount: number;
}

export function parseGreenhouseJobBoardSchema(payload: unknown): GreenhouseApplicationSchema | null {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const data = payload as Record<string, unknown>;
  const fields = new Map<string, GreenhouseSchemaField>();
  let questionCount = 0;
  let locationQuestionCount = 0;
  let complianceQuestionCount = 0;
  let demographicQuestionCount = 0;

  const addQuestions = (
    value: unknown,
    section: 'questions' | 'location' | 'compliance' | 'demographics'
  ): void => {
    const objectValue = value && typeof value === 'object' && !Array.isArray(value)
      ? value as Record<string, unknown>
      : null;
    const entries = Array.isArray(value)
      ? value
      : Array.isArray(objectValue?.questions)
        ? objectValue.questions
        : objectValue && Array.isArray(objectValue.fields)
          ? [objectValue]
          : [];
    for (const entry of entries.slice(0, 200)) {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
      const question = entry as Record<string, unknown>;
      const label = typeof question.label === 'string' ? question.label.trim().slice(0, 400) : '';
      const required = question.required === true;
      if (section === 'questions') questionCount += 1;
      else if (section === 'location') locationQuestionCount += 1;
      else if (section === 'compliance') complianceQuestionCount += 1;
      else demographicQuestionCount += 1;
      if (!Array.isArray(question.fields)) continue;
      for (const rawField of question.fields.slice(0, 20)) {
        if (!rawField || typeof rawField !== 'object' || Array.isArray(rawField)) continue;
        const field = rawField as Record<string, unknown>;
        const name = typeof field.name === 'string' && /^[a-zA-Z0-9_\[\].-]{1,160}$/.test(field.name)
          ? field.name
          : '';
        if (!name) continue;
        const options = Array.isArray(field.values)
          ? field.values.flatMap((option) => {
              if (!option || typeof option !== 'object' || Array.isArray(option)) return [];
              const optionLabel = (option as Record<string, unknown>).label;
              return typeof optionLabel === 'string' && optionLabel.trim()
                ? [optionLabel.trim().slice(0, 200)]
                : [];
            }).slice(0, 100)
          : [];
        const existing = fields.get(name);
        if (existing) {
          existing.required ||= required;
          if (!existing.label && label) existing.label = label;
          for (const option of options) {
            if (!existing.options.includes(option) && existing.options.length < 100) existing.options.push(option);
          }
        } else {
          fields.set(name, {
            name,
            label,
            type: typeof field.type === 'string' ? field.type.slice(0, 80) : '',
            required,
            options: [...new Set(options)]
          });
        }
      }
    }
  };

  addQuestions(data.questions, 'questions');
  addQuestions(data.location_questions, 'location');
  addQuestions(data.compliance, 'compliance');
  addQuestions(data.compliance_questions, 'compliance');
  addQuestions(data.demographic_questions, 'demographics');
  return fields.size || questionCount || locationQuestionCount || complianceQuestionCount || demographicQuestionCount
    ? {
        fields: [...fields.values()],
        questionCount,
        locationQuestionCount,
        complianceQuestionCount,
        demographicQuestionCount
      }
    : null;
}

export function resolveGreenhouseBoardJobIdentifiers(value: string): { boardToken: string; jobId: string } | null {
  if (!value || value.length > 2048) return null;
  let url: URL;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
      !['job-boards.greenhouse.io', 'boards.greenhouse.io'].includes(url.hostname.toLowerCase())) return null;

  let boardToken = url.searchParams.get('for') ?? '';
  let jobId = url.searchParams.get('token') ?? '';
  const segments = url.pathname.split('/').filter(Boolean);
  if (segments.length === 2 && segments[0] === 'embed' && segments[1] === 'job_app') {
    // Embedded applications identify the board/job with query parameters.
  } else if (segments.length === 3 && segments[1] === 'jobs') {
    boardToken = segments[0] ?? '';
    jobId = segments[2] ?? '';
  } else {
    return null;
  }
  if (!/^[a-z0-9_-]{1,80}$/i.test(boardToken) || !/^\d{1,16}$/.test(jobId)) return null;
  return { boardToken, jobId };
}

const GREENHOUSE_SCHEMA_CACHE = new Map<string, { expiresAt: number; schema: GreenhouseApplicationSchema | null }>();

async function loadGreenhouseApplicationSchema(
  page: BrowserPage,
  provider: BrowserProvider
): Promise<GreenhouseApplicationSchema | null> {
  if (provider !== 'greenhouse') return null;
  let currentUrl: URL;
  try { currentUrl = new URL(await page.url()); } catch { return null; }
  const identifiers = resolveGreenhouseBoardJobIdentifiers(currentUrl.toString());
  if (!identifiers) return null;
  const { boardToken, jobId } = identifiers;

  const cacheKey = boardToken.toLowerCase() + '/' + jobId;
  const cached = GREENHOUSE_SCHEMA_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.schema;

  const requestUrl = 'https://boards-api.greenhouse.io/v1/boards/' +
    encodeURIComponent(boardToken) + '/jobs/' + encodeURIComponent(jobId) + '?questions=true';
  try {
    const response = await fetch(requestUrl, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
      redirect: 'error'
    });
    if (!response.ok) {
      GREENHOUSE_SCHEMA_CACHE.set(cacheKey, { expiresAt: Date.now() + 30_000, schema: null });
      recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema request unavailable', {
        httpStatus: response.status
      }, 'warn');
      return null;
    }
    const maximumBytes = 1_000_000;
    const declaredLength = Number(response.headers.get('content-length') ?? 0);
    if (Number.isFinite(declaredLength) && declaredLength > maximumBytes) {
      recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema response exceeded size limit', {}, 'warn');
      return null;
    }
    const reader = response.body?.getReader();
    if (!reader) return null;
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > maximumBytes) {
          await reader.cancel().catch(() => undefined);
          recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema response exceeded size limit', {}, 'warn');
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const body = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
    const schema = parseGreenhouseJobBoardSchema(JSON.parse(body) as unknown);
    GREENHOUSE_SCHEMA_CACHE.set(cacheKey, { expiresAt: Date.now() + 5 * 60_000, schema });
    if (GREENHOUSE_SCHEMA_CACHE.size > 100) {
      const firstKey = GREENHOUSE_SCHEMA_CACHE.keys().next().value;
      if (firstKey) GREENHOUSE_SCHEMA_CACHE.delete(firstKey);
    }
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema shadow scan completed', {
      questionCount: schema?.questionCount ?? 0,
      locationQuestionCount: schema?.locationQuestionCount ?? 0,
      complianceQuestionCount: schema?.complianceQuestionCount ?? 0,
      demographicQuestionCount: schema?.demographicQuestionCount ?? 0,
      fieldCount: schema?.fields.length ?? 0,
      requiredFieldCount: schema?.fields.filter((field) => field.required).length ?? 0
    });
    return schema;
  } catch (error) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema request failed', {
      errorType: error instanceof Error ? error.name : 'unknown'
    }, 'warn');
    GREENHOUSE_SCHEMA_CACHE.set(cacheKey, { expiresAt: Date.now() + 30_000, schema: null });
    return null;
  }
}

export async function getApplicationBrowserQuestions(applicationId: string): Promise<BrowserApplicationQuestion[]> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before reviewing its questions.', 409);
  }
  try { requireApplicationCapability(applicationId, 'screening'); }
  catch (error) { throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Screening review is not permitted.', 403); }
  await requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Question review was stopped.', 409);
  }

  const fieldSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const pageUrl = (await session.page.url()).split('#', 1)[0]!;
  const mutationVersion = await session.page.getMutationVersion?.().catch(() => null) ?? null;
  const cachedQuestions = session.questionCache;
  if (mutationVersion && cachedQuestions?.pageUrl === pageUrl &&
      cachedQuestions.selector === fieldSelector && cachedQuestions.mutationVersion === mutationVersion) {
    return cachedQuestions.questions;
  }
  const schema = await loadGreenhouseApplicationSchema(session.page, session.details.provider);
  const controls = await session.page.locator(fieldSelector).evaluateAll((elements, selector) => {
    const helper = window.__maxerBrowserPageHelpers;
    const scannedControls = helper?.scanControls(selector) ?? elements;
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

      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const ariaLabelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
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
      const choices = control instanceof HTMLSelectElement
        ? Array.from(control.options).filter((option) => !option.disabled)
          .map((option) => option.label || option.textContent || '')
        : [];
      const rawRole = control.getAttribute('role') ?? '';
      const hasComboboxSignals = control instanceof HTMLInputElement && control.type === 'text' && (
        Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
        ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
        Boolean(control.closest('[class*="select__container"], [class*="select__control"], [class*="select__input"], [data-testid*="select"], [data-automation-id*="select"]'))
      );
      const role = rawRole === 'combobox' || (!rawRole && hasComboboxSignals) ? 'combobox' : rawRole;
      const selectedValue = role === 'combobox' ? Array.from(control.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]')?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
          .map((item) => (item.textContent ?? '').trim()).filter(Boolean).join(', ') : '';
      const phoneCountry = role === 'combobox' && groupLabel?.trim().toLowerCase() === 'phone' &&
        /\bcountry\b/i.test([labels.join(' '), ariaLabelledBy].join(' '));
      if (phoneCountry && selectedValue) return [];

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
        label: [fieldMetadata?.label, ariaDescribedBy, ariaDescription, containerDescription, labels.join(' '), associatedLabel, ariaLabelledBy, containerLabel].filter(Boolean).join(' ')
          .filter(Boolean).join(' ').replace(/\s+/g, ' ').trim(),
        labels,
        ariaLabel: control.getAttribute('aria-label') ?? ariaLabelledBy,
        placeholder: control.getAttribute('placeholder') ?? '',
        groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel,
        groupName: name || (isChoice ? group?.id : '') || id,
        optionLabel: isChoice ? labels.join(' ') || control.getAttribute('aria-label') || ariaLabelledBy : '',
        selectedValue,
        choices,
        multiple: control instanceof HTMLSelectElement ? control.multiple : control.getAttribute('aria-multiselectable') === 'true',
        required: fieldMetadata?.required || control.required || control.getAttribute('aria-required') === 'true' ||
          container?.getAttribute('aria-required') === 'true' ||
          Boolean(container?.querySelector('[data-automation-id="requiredIndicator"], [data-testid*="required"], [data-test*="required"], [data-qa*="required"], .required-indicator, .field-required')),
        answered: isChoice ? control instanceof HTMLInputElement && control.checked
          : role === 'combobox' ? Boolean(selectedValue) : control.value.trim().length > 0
      }];
    });
  }, fieldSelector);

  if (schema) {
    let schemaMatches = 0;
    for (const control of controls) {
      const names = [control.name, control.id].filter(Boolean);
      const matches = schema.fields.filter((field) => names.includes(field.name));
      if (matches.length !== 1) continue;
      const schemaField = matches[0]!;
      control.required ||= schemaField.required;
      if (!control.choices?.length && schemaField.options.length) control.choices = schemaField.options;
      if (schemaField.options.length && control.tagName === 'input' && control.type === 'text') {
        control.role = 'combobox';
      }
      schemaMatches += 1;
    }
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Greenhouse schema matched DOM controls', {
      matchedControls: schemaMatches,
      scannedControls: controls.length
    });
  }

  const questions = buildBrowserApplicationQuestions(controls, session.details.employerName);
  const afterMutationVersion = await session.page.getMutationVersion?.().catch(() => null) ?? null;
  if (mutationVersion && afterMutationVersion === mutationVersion) {
    session.questionCache = { pageUrl, selector: fieldSelector, mutationVersion, questions };
  } else {
    session.questionCache = null;
  }
  return questions;
}


export type BrowserReviewFieldStatus = 'populated' | 'empty' | 'manual-review';

export interface BrowserReviewField {
  label: string;
  type: string;
  required: boolean;
  status: BrowserReviewFieldStatus;
  invalid?: boolean;
  value?: string;
  valueFingerprint?: string;
}

export interface BrowserReviewAttachmentField {
  label: string;
  required: boolean;
  files: Array<{ name: string; sizeBytes: number; contentType: string }>;
}

export interface BrowserFinalApplicationReview {
  formModel: ApplicationFormModel | null;
  fillPlan: ApplicationFillPlan | null;
  employerName: string;
  role: string;
  pageUrl: string;
  reviewedAt: string;
  fields: BrowserReviewField[];
  evidence: BrowserFieldEvidenceRecord[];
  additionalFieldCount: number;
  attachments: BrowserReviewAttachmentField[];
  submitControlCount: number;
  submitControlIndex: number | null;
  submitControlLabel: string | null;
  submissionPayloadGate: {
    supported: boolean;
    available: boolean;
    method: string | null;
    encoding: string | null;
    fieldCount: number;
    fingerprint: string | null;
    reason: string | null;
    captureAvailable: boolean;
    transport: 'native_form' | 'api' | null;
    actionPath: string | null;
  };
}

export interface BrowserReviewControl extends BrowserFormField {
  required: boolean;
  answered?: boolean;
  valid?: boolean;
  visible?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
}

export function createBrowserReviewValueFingerprint(secretHex: string, value: string): string {
  if (!/^[a-f0-9]{64}$/i.test(secretHex)) throw new Error('The browser review fingerprint key is invalid.');
  return createHmac('sha256', Buffer.from(secretHex, 'hex')).update(value, 'utf8').digest('hex');
}

function browserReviewFieldLabel(control: BrowserReviewControl): string {
  const type = control.type.toLowerCase();
  if (type === 'radio' || type === 'checkbox') {
    return cleanQuestionText(control.groupLabel || control.label || control.ariaLabel || 'Unlabeled choice');
  }
  if (control.role === 'combobox' && control.groupLabel?.trim().toLowerCase() === 'phone' &&
      /\bcountry\b/i.test([control.label, control.ariaLabel].filter(Boolean).join(' '))) return 'Phone country';
  return cleanQuestionText(
    control.ariaLabel ||
    control.label ||
    control.placeholder ||
    humanizeQuestionName(control.name || control.id) ||
    'Unlabeled field'
  ) || 'Unlabeled field';
}

function buildBrowserReviewValueFingerprints(
  controls: readonly BrowserReviewControl[],
  secretHex: string
): Map<number, string> {
  const fingerprints = new Map<number, string>();
  const choices = new Map<string, { indexes: number[]; selected: string[] }>();

  for (const [index, control] of controls.entries()) {
    const tagName = control.tagName.toLowerCase();
    const type = control.type.toLowerCase();
    if (control.visible === false || control.disabled || control.readOnly ||
        !['input', 'textarea', 'select'].includes(tagName) ||
        (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type))) {
      continue;
    }

    if (type === 'radio' || type === 'checkbox') {
      const label = browserReviewFieldLabel(control);
      const grouped = Boolean((control.groupName || control.name) && control.groupLabel);
      const key = grouped
        ? `choice:${type}:${control.groupName || control.name}:${label}`
        : `choice:${type}:${control.name || control.id || index}:${index}`;
      const group = choices.get(key) ?? { indexes: [], selected: [] };
      group.indexes.push(index);
      if (control.answered) {
        group.selected.push(JSON.stringify([control.optionLabel || control.label || '', control.value ?? '']));
      }
      choices.set(key, group);
      continue;
    }

    const value = control.role === 'combobox' ? control.selectedValue ?? '' : control.value ?? '';
    fingerprints.set(index, createBrowserReviewValueFingerprint(
      secretHex,
      JSON.stringify([tagName, type, value])
    ));
  }

  for (const [key, group] of choices) {
    const fingerprint = createBrowserReviewValueFingerprint(
      secretHex,
      JSON.stringify([key, group.selected.sort()])
    );
    for (const index of group.indexes) fingerprints.set(index, fingerprint);
  }
  return fingerprints;
}

export function buildBrowserReviewFields(
  controls: readonly BrowserReviewControl[],
  populatedStandardFields: ReadonlySet<number>,
  standardFieldValues: ReadonlyMap<number, string> = new Map(),
  maxFields = 60,
  valueFingerprints: ReadonlyMap<number, string> = new Map()
): BrowserReviewField[] {
  const fields = new Map<string, BrowserReviewField>();
  for (const [index, control] of controls.entries()) {
    const tagName = control.tagName.toLowerCase();
    const type = control.type.toLowerCase();
    if (control.visible === false || control.disabled || control.readOnly) continue;
    if (!['input', 'textarea', 'select'].includes(tagName)) continue;
    if (tagName === 'input' && ['hidden', 'submit', 'button', 'reset', 'file', 'image', 'password'].includes(type)) continue;

    const standardField = classifyConfirmedProfileField(control);
    const label = browserReviewFieldLabel(control);
    const isChoice = (type === 'radio' || type === 'checkbox') &&
      Boolean(control.groupName || control.name) && Boolean(control.groupLabel);
    const selected = control.answered === true;
    const field: BrowserReviewField = {
      label,
      type: tagName === 'input' ? type : tagName,
      required: control.required,
      status: standardField
        ? (populatedStandardFields.has(index) || selected) && control.valid !== false ? 'populated' : 'empty'
        : isChoice
          ? selected ? 'manual-review' : control.required ? 'empty' : 'manual-review'
          : control.answered === false || control.valid === false ? 'empty' : 'manual-review',
      invalid: control.valid === false,
      ...(standardField && standardFieldValues.has(index) ? { value: standardFieldValues.get(index)!.slice(0, 500) } : {}),
      ...(valueFingerprints.has(index) ? { valueFingerprint: valueFingerprints.get(index)! } : {})
    };
    const groupKey = isChoice
      ? 'choice:' + type + ':' + (control.groupName || control.name) + ':' + label
      : tagName + ':' + (control.name || control.id || index) + ':' + index;
    const existing = fields.get(groupKey);
    if (!existing) fields.set(groupKey, field);
    else {
      existing.required ||= control.required;
      existing.invalid ||= control.valid === false;
      if (selected) existing.status = standardField ? 'populated' : 'manual-review';
    }
    if (fields.size >= maxFields) break;
  }
  return [...fields.values()];
}

export function findMissingRequiredGreenhouseSchemaFields(
  schema: GreenhouseApplicationSchema | null,
  controls: readonly Pick<BrowserReviewControl, 'name' | 'id'>[]
): GreenhouseSchemaField[] {
  if (!schema) return [];
  return schema.fields.filter((field) => field.required && !controls.some((control) =>
    control.name === field.name || control.id === field.name
  ));
}

export async function getBrowserFinalApplicationReview(applicationId: string): Promise<BrowserFinalApplicationReview> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before reviewing it.', 409);
  }
  await requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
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
    if (matches.length === 1) control.required ||= matches[0]!.required;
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

  const attachmentInputs = (await inspectEmployerFileInputs(session.page)).slice(0, 20);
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
  const submitControlIndex = visibleSubmitControls.length === 1 && visibleSubmitControls[0]!.enabled
    ? visibleSubmitControls[0]!.index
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
            captureAvailable: false,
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
    submitControlLabel: visibleSubmitControls.length === 1 ? visibleSubmitControls[0]!.label : null,
    submissionPayloadGate
  };
}


export async function captureBrowserApiSubmissionPayload(applicationId: string): Promise<{
  method: string;
  encoding: string;
  fieldCount: number;
  fingerprint: string;
}> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId ||
      (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before capturing its API payload.', 409);
  }
  try { requireApplicationCapability(applicationId, 'submit'); }
  catch (error) {
    throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Submission permission is not enabled.', 403);
  }
  await requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The active browser is not on the exact permitted employer host.', 403);
  }
  const submissionSpec = getApplicationAdapterSubmissionSpec(session.details.provider);
  if (!submissionSpec.apiCapture.enabled || !submissionSpec.apiCapture.sameOriginOnly ||
      !submissionSpec.apiCapture.exactRawBody || !submissionSpec.apiCapture.requiresSeparateUserAttestation) {
    throw new BrowserAssistanceError('The selected adapter does not permit the generic single-request API capture path. Submit manually.', 409);
  }
  const review = await getBrowserFinalApplicationReview(applicationId);
  if (review.submitControlCount !== 1 || review.submitControlIndex === null) {
    throw new BrowserAssistanceError('A single enabled employer Submit application control is required before API payload capture.', 409);
  }
  if (!review.submissionPayloadGate.captureAvailable) {
    throw new BrowserAssistanceError(review.submissionPayloadGate.reason ?? 'API payload capture is not available for this employer page.', 409);
  }

  await session.page.armSubmissionPayloadCapture(session.submissionPayloadKey);
  try {
    await session.page.locator('form button[type="submit"], form input[type="submit"]')
      .nth(review.submitControlIndex)
      .click({ timeout: 2500 });
  } catch {
    throw new BrowserAssistanceError('The employer Submit control could not be activated for blocked API payload capture. No request was approved for transmission.', 409);
  }
  const result = await session.page.waitForSubmissionPayloadGate(7000);
  const snapshot = session.page.getCapturedSubmissionPayloadSnapshot();
  if (result.status !== 'captured' || !snapshot) {
    throw new BrowserAssistanceError(result.reason ?? 'Maxer could not capture exactly one supported API request. The request was blocked; finish manually.', 409);
  }
  session.submissionPayloadSnapshot = snapshot;
  return {
    method: snapshot.method,
    encoding: snapshot.enctype,
    fieldCount: snapshot.entries.length,
    fingerprint: snapshot.fingerprint
  };
}

export async function submitReviewedBrowserApplication(
  applicationId: string,
  expectedHost: string,
  expectedPageUrl: string,
  expectedControlIndex: number,
  expectedReview: Pick<BrowserFinalApplicationReview, 'fields' | 'evidence' | 'attachments' | 'additionalFieldCount' | 'submitControlCount' | 'submitControlIndex' | 'submitControlLabel' | 'submissionPayloadGate'>
): Promise<{ clicked: true; confirmed: boolean; result: 'success_signal' | 'outcome_uncertain'; pageUrl: string }> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before submitting.', 409);
  }
  const adapter = requireApplicationCapability(applicationId, 'submit');
  if (adapter.host !== expectedHost || adapter.platformId !== session.details.provider) {
    throw new BrowserAssistanceError('The workspace submission grant is no longer enabled or the employer host no longer matches this application.', 403);
  }
  await requireRunningBrowserSession(session);
  const currentUrl = new URL(await session.page.url());
  if (currentUrl.protocol !== 'https:' || currentUrl.hostname.toLowerCase() !== expectedHost ||
      session.details.host !== expectedHost || !isPermittedBrowserRequestUrl(currentUrl.toString(), session.details.provider, expectedHost)) {
    throw new BrowserAssistanceError('Submission was blocked because the browser no longer matches the exact employer host.', 403);
  }
  if (currentUrl.origin + currentUrl.pathname !== expectedPageUrl) {
    throw new BrowserAssistanceError('The employer application page changed after approval. Review it again before submitting.', 409);
  }
  const review = await getBrowserFinalApplicationReview(applicationId);
  if (review.submitControlCount !== 1 || review.submitControlIndex !== expectedControlIndex ||
      JSON.stringify(review.fields) !== JSON.stringify(expectedReview.fields) ||
      JSON.stringify(review.evidence) !== JSON.stringify(expectedReview.evidence) ||
      JSON.stringify(review.attachments) !== JSON.stringify(expectedReview.attachments) ||
      review.additionalFieldCount !== expectedReview.additionalFieldCount ||
      review.submitControlLabel !== expectedReview.submitControlLabel) {
    throw new BrowserAssistanceError('The employer form or selected attachments changed after approval. Review the current page again.', 409);
  }
  const payloadSnapshot = session.submissionPayloadSnapshot;
  if (!review.submissionPayloadGate.supported || !review.submissionPayloadGate.available ||
      !expectedReview.submissionPayloadGate.supported || !expectedReview.submissionPayloadGate.available ||
      !payloadSnapshot ||
      review.submissionPayloadGate.fingerprint !== expectedReview.submissionPayloadGate.fingerprint ||
      payloadSnapshot.fingerprint !== expectedReview.submissionPayloadGate.fingerprint) {
    throw new BrowserSubmissionPayloadRejectedError(
      'The outgoing form payload no longer matches the reviewed application or cannot be inspected. No submission request was sent. Reload the employer form, review it again, or submit manually.'
    );
  }
  const selector = 'form button[type="submit"], form input[type="submit"]';
  const control = session.page.locator(selector).nth(expectedControlIndex);
  const submitReady = await control.evaluate((element) => {
    const button = element as HTMLButtonElement | HTMLInputElement;
    const label = (button instanceof HTMLInputElement ? button.value : button.innerText).replaceAll('\n', ' ').replaceAll('\r', ' ').trim();
    return /^submit (?:my |your )?application$/i.test(label) &&
      !button.disabled && button.getClientRects().length > 0;
  });
  if (!submitReady) throw new BrowserAssistanceError('The expected employer submit control is no longer available.', 409);
  const beforeSubmitInspection = await session.page.inspect();
  await session.page.armSubmissionPayloadGate(payloadSnapshot, session.submissionPayloadKey);
  const payloadGatePromise = session.page.waitForSubmissionPayloadGate(8000);
  try {
    await control.click({ timeout: 2000 });
  } catch {
    // A matching intercepted request is authoritative even if the click action subsequently reports an error.
  }
  const payloadGate = await payloadGatePromise;
  if (payloadGate.status === 'rejected') {
    throw new BrowserSubmissionPayloadRejectedError(
      payloadGate.reason ?? 'Maxer blocked the outgoing request because it did not match the reviewed form. No submission request was sent.'
    );
  }
  if (payloadGate.status !== 'matched') {
    throw new BrowserAssistanceError(
      payloadGate.reason ?? 'The browser could not confirm whether the employer received the application. Verify directly with the employer.',
      503
    );
  }
  const confirmationStartedAt = Date.now();
  const confirmationDeadline = confirmationStartedAt + 10_000;
  let confirmationAttempts = 0;
  let confirmationUiSignals = 0;
  let submissionResponseStatus: number | null = null;
  let lastPageUrl = expectedPageUrl;
  let successSignal = false;
  while (Date.now() < confirmationDeadline) {
    confirmationAttempts += 1;
    try {
      const result = await session.page.inspect();
      const after = new URL(result.url);
      lastPageUrl = after.origin + after.pathname;
      const confirmationCopy = /thank you for applying|application (?:has been )?submitted|successfully submitted|successfully applied|we received your application|application received|your application was received/i;
      const newConfirmationCopy = confirmationCopy.test(result.text) && !confirmationCopy.test(beforeSubmitInspection.text);
      const confirmationPath = /(?:confirmation|thank-you|application-received|submission-success)/i.test(after.pathname);
      const formDisappeared = beforeSubmitInspection.applicationFormVisible === true &&
        result.applicationFormVisible === false;
      confirmationUiSignals = Number(newConfirmationCopy) + Number(confirmationPath) + Number(formDisappeared);
      submissionResponseStatus = result.submissionResponseStatus ?? null;
      const successfulResponse = submissionResponseStatus !== null &&
        submissionResponseStatus >= 200 && submissionResponseStatus < 300;
      successSignal = confirmationUiSignals >= 2 || (confirmationUiSignals >= 1 && successfulResponse);
      if (successSignal) break;
    } catch {
      if (await session.page.isClosed().catch(() => true)) break;
    }
    const remainingMs = confirmationDeadline - Date.now();
    if (remainingMs > 0) {
      await session.page.waitForSubmissionUiChange(
        beforeSubmitInspection.url,
        beforeSubmitInspection.text,
        Math.min(2500, remainingMs)
      );
    }
  }
  const finalPayloadGate = await session.page.waitForSubmissionPayloadGate(1000);
  if (finalPayloadGate.status !== 'matched') {
    throw new BrowserAssistanceError(
      finalPayloadGate.reason ?? 'The browser could not confirm that only the reviewed application request was released. Verify directly with the employer.',
      503
    );
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'employer submission confirmation checked', {
    confirmed: successSignal,
    attempts: confirmationAttempts,
    elapsedMs: Date.now() - confirmationStartedAt,
    pageChanged: lastPageUrl !== expectedPageUrl,
    uiSignalCount: confirmationUiSignals,
    submissionResponseStatus
  }, successSignal ? 'info' : 'warn');
  return {
    clicked: true,
    confirmed: successSignal,
    result: successSignal ? 'success_signal' : 'outcome_uncertain',
    pageUrl: lastPageUrl
  };
}

export interface BrowserAutofillResult {
  filledCount: number;
  fields: ConfirmedProfileField[];
  verifiedFields: string[];
  skipped: Array<{ field: string; reason: string }>;
  evidence: BrowserFieldEvidenceRecord[];
}


interface ApplicationUploadDocument {
  role: 'resume' | 'coverLetter' | 'attachment';
  filename: string;
  contentType: string;
  bytes: Buffer;
}

interface EmployerFileInput {
  index: number;
  id: string;
  name: string;
  testId: string;
  automationId: string;
  label: string;
  accessibleLabel: string;
  contextText: string;
  hasRemoveAction: boolean;
  uploadPending: boolean;
  uploadError: string;
  uploadErrorCategory: string;
  accept: string;
  advertisedFormats: string[];
  multiple: boolean;
  hasFiles: boolean;
  files: Array<{ name: string; size: number; contentType: string }>;
  disabled: boolean;
  required: boolean;
  visible: boolean;
  triggerVisible: boolean;
  helpPresent: boolean;
  advertisedMaxBytes: number | null;
  advertisedMaxCount: number | null;
  describedByCount: number;
  ariaInvalid: boolean;
  nativeValid: boolean;
  hasProgressIndicator: boolean;
  progressPercent: number | null;
}

function employerFileInputIdentity(input: Pick<EmployerFileInput, 'id' | 'name' | 'testId' | 'automationId' | 'label'>): string {
  return [input.id, input.name, input.testId, input.automationId, input.label]
    .map((value) => value.trim().toLowerCase())
    .join('\u0000');
}

export function isEmployerFileInputAvailable(
  input: Pick<EmployerFileInput, 'disabled' | 'hasFiles' | 'hasRemoveAction' | 'contextText'>,
  knownFilenames: readonly string[],
  alreadyVerified = false
): boolean {
  const context = input.contextText.toLowerCase();
  const filenameVisible = knownFilenames.some((filename) => filename.trim() && context.includes(filename.toLowerCase()));
  return !input.disabled && !input.hasFiles && !input.hasRemoveAction && !filenameVisible && !alreadyVerified;
}

export function resolveEmployerAttachmentReviewFiles(
  inputFiles: readonly { name: string; size: number; contentType: string }[],
  verifiedFiles: readonly { name: string; sizeBytes: number; contentType: string }[],
  verifiedAttachmentStillVisible: boolean
): Array<{ name: string; sizeBytes: number; contentType: string }> {
  if (inputFiles.length) return inputFiles.map((file) => ({ name: file.name, sizeBytes: file.size, contentType: file.contentType }));
  return verifiedAttachmentStillVisible ? [...verifiedFiles] : [];
}

async function inspectEmployerFileInputs(page: BrowserPage): Promise<EmployerFileInput[]> {
  return page.locator('input[type="file"]').evaluateAll((elements) =>
    elements.map((element, index) => {
      const input = element as HTMLInputElement;
      const explicitLabels = Array.from(document.querySelectorAll('label'))
        .filter((label) => label.htmlFor === input.id && Boolean(input.id))
        .map((label) => label.textContent ?? '');
      const labelledBy = (input.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '');
      const describedByIds = (input.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean);
      const helpText = describedByIds.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const fieldContainer = input.closest('label, fieldset, [role="group"], [data-automation-id="formField"], [data-testid="field"], [data-test="field"], [data-field]');
      const context = fieldContainer?.textContent ?? [
        input.parentElement?.textContent,
        input.parentElement?.parentElement?.textContent,
        input.parentElement?.parentElement?.parentElement?.textContent
      ].filter((value): value is string => Boolean(value) && value!.length <= 1200)
        .find((value) => /\b(resume|cv|cover letter|supporting document|additional document|portfolio|transcript|certification|upload|attach)\b/i.test(value)) ?? '';
      const files = Array.from(input.files ?? []).slice(0, 10).map((file) => ({
        name: file.name.slice(0, 200),
        size: file.size,
        contentType: file.type.slice(0, 120)
      }));
      const accessibleLabel = [
        input.name, input.id, input.getAttribute('data-testid'), input.getAttribute('data-automation-id'),
        input.getAttribute('aria-label'), ...explicitLabels, ...labelledBy
      ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      let uploadContainer: HTMLElement | null = input.parentElement;
      let hasRemoveAction = false;
      for (let ancestor = input.parentElement, depth = 0; ancestor && depth < 7; ancestor = ancestor.parentElement, depth += 1) {
        const removeControl = Array.from(ancestor.querySelectorAll('button, [role="button"], a')).find((control) => {
          const label = [
            control.textContent,
            control.getAttribute('aria-label'),
            control.getAttribute('title')
          ].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
          const style = getComputedStyle(control);
          return /\b(remove|delete)\b/i.test(label) &&
            control.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
        });
        if (removeControl) {
          uploadContainer = ancestor;
          hasRemoveAction = true;
          break;
        }
      }
      const contextText = ((hasRemoveAction ? uploadContainer?.innerText : context) ?? context).replace(/\s+/g, ' ').trim().slice(0, 1600);
      const globalAlerts = Array.from(document.querySelectorAll('[role="alert"], [aria-live="assertive"], [data-testid*="error"], [class*="error"]'))
        .filter((node) => node.getClientRects().length > 0 && getComputedStyle(node).visibility !== 'hidden' &&
          getComputedStyle(node).display !== 'none')
        .map((node) => node.textContent ?? '')
        .filter((text) => /\b(upload|file|resume|document|attachment)\b/i.test(text))
        .slice(0, 5);
      const constraintText = [helpText, context, contextText, ...globalAlerts].filter(Boolean).join(' ');
      const advertisedFormats = [...new Set([
        ...Array.from((input.accept ?? '').matchAll(/\.([a-z0-9]{2,8})\b/gi)).map((match) => match[1]!.toLowerCase()),
        ...Array.from(constraintText.matchAll(/\b(pdf|docx?|rtf|txt|odt|pages|jpe?g|png|gif)\b/gi)).map((match) => match[1]!.toLowerCase())
      ])].slice(0, 12);
      const uploadPending = /\b(uploading|processing upload|scanning file|upload pending|please wait)\b/i.test(contextText);
      const uploadError = constraintText.match(/(?:upload failed|could not upload|unable to upload|unsupported file type|file type not allowed|file is too large|file exceeds the maximum|maximum file size|invalid file type|file is required|only (?:pdf|docx?|rtf|txt) files?[^.!\n]{0,100})[^.!\n]{0,180}/i)?.[0] ?? '';
      const uploadErrorCategory = !uploadError ? '' :
        /unsupported|invalid file type|type not allowed|only (?:pdf|docx?|rtf|txt)/i.test(uploadError) ? 'unsupported_type' :
        /too large|exceeds|maximum file size/i.test(uploadError) ? 'size_limit' :
        /required/i.test(uploadError) ? 'required' :
        /network|connection|timeout/i.test(uploadError) ? 'network' : 'employer_validation';
      const maxSizeMatch = /(?:max(?:imum)?(?: file)? size|file size limit|up to|limit of|no larger than|less than|per[- ]file limit)(?:\s*(?:is|of|to|:))?\s*(\d+(?:[.,]\d+)?)\s*(bytes?|b|kb|mb|gb|kib|mib|gib)\b/i.exec(constraintText);
      const maxSizeUnit = (maxSizeMatch?.[2] ?? '').toLowerCase();
      const maxSizeMultiplier = maxSizeUnit.endsWith('ib') ? 1024 ** (maxSizeUnit.startsWith('g') ? 3 : maxSizeUnit.startsWith('m') ? 2 : maxSizeUnit.startsWith('k') ? 1 : 0) :
        maxSizeUnit.startsWith('g') ? 1000 ** 3 :
        maxSizeUnit.startsWith('m') ? 1000 ** 2 :
        maxSizeUnit.startsWith('k') ? 1000 : 1;
      const advertisedMaxBytes = maxSizeMatch
        ? Math.round(Number(maxSizeMatch[1]!.replace(',', '.')) * maxSizeMultiplier)
        : null;
      const maxCountMatch = /(?:max(?:imum)?(?: of)?|up to|limit of)\s*(\d+)\s*(?:files?|documents?)\b/i.exec(constraintText);
      const controlStyle = getComputedStyle(input);
      const triggerTargets = new Set<Element>();
      const wrappingLabel = input.closest('label');
      if (wrappingLabel) triggerTargets.add(wrappingLabel);
      for (const label of Array.from(document.querySelectorAll('label')).filter((candidate) => candidate.htmlFor === input.id && Boolean(input.id))) {
        triggerTargets.add(label);
      }
      for (let ancestor = input.parentElement, depth = 0; ancestor && depth < 6; ancestor = ancestor.parentElement, depth += 1) {
        for (const target of Array.from(ancestor.querySelectorAll('button, [role="button"], label'))) triggerTargets.add(target);
      }
      const triggerVisible = Array.from(triggerTargets).some((target) => {
        const label = [target.textContent, target.getAttribute('aria-label'), target.getAttribute('title')].filter(Boolean).join(' ');
        const style = getComputedStyle(target);
        return /\b(upload|attach|choose|browse|select)\b/i.test(label) &&
          target.getClientRects().length > 0 && style.visibility !== 'hidden' && style.display !== 'none';
      });
      const progressElement = Array.from((uploadContainer ?? input.parentElement ?? document.body).querySelectorAll('progress, [role="progressbar"], [aria-busy="true"]'))
        .find((node) => node.getClientRects().length > 0);
      const rawProgressValue = progressElement instanceof HTMLProgressElement ? progressElement.value :
        Number(progressElement?.getAttribute('aria-valuenow') ?? NaN);
      const progressPercent = Number.isFinite(rawProgressValue) && rawProgressValue >= 0 && rawProgressValue <= 100
        ? Math.round(rawProgressValue) : null;
      return {
        index,
        id: input.id,
        name: input.name,
        testId: input.getAttribute('data-testid') ?? '',
        automationId: input.getAttribute('data-automation-id') ?? '',
        label: [accessibleLabel, context].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim().slice(0, 500),
        accessibleLabel,
        contextText,
        hasRemoveAction,
        uploadPending,
        uploadError,
        uploadErrorCategory,
        accept: input.accept ?? '',
        advertisedFormats,
        multiple: input.multiple,
        hasFiles: files.length > 0,
        files,
        disabled: input.disabled,
        required: input.required || input.getAttribute('aria-required') === 'true',
        visible: input.getClientRects().length > 0 && controlStyle.visibility !== 'hidden' && controlStyle.display !== 'none',
        triggerVisible,
        helpPresent: Boolean(helpText.trim()),
        advertisedMaxBytes,
        advertisedMaxCount: maxCountMatch ? Number(maxCountMatch[1]) : null,
        describedByCount: describedByIds.length,
        ariaInvalid: input.getAttribute('aria-invalid') === 'true',
        nativeValid: input.checkValidity(),
        hasProgressIndicator: Boolean(progressElement),
        progressPercent
      };
    })
  );
}

export function hasSuccessfulGreenhouseUploadStorageResponse(
  events: readonly BrowserUploadNetworkDiagnostic[]
): boolean {
  return events.some((event) =>
    /^grnhse-prod-[a-z0-9-]+\.s3(?:[.-][a-z0-9-]+)?\.amazonaws\.com$/i.test(event.host) &&
    event.phase === 'response' &&
    event.routeClass === 'multipart' &&
    event.method.toUpperCase() === 'POST' &&
    ['xhr', 'fetch'].includes(event.resourceType.toLowerCase()) &&
    event.status === 201 &&
    event.requestMime.toLowerCase().split(';', 1)[0] === 'multipart/form-data' &&
    event.responseMime.toLowerCase().split(';', 1)[0] === 'application/xml' &&
    event.responseErrorCategory === null &&
    event.failureCode === null
  );
}

export function isConfirmedGreenhouseUploadAttachment(
  filenameVisible: boolean,
  uploadPending: boolean,
  uploadErrorCategory: string,
  events: readonly BrowserUploadNetworkDiagnostic[]
): boolean {
  return filenameVisible && !uploadPending && uploadErrorCategory === 'none' &&
    hasSuccessfulGreenhouseUploadStorageResponse(events);
}

function recordEmployerUploadNetworkDiagnostics(
  enabled: boolean,
  provider: BrowserProvider,
  events: BrowserUploadNetworkDiagnostic[]
): void {
  for (const [index, event] of events.entries()) {
    recordBrowserDebug(enabled, 'browser', 'employer upload network activity', {
      provider,
      eventIndex: index + 1,
      host: event.host,
      routeClass: event.routeClass,
      method: event.method,
      resourceType: event.resourceType,
      phase: event.phase,
      status: event.status,
      responseErrorCategory: event.responseErrorCategory,
      failureCode: event.failureCode,
      requestBytes: event.requestBytes,
      responseBytes: event.responseBytes,
      requestMime: event.requestMime || 'unknown',
      responseMime: event.responseMime || 'unknown'
    }, event.phase === 'failed' || (event.status !== null && event.status >= 400) ? 'warn' : 'info');
  }
}

function findEmployerFileInput(liveInputs: EmployerFileInput[], expected: EmployerFileInput): EmployerFileInput | undefined {
  const identityAttributes = [
    ['id', expected.id],
    ['name', expected.name],
    ['data-testid', expected.testId],
    ['data-automation-id', expected.automationId]
  ] as const;
  for (const [attribute, value] of identityAttributes) {
    if (!value) continue;
    const matches = liveInputs.filter((input) => {
      if (attribute === 'id') return input.id === value;
      if (attribute === 'name') return input.name === value;
      if (attribute === 'data-testid') return input.testId === value;
      return input.automationId === value;
    });
    if (matches.length === 1) return matches[0];
  }
  const accessibleMatches = liveInputs.filter((input) =>
    input.accessibleLabel === expected.accessibleLabel && input.accept === expected.accept && input.multiple === expected.multiple
  );
  if (accessibleMatches.length === 1) return accessibleMatches[0];
  const contextMatches = liveInputs.filter((input) =>
    input.label === expected.label && input.accept === expected.accept && input.multiple === expected.multiple
  );
  return contextMatches.length === 1 ? contextMatches[0] : undefined;
}

async function resolveCurrentEmployerFileInput(page: BrowserPage, expected: EmployerFileInput): Promise<BrowserLocator> {
  const liveInputs = await inspectEmployerFileInputs(page);
  const match = findEmployerFileInput(liveInputs, expected);
  if (!match) {
    throw new BrowserAssistanceError(
      'The employer upload form changed after an earlier document was attached. Maxer could not safely identify the remaining upload field; review the visible form and continue again.',
      409
    );
  }
  if (match.disabled || match.hasFiles || match.hasRemoveAction) {
    throw new BrowserAssistanceError(
      'The employer upload field is no longer empty and enabled. Review the visible form before attaching another document.',
      409
    );
  }
  const identityAttributes = [
    ['id', match.id],
    ['name', match.name],
    ['data-testid', match.testId],
    ['data-automation-id', match.automationId]
  ] as const;
  for (const [attribute, value] of identityAttributes) {
    if (!value) continue;
    const matches = liveInputs.filter((input) => {
      if (attribute === 'id') return input.id === value;
      if (attribute === 'name') return input.name === value;
      if (attribute === 'data-testid') return input.testId === value;
      return input.automationId === value;
    });
    if (matches.length !== 1) continue;
    const escaped = value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
      .replace(/\n/g, '\\a ').replace(/\r/g, '\\d ').replace(/\f/g, '\\c ');
    const selector = 'input[type="file"][' + attribute + '="' + escaped + '"]';
    if (selector.length <= 512) return page.locator(selector).first();
  }
  return page.locator('input[type="file"]').nth(match.index);
}

function safeEmployerFilename(value: string): string {
  const safe = value.normalize('NFKD').replace(/[^a-zA-Z0-9._ -]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 100);
  return safe || 'document.pdf';
}

function employerAcceptsFile(accept: string, document: ApplicationUploadDocument): boolean {
  if (!accept.trim()) return true;
  const extension = document.filename.toLowerCase().split('.').at(-1) ?? '';
  return accept.split(',').map((item) => item.trim().toLowerCase()).filter(Boolean).some((item) => {
    if (item.startsWith('.')) return item.slice(1) === extension;
    if (item.endsWith('/*')) return document.contentType.startsWith(item.slice(0, -1));
    return item === document.contentType.toLowerCase();
  });
}

function buildSelectedUploadDocuments(applicationId: string): ApplicationUploadDocument[] {
  const preparation = getApplicationPreparationReview(applicationId);
  const selection = preparation.selection;
  if (selection.resumeId && selection.tailoringId) throw new BrowserAssistanceError('Select either an original or tailored resume, not both.', 409);
  const documents: ApplicationUploadDocument[] = [];
  if (selection.tailoringId) {
    const tailoring = getResumeTailoring(selection.tailoringId);
    if (tailoring.status !== 'confirmed') throw new BrowserAssistanceError('Confirm the selected tailored resume before attaching it.', 409);
    documents.push({
      role: 'resume',
      filename: (tailoring.content.targetTitle || tailoring.jobTitle) + '-resume.pdf',
      contentType: 'application/pdf',
      bytes: renderDocumentPdf(buildResumeDocumentBlocks(tailoring.content), tailoring.content.targetTitle || tailoring.jobTitle)
    });
  } else if (selection.resumeId) {
    const resume = getResumeDocument(selection.resumeId);
    if (!resume) throw new BrowserAssistanceError('The selected resume file is no longer available.', 404);
    documents.push({ role: 'resume', filename: resume.document.filename, contentType: resume.document.contentType, bytes: resume.bytes });
  }
  if (selection.coverLetterId) {
    const letter = getCoverLetter(selection.coverLetterId);
    if (letter.status !== 'confirmed') throw new BrowserAssistanceError('Confirm the selected cover letter before attaching it.', 409);
    documents.push({
      role: 'coverLetter',
      filename: (preparation.jobTitle || 'application') + '-cover-letter.pdf',
      contentType: 'application/pdf',
      bytes: renderDocumentPdf(buildCoverLetterDocumentBlocks(letter.content), preparation.jobTitle + ' cover letter')
    });
  }
  for (const id of selection.attachmentIds) {
    const attachment = getResumeDocument(id);
    if (!attachment) throw new BrowserAssistanceError('One of the selected supporting files is no longer available.', 404);
    documents.push({ role: 'attachment', filename: attachment.document.filename, contentType: attachment.document.contentType, bytes: attachment.bytes });
  }
  if (documents.length > 10) {
    for (const document of documents) document.bytes.fill(0);
    throw new BrowserAssistanceError('Select no more than ten total documents for one employer form.', 400);
  }
  return documents;
}

async function waitForEmployerResumeParsing(session: ActiveBrowserSession): Promise<{ settled: boolean; elapsedMs: number; sampleCount: number }> {
  const startedAt = Date.now();
  const deadline = startedAt + 10_000;
  const selector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  let previousFingerprint = '';
  let stableSamples = 0;
  let sampleCount = 0;

  while (Date.now() < deadline) {
    await requireRunningBrowserSession(session);
    const values = await session.page.locator(selector).evaluateAll((elements) =>
      elements.flatMap((element) => {
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(control.tagName) ||
            control.disabled || control.getAttribute('aria-hidden') === 'true' ||
            control.closest('[aria-hidden="true"]') ||
            (control instanceof HTMLInputElement && ['password', 'file'].includes(control.type))) return [];
        return [{
          tag: control.tagName,
          type: control instanceof HTMLInputElement ? control.type : control.tagName,
          name: control.getAttribute('name') ?? '',
          id: control.id,
          value: control.value,
          selected: control instanceof HTMLSelectElement
            ? Array.from(control.selectedOptions).map((option) => option.value)
            : []
        }];
      })
    );
    const fingerprint = createHash('sha256').update(JSON.stringify(values)).digest('hex');
    const inspection = await session.page.inspect();
    const parsingVisible = /\b(?:parsing|extracting|importing|processing)\b.{0,40}\b(?:resume|cv|curriculum vitae|profile)\b|\b(?:resume|cv|curriculum vitae|profile)\b.{0,40}\b(?:parsing|extracting|importing|processing)\b/i.test(inspection.text);
    sampleCount += 1;
    if (fingerprint === previousFingerprint && !parsingVisible) stableSamples += 1;
    else stableSamples = 0;
    previousFingerprint = fingerprint;
    if (Date.now() - startedAt >= 2_500 && stableSamples >= 4) {
      return { settled: true, elapsedMs: Date.now() - startedAt, sampleCount };
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return { settled: false, elapsedMs: Date.now() - startedAt, sampleCount };
}

export async function attachSelectedApplicationDocuments(applicationId: string): Promise<{
  attachedCount: number;
  attachedFiles: string[];
  notAttached: string[];
}> {
  let adapter: ReturnType<typeof requireApplicationCapability>;
  try {
    adapter = requireApplicationCapability(applicationId, 'attach_documents');
  } catch (error) {
    throw new BrowserAssistanceError(error instanceof Error ? error.message : 'The workspace grant for document attachments is not enabled.', 403);
  }
  const current = activeSession;
  if (!current || current.details.applicationId !== applicationId) {
    throw new BrowserAssistanceError('Open the assisted employer browser for this application before attaching documents.', 409);
  }
  await requireRunningBrowserSession(current);
  const currentUrl = await current.page.url();
  if (!isPermittedBrowserRequestUrl(currentUrl, current.details.provider, adapter.host)) {
    throw new BrowserAssistanceError('The active browser is not on the exact employer host for this application.', 403);
  }

  const documents = buildSelectedUploadDocuments(applicationId);
  const uploadSpec = getApplicationAdapterUploadSpec(current.details.provider);
  const submissionSpec = getApplicationAdapterSubmissionSpec(current.details.provider);
  if (!submissionSpec.nativeForm.enabled) {
    throw new BrowserAssistanceError('This employer adapter does not have a verified document-upload transport. Attach documents manually.', 409);
  }
  let tempDirectory: string | null = null;
  try {
    const fileInputs = await inspectEmployerFileInputs(current.page);
    const debugEnabled = getSearchPreferences().browserDebugEnabled ?? false;
    if (!fileInputs.length) {
      recordBrowserDebug(debugEnabled, 'browser', 'employer upload control scan found no inputs', {
        provider: current.details.provider,
        applicationFormVisible: (await current.page.inspect()).applicationFormVisible ?? false
      }, 'warn');
      throw new BrowserAssistanceError('No file upload controls were found on the current employer page. Continue manually in the visible browser.', 409, 'UPLOAD_CONTROLS_MISSING');
    }
    recordBrowserDebug(debugEnabled, 'browser', 'employer upload controls inspected', {
      provider: current.details.provider,
      controlCount: fileInputs.length,
      visibleControlCount: fileInputs.filter((input) => input.visible).length,
      visibleTriggerCount: fileInputs.filter((input) => input.triggerVisible).length,
      requiredControlCount: fileInputs.filter((input) => input.required).length,
      disabledControlCount: fileInputs.filter((input) => input.disabled).length,
      multiSelectControlCount: fileInputs.filter((input) => input.multiple).length,
      helpHintCount: fileInputs.filter((input) => input.helpPresent).length,
      acceptSpecs: fileInputs.map((input) => input.accept || 'not_declared').join(' | ').slice(0, 240)
    });
    for (const input of fileInputs) {
      const labelSignal = input.accessibleLabel.toLowerCase();
      const fieldRole = /resume|curriculum|\bcv\b/.test(labelSignal) ? 'resume' :
        /cover letter/.test(labelSignal) ? 'cover_letter' :
        /supporting|additional|attachment|portfolio|transcript|certification/.test(labelSignal) ? 'supporting_document' : 'generic';
      recordBrowserDebug(debugEnabled, 'browser', 'employer upload control requirements', {
        controlIndex: input.index,
        controlId: /^[a-z][a-z0-9_-]{0,40}$/i.test(input.id) ? input.id : 'custom',
        fieldRole,
        acceptSpec: input.accept || 'not_declared',
        advertisedFormats: input.advertisedFormats.join(',') || 'not_declared',
        hasAcceptAttribute: Boolean(input.accept.trim()),
        required: input.required,
        disabled: input.disabled,
        visible: input.visible,
        triggerVisible: input.triggerVisible,
        multiple: input.multiple,
        existingSelection: input.hasFiles,
        helpHintPresent: input.helpPresent,
        advertisedMaxBytes: input.advertisedMaxBytes,
        advertisedMaxCount: input.advertisedMaxCount,
        uploadErrorCategory: input.uploadErrorCategory || 'none'
      }, input.disabled ? 'warn' : 'info');
    }

    const assignments = new Map<number, ApplicationUploadDocument[]>();
    const assigned = new Set<ApplicationUploadDocument>();
    const knownFilenames = documents.flatMap((document) => [document.filename, safeEmployerFilename(document.filename)]);
    const available = (input: EmployerFileInput) => isEmployerFileInputAvailable(
      input,
      knownFilenames,
      current.verifiedAttachments.some((item) => item.controlIdentity === employerFileInputIdentity(input))
    );
    const assign = (input: EmployerFileInput | undefined, document: ApplicationUploadDocument): boolean => {
      if (!input || !available(input) ||
          !isApplicationAdapterUploadFileAllowed(current.details.provider, document.filename, document.contentType) ||
          !employerAcceptsFile(input.accept, document)) return false;
      const currentDocs = assignments.get(input.index) ?? [];
      if (currentDocs.length && !input.multiple) return false;
      assignments.set(input.index, [...currentDocs, document]);
      assigned.add(document);
      return true;
    };

    const resumeInput = fileInputs.find((input) => available(input) && /\b(resume|cv|curriculum vitae)\b/i.test(input.label));
    const genericSingle = fileInputs.length === 1 ? fileInputs[0] : undefined;
    const selectedResume = documents.find((document) => document.role === 'resume');
    const genericResumeInput = genericSingle && (
      /\b(resume|cv|curriculum vitae|application document)\b/i.test(genericSingle.label) ||
      !/\b(cover letter|covering letter|additional documents?|supporting documents?|portfolio|transcript|certifications?|references?|work samples?)\b/i.test(genericSingle.label)
    ) ? genericSingle : undefined;
    if (selectedResume) assign(resumeInput ?? genericResumeInput, selectedResume);

    const coverInput = fileInputs.find((input) => available(input) && !assignments.has(input.index) && /\b(cover letter|covering letter)\b/i.test(input.label));
    const selectedCover = documents.find((document) => document.role === 'coverLetter');
    if (selectedCover) assign(coverInput, selectedCover);

    const extraInputs = fileInputs.filter((input) => available(input) && !assignments.has(input.index) &&
      /\b(attachments?|additional documents?|supporting documents?|other documents?|portfolio|transcript|certifications?)\b/i.test(input.label));
    const extras = documents.filter((document) => document.role === 'attachment');
    for (const document of extras) {
      const target = extraInputs.find((input) => input.multiple || !(assignments.get(input.index)?.length));
      if (target) assign(target, document);
    }

    const genericInputs = fileInputs.filter((input) => available(input) && !assignments.has(input.index) &&
      /\b(upload|attach|document|file)\b/i.test(input.label) &&
      !/\b(resume|curriculum vitae|cover letter|supporting|additional|portfolio|transcript|certifications?|references?|work samples?)\b/i.test(input.label));
    const remainingDocuments = documents.filter((document) => !assigned.has(document));
    if (genericInputs.length > 0 && genericInputs.length === remainingDocuments.length) {
      for (const [index, document] of remainingDocuments.entries()) assign(genericInputs[index], document);
    }

    if (genericSingle?.multiple && assignments.has(genericSingle.index)) {
      for (const document of documents.filter((item) => !assigned.has(item))) {
        if (employerAcceptsFile(genericSingle.accept, document)) {
          assignments.set(genericSingle.index, [...(assignments.get(genericSingle.index) ?? []), document]);
          assigned.add(document);
        }
      }
    }

    for (const document of documents) {
      const candidates = fileInputs.filter((input) => available(input));
      const compatible = candidates.filter((input) => employerAcceptsFile(input.accept, document));
      const assignedInputIndex = [...assignments.entries()].find(([, items]) => items.includes(document))?.[0] ?? null;
      const extension = document.filename.toLowerCase().split('.').at(-1) ?? 'unknown';
      recordBrowserDebug(debugEnabled, 'browser', 'employer document compatibility checked', {
        provider: current.details.provider,
        documentRole: document.role,
        extension,
        mediaType: document.contentType.toLowerCase(),
        sizeBytes: document.bytes.length,
        compatibleControlCount: compatible.length,
        assigned: assignedInputIndex !== null,
        assignedControlIndex: assignedInputIndex
      }, assignedInputIndex === null ? 'warn' : 'info');
    }
    recordBrowserDebug(debugEnabled, 'browser', 'employer upload assignment completed', {
      provider: current.details.provider,
      selectedDocumentCount: documents.length,
      assignedDocumentCount: assigned.size,
      unmatchedDocumentCount: documents.length - assigned.size,
      assignmentCount: assignments.size
    }, assigned.size === documents.length ? 'info' : 'warn');

    const uploadDocuments = [...assigned];
    const total = uploadDocuments.reduce((sum, document) => sum + document.bytes.length, 0);
    const maxFileBytes = uploadSpec.maxFileBytes;
    const maxTotalBytes = uploadSpec.maxTotalBytes;
    const tooManyFiles = uploadDocuments.length > uploadSpec.maxFileCount;
    const oversized = uploadDocuments.filter((document) => document.bytes.length > maxFileBytes);
    const invalidContent = uploadDocuments.filter((document) =>
      !isApplicationAdapterUploadContentAllowed(current.details.provider, document.filename, document.contentType, document.bytes)
    );
    const advertisedLimitViolations = [...assignments.entries()].flatMap(([inputIndex, assignedDocuments]) => {
      const input = fileInputs.find((candidate) => candidate.index === inputIndex);
      if (!input) return assignedDocuments.map((document) => ({
        filename: document.filename, field: 'Unresolved employer upload field', limit: 'field_changed'
      }));
      const sizeViolations = assignedDocuments.flatMap((document) =>
        input.advertisedMaxBytes !== null && document.bytes.length > input.advertisedMaxBytes
          ? [{ filename: document.filename, field: input.label || input.accessibleLabel || 'Employer upload field', limit: 'max_file_size' }]
          : []
      );
      const countViolations = input.advertisedMaxCount !== null && assignedDocuments.length > input.advertisedMaxCount
        ? assignedDocuments.map((document) => ({
            filename: document.filename, field: input.label || input.accessibleLabel || 'Employer upload field', limit: 'max_file_count'
          }))
        : [];
      return [...sizeViolations, ...countViolations];
    });
    const advertisedLimits = fileInputs.map((input) => input.advertisedMaxBytes).filter((value): value is number => value !== null);
    recordBrowserDebug(debugEnabled, 'browser', 'employer upload size requirements compared', {
      provider: current.details.provider,
      selectedDocumentCount: documents.length,
      assignedDocumentCount: uploadDocuments.length,
      selectedBytes: total,
      configuredPerDocumentBytes: maxFileBytes,
      configuredCombinedBytes: maxTotalBytes,
      smallestAdvertisedLimitBytes: advertisedLimits.length ? Math.min(...advertisedLimits) : null,
      oversizedDocumentCount: oversized.length,
      invalidContentDocumentCount: invalidContent.length,
      advertisedLimitViolationCount: advertisedLimitViolations.length,
      combinedLimitExceeded: total > maxTotalBytes,
      fileCountLimitExceeded: tooManyFiles,
      uploadConfirmationMode: uploadSpec.confirmation
    }, oversized.length || invalidContent.length || advertisedLimitViolations.length || total > maxTotalBytes || tooManyFiles ? 'warn' : 'info');
    if (oversized.length || invalidContent.length || advertisedLimitViolations.length || total > maxTotalBytes || tooManyFiles) {
      const formatSize = (bytes: number) => (bytes / (1024 * 1024)).toFixed(2) + ' MiB';
      const reasons = [
        ...(oversized.length
          ? ['Files over the ' + formatSize(maxFileBytes) + ' per-file limit: ' + oversized.map((document) => document.filename + ' (' + formatSize(document.bytes.length) + ')').join(', ')]
          : []),
        ...(invalidContent.length
          ? ['Files whose content does not match the allowed document type: ' + invalidContent.map((document) => document.filename).join(', ')]
          : []),
        ...(advertisedLimitViolations.length
          ? ['Files exceeding employer-advertised upload limits: ' + advertisedLimitViolations.map((item) => item.filename + ' (' + item.limit + ' on ' + item.field + ')').join(', ')]
          : []),
        ...(total > maxTotalBytes
          ? ['Combined upload size: ' + formatSize(total) + ' (' + formatSize(maxTotalBytes) + ' maximum)']
          : []),
        ...(tooManyFiles ? ['Selected document count: ' + uploadDocuments.length + ' (' + uploadSpec.maxFileCount + ' maximum)'] : [])
      ];
      throw new BrowserAssistanceError(
        'Documents matched to employer upload fields exceed the upload limits. ' + reasons.join('. ') +
        '. Reduce or remove the listed files in More options → Documents and attachments, then continue Auto Apply.',
        413
      );
    }

    tempDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-files-'));
    try { chmodSync(tempDirectory, 0o700); } catch { /* POSIX permissions may be unavailable on Windows. */ }
    const attachedFiles: string[] = [];
    let uploadDiagnosticsStarted = false;
    let uploadNetworkEvents: BrowserUploadNetworkDiagnostic[] = [];
    try {
      for (const [inputIndex, assignedDocuments] of assignments) {
        const expectedInput = fileInputs.find((input) => input.index === inputIndex);
        if (!expectedInput) throw new BrowserAssistanceError('The selected employer upload field is no longer available.', 409);
        const paths = assignedDocuments.map((item) => {
          const documentDirectory = mkdtempSync(join(tempDirectory!, 'document-'));
          try { chmodSync(documentDirectory, 0o700); } catch { /* POSIX permissions may be unavailable on Windows. */ }
          const path = join(documentDirectory, safeEmployerFilename(item.filename));
          writeFileSync(path, item.bytes, { mode: 0o600, flag: 'wx' });
          return path;
        });
        const uploadInput = await resolveCurrentEmployerFileInput(current.page, expectedInput);
        const selectedBytes = assignedDocuments.reduce((sum, item) => sum + item.bytes.length, 0);
        const selectedExtensions = [...new Set(assignedDocuments.map((item) => item.filename.toLowerCase().split('.').at(-1) ?? 'unknown'))];
        const selectedMediaTypes = [...new Set(assignedDocuments.map((item) => item.contentType.toLowerCase()))];
        recordBrowserDebug(debugEnabled, 'browser', 'employer upload transfer starting', {
          provider: current.details.provider,
          controlIndex: inputIndex,
          fieldRole: expectedInput.accessibleLabel.toLowerCase().includes('resume') ? 'resume' :
            expectedInput.accessibleLabel.toLowerCase().includes('cover') ? 'cover_letter' : 'generic',
          acceptSpec: expectedInput.accept || 'not_declared',
          required: expectedInput.required,
          visible: expectedInput.visible,
          triggerVisible: expectedInput.triggerVisible,
          multiple: expectedInput.multiple,
          selectedDocumentCount: assignedDocuments.length,
          selectedBytes,
          selectedExtensions: selectedExtensions.join(','),
          selectedMediaTypes: selectedMediaTypes.join(','),
          networkCaptureSupported: typeof current.page.startUploadDiagnostics === 'function' && typeof current.page.stopUploadDiagnostics === 'function'
        });
        current.page.startUploadDiagnostics?.();
        uploadDiagnosticsStarted = typeof current.page.startUploadDiagnostics === 'function' && typeof current.page.stopUploadDiagnostics === 'function';
        await uploadInput.setInputFiles(paths);
        const expectedMetadata = assignedDocuments.map((item) => ({
          name: safeEmployerFilename(item.filename),
          size: item.bytes.length
        }));
        const uploadDeadline = Date.now() + (uploadSpec.confirmation === 'rendered-item-and-storage-evidence' ? 30_000 : 20_000);
        let confirmedUpload: EmployerFileInput | undefined;
        let uploadFailure = '';
        let lastObservedInput: EmployerFileInput | undefined;
        let verificationPolls = 0;
        let pageLevelUploadConfirmed = false;
        let pageLevelFilenameVisible = false;
        let visibleItemMatchCount = 0;
        let nearbyRemoveSignalCount = 0;
        let pageLevelPending = false;
        let pageLevelErrorCategory = 'none';
        while (Date.now() < uploadDeadline) {
          const liveInputs = await inspectEmployerFileInputs(current.page);
          const liveInput = findEmployerFileInput(liveInputs, expectedInput);
          lastObservedInput = liveInput;
          verificationPolls += 1;
          if (liveInput?.uploadError) {
            uploadFailure = liveInput.uploadError;
            break;
          }
          const filesRetained = Boolean(liveInput &&
            liveInput.files.length === expectedMetadata.length &&
            expectedMetadata.every((expected, index) =>
              liveInput.files[index]?.name === expected.name && liveInput.files[index]?.size === expected.size
            ));
          const renderedUploadConfirmed = Boolean(liveInput?.hasRemoveAction &&
            !liveInput.uploadPending &&
            expectedMetadata.every((expected) => liveInput.contextText.includes(expected.name)));
          if (uploadSpec.confirmation === 'rendered-item-and-storage-evidence' ? renderedUploadConfirmed : filesRetained || renderedUploadConfirmed) {
            confirmedUpload = liveInput;
            break;
          }
          if (uploadSpec.confirmation === 'rendered-item-and-storage-evidence' && verificationPolls % 4 === 0) {
            const pageInspection = await current.page.inspect().catch(() => null);
            const pageText = pageInspection?.text ?? '';
            const lowerPageText = pageText.toLowerCase();
            const nearbySignals = expectedMetadata.map((expected) => {
              const index = lowerPageText.indexOf(expected.name.toLowerCase());
              if (index < 0) return { visible: false, remove: false, pending: false };
              const nearby = lowerPageText.slice(Math.max(0, index - 100), Math.min(lowerPageText.length, index + expected.name.length + 180));
              return {
                visible: true,
                remove: /\b(remove|delete)\b/i.test(nearby),
                pending: /\b(uploading|processing|scanning|pending)\b/i.test(nearby)
              };
            });
            visibleItemMatchCount = nearbySignals.filter((signal) => signal.visible).length;
            pageLevelFilenameVisible = nearbySignals.length === expectedMetadata.length &&
              nearbySignals.every((signal) => signal.visible);
            nearbyRemoveSignalCount = nearbySignals.filter((signal) => signal.remove).length;
            pageLevelPending = nearbySignals.some((signal) => signal.pending) ||
              /\b(uploading|processing upload|scanning file|upload pending)\b/i.test(pageText);
            const pageError = pageText.match(/(?:upload failed|could not upload|unable to upload|unsupported file type|file type not allowed|file is too large|maximum file size|invalid file type)[^.!\n]{0,180}/i)?.[0] ?? '';
            pageLevelErrorCategory = !pageError ? 'none' :
              /unsupported|invalid file type|type not allowed/i.test(pageError) ? 'unsupported_type' :
              /too large|maximum file size/i.test(pageError) ? 'size_limit' : 'employer_validation';
            pageLevelUploadConfirmed = nearbySignals.length === expectedMetadata.length &&
              nearbySignals.every((signal) => signal.visible && signal.remove && !signal.pending);
            if (pageLevelUploadConfirmed) break;
          }
          await new Promise<void>((resolve) => setTimeout(resolve, 400));
        }
        if (uploadDiagnosticsStarted) {
          uploadNetworkEvents = current.page.stopUploadDiagnostics?.() ?? [];
          uploadDiagnosticsStarted = false;
        }
        recordEmployerUploadNetworkDiagnostics(debugEnabled, current.details.provider, uploadNetworkEvents);
        const greenhouseStorageResponseConfirmed = uploadSpec.confirmation === 'rendered-item-and-storage-evidence' &&
          hasSuccessfulGreenhouseUploadStorageResponse(uploadNetworkEvents);
        const pageLevelStorageConfirmed = uploadSpec.confirmation === 'rendered-item-and-storage-evidence' &&
          isConfirmedGreenhouseUploadAttachment(
            pageLevelFilenameVisible,
            pageLevelPending,
            pageLevelErrorCategory,
            uploadNetworkEvents
          );
        pageLevelUploadConfirmed = pageLevelUploadConfirmed || pageLevelStorageConfirmed;
        recordBrowserDebug(debugEnabled, 'browser', 'employer upload page state inspected', {
          provider: current.details.provider,
          visibleItemMatchCount,
          pageLevelFilenameVisible,
          nearbyRemoveSignalCount,
          greenhouseStorageResponseConfirmed,
          pageLevelStorageConfirmed,
          pageLevelConfirmed: pageLevelUploadConfirmed,
          pageLevelPending,
          pageLevelErrorCategory
        }, pageLevelErrorCategory !== 'none' ? 'warn' : 'info');
        recordBrowserDebug(debugEnabled, 'browser', 'employer document upload verification', {
          provider: current.details.provider,
          confirmed: Boolean(confirmedUpload) || pageLevelUploadConfirmed,
          confirmationMethod: pageLevelStorageConfirmed ? 'page_filename_and_storage_response' :
            pageLevelUploadConfirmed ? 'page_label_and_remove_action' :
            confirmedUpload ? 'file_input_and_remove_action' : 'none',
          selectedDocumentCount: expectedMetadata.length,
          inputPresent: Boolean(lastObservedInput),
          selectedItemCount: lastObservedInput?.files.length ?? 0,
          inputRetainedSelection: Boolean(lastObservedInput?.hasFiles),
          renderedRemoveAction: Boolean(lastObservedInput?.hasRemoveAction),
          uploadPending: Boolean(lastObservedInput?.uploadPending),
          uploadErrorCategory: lastObservedInput?.uploadErrorCategory || (uploadFailure ? 'employer_validation' : 'none'),
          inputVisible: Boolean(lastObservedInput?.visible),
          triggerVisible: Boolean(lastObservedInput?.triggerVisible),
          required: Boolean(lastObservedInput?.required),
          disabled: Boolean(lastObservedInput?.disabled),
          advertisedMaxBytes: lastObservedInput?.advertisedMaxBytes ?? null,
          advertisedMaxCount: lastObservedInput?.advertisedMaxCount ?? null,
          acceptSpec: lastObservedInput?.accept || 'not_available',
          verificationPolls,
          networkEventCount: uploadNetworkEvents.length
        }, confirmedUpload || pageLevelUploadConfirmed ? 'info' : 'warn');
        if (!confirmedUpload && !pageLevelUploadConfirmed) {
          recordBrowserDebug(debugEnabled, 'browser', 'employer upload confirmation missing', {
            provider: current.details.provider,
            expectedDocumentCount: expectedMetadata.length,
            inputPresent: Boolean(lastObservedInput),
            hasSelection: Boolean(lastObservedInput?.hasFiles),
            hasRemoveAction: Boolean(lastObservedInput?.hasRemoveAction),
            expectedItemVisible: Boolean(lastObservedInput && expectedMetadata.every((expected) => lastObservedInput.contextText.includes(expected.name))),
            uploadPending: Boolean(lastObservedInput?.uploadPending),
            uploadErrorCategory: lastObservedInput?.uploadErrorCategory || 'none',
            acceptedSpec: lastObservedInput?.accept || 'unknown',
            advertisedMaxBytes: lastObservedInput?.advertisedMaxBytes ?? null,
            advertisedMaxCount: lastObservedInput?.advertisedMaxCount ?? null,
            networkEventCount: uploadNetworkEvents.length,
            visibleItemMatchCount,
            pageLevelFilenameVisible,
            nearbyRemoveSignalCount,
            greenhouseStorageResponseConfirmed,
            pageLevelPending,
            pageLevelErrorCategory,
            elapsedMs: verificationPolls * 400
          }, 'warn');
          throw new BrowserAssistanceError(
            uploadFailure
              ? 'The employer rejected the document upload: ' + uploadFailure + '. Review the upload diagnostics for the field requirements and network response.'
              : 'The employer has not confirmed that the selected document finished uploading. Review the upload diagnostics for its accepted format, size hints, UI state, and network response; continue manually only after the employer shows the attachment.',
            409
          );
        }
        attachedFiles.push(...assignedDocuments.map((item) => item.filename));
        const controlIdentity = employerFileInputIdentity(expectedInput);
        current.verifiedAttachments = [
          ...current.verifiedAttachments.filter((item) => item.controlIdentity !== controlIdentity),
          {
            controlIdentity,
            label: expectedInput.label || expectedInput.accessibleLabel || 'File attachment',
            files: assignedDocuments.map((item) => ({
              name: safeEmployerFilename(item.filename),
              sizeBytes: item.bytes.length,
              contentType: item.contentType
            }))
          }
        ];
      }
    } catch (error) {
      if (uploadDiagnosticsStarted) {
        uploadNetworkEvents = current.page.stopUploadDiagnostics?.() ?? [];
        uploadDiagnosticsStarted = false;
      }
      recordEmployerUploadNetworkDiagnostics(debugEnabled, current.details.provider, uploadNetworkEvents);
      recordBrowserDebug(debugEnabled, 'browser', 'employer upload attempt failed', {
        provider: current.details.provider,
        errorType: error instanceof Error ? error.name : 'UnknownError',
        networkEventCount: uploadNetworkEvents.length,
        failureCode: error instanceof Error && /timeout/i.test(error.message) ? 'LOCATOR_TIMEOUT' : 'UPLOAD_OPERATION_FAILED'
      }, 'error');
      throw new BrowserAssistanceError(
        'The employer upload field rejected the selected documents: ' + (error instanceof Error ? error.message : 'upload failed') +
        '. Review the upload diagnostics for the field requirements and network response; continue manually in the visible browser.',
        409
      );
    }

    if (attachedFiles.length) {
      const parsing = await waitForEmployerResumeParsing(current);
      recordBrowserDebug(debugEnabled, 'browser', 'employer resume parsing settle check completed', {
        settled: parsing.settled,
        elapsedMs: parsing.elapsedMs,
        sampleCount: parsing.sampleCount
      }, parsing.settled ? 'info' : 'warn');
      if (!parsing.settled) {
        throw new BrowserAssistanceError(
          'The employer has not finished processing the uploaded resume. Maxer paused before filling profile fields so parsed values are not overwritten. Wait for the employer form to finish, then continue Auto Apply.',
          409
        );
      }
    }
    const notAttached = documents.filter((document) => !assigned.has(document)).map((document) => document.filename);
    return { attachedCount: attachedFiles.length, attachedFiles, notAttached };
  } finally {
    for (const document of documents) document.bytes.fill(0);
    if (tempDirectory) rmSync(tempDirectory, { recursive: true, force: true });
  }
}

export async function advanceToApplicationForm(applicationId: string): Promise<boolean> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before advancing to the application form.', 409);
  }
  await requireRunningBrowserSession(session);
  const mappingConfig = getApplicationAdapterMappingConfig(applicationId);
  const currentUrl = new URL(await session.page.url());
  const configuredLandingUrl = resolveConfiguredEmployerApplicationLandingUrl({
    sourceUrl: currentUrl.toString(),
    sourceHost: currentUrl.hostname,
    targetHost: session.details.host,
    config: mappingConfig,
    isAllowedTargetHost: (host) => isApplicationAdapterHost(host, session.details.provider)
  });
  const employerApplicationLandingUrl = configuredLandingUrl ?? resolveEmployerApplicationLandingUrl(currentUrl.toString());
  if (employerApplicationLandingUrl) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'routing employer listing to application landing page', { host: currentUrl.hostname });
    await session.page.navigate(employerApplicationLandingUrl);
    setApplicationBrowserAssistanceUrl(applicationId, employerApplicationLandingUrl);
    return true;
  }
  if (!isPermittedBrowserRequestUrl(currentUrl.toString(), session.details.provider, session.details.host)) {
    const destination = resolveSupportedApplicationUrl(currentUrl.toString());
    if (!destination || destination.provider === 'custom') {
      throw new BrowserAssistanceError('The employer page is no longer on the permitted host.', 403);
    }
    setApplicationBrowserAssistanceUrl(applicationId, destination.url);
    session.details.provider = destination.provider;
    session.details.host = destination.host;
    if (session.details.accountId && getConnectedAccount(session.details.accountId)?.platformId !== destination.provider) {
      session.details.accountId = null;
    }
    persistBrowserSession(session.details);
  }
  const applicationControls = await getBrowserPageControlSignals(session.page, session.details.provider);
  const pageInspection = await session.page.inspect();
  const pageKind = classifyBrowserPageKind(pageInspection, applicationControls);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'employer page classified', {
    provider: session.details.provider,
    host: currentUrl.hostname,
    pageKind,
    controls: applicationControls.length,
    hasMainDocumentStatus: pageInspection.httpStatus !== null
  });
  if (pageKind === 'application_form') {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form detected', { provider: session.details.provider, host: currentUrl.hostname, controls: applicationControls.length });
    return false;
  }
  if (pageKind === 'verification') {
    throw new BrowserAssistanceError('The employer requires verification or has denied access. Complete the employer’s verification manually before continuing.', 423);
  }
  if (pageKind === 'email_verification') throw new BrowserAssistanceError('The employer requires email verification. Complete it in the visible browser, then continue Auto Apply.', 423);
  if (pageKind === 'session_expired') throw new BrowserAssistanceError('The employer session expired. Sign in again in the visible browser, then continue Auto Apply.', 423);
  if (pageKind === 'already_applied') throw new BrowserAssistanceError('The employer indicates that an application already exists. Maxer will not submit again; verify the application status directly.', 409);
  if (pageKind === 'login' || pageKind === 'account_creation') {
    throw new BrowserAssistanceError('The employer requires sign-in or account creation. Complete that step in the visible browser, then continue Auto Apply.', 423);
  }
  if (pageKind === 'closed_posting') {
    throw new BrowserAssistanceError('This employer posting appears to be closed or no longer accepting applications.', 410);
  }
  if (pageKind === 'confirmation') {
    throw new BrowserAssistanceError('The employer page shows an application confirmation. Maxer will not submit the application again.', 409);
  }
  if (pageKind === 'error') {
    throw new BrowserAssistanceError('The employer application page returned a server error. Maxer stopped without retrying.', 502);
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'employer posting inspected', { provider: session.details.provider, host: currentUrl.hostname, controls: applicationControls.length });
  const selector = ['a, button, [role="button"]', ...mappingConfig.landingPage.applyLinkSelectors].join(', ');
  const rawCandidates = await session.page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLElement;
      if (control.closest('form') || control.getAttribute('aria-disabled') === 'true' ||
          (control instanceof HTMLButtonElement && control.disabled) ||
          control.getClientRects().length === 0 || getComputedStyle(control).visibility === 'hidden') return [];
      const label = (control.innerText || control.getAttribute('aria-label') || '')
        .replace(/\s+/g, ' ').trim();
      let href = '';
      if (control instanceof HTMLAnchorElement) {
        try {
          const target = new URL(control.href);
          if (target.protocol !== 'https:' || target.username || target.password || target.port) return [];
          href = target.toString();
        } catch { return []; }
      }
      return [{ index, label, href }];
    })
  );
  const allowedApplyLabels = new Set([
    'apply', 'apply now', 'apply for this job', 'apply to this job', 'start application', 'begin application', 'continue application',
    ...mappingConfig.landingPage.applyLinkLabels
  ].map((label) => label.replace(/\s+/g, ' ').trim().toLowerCase()));
  const candidates = rawCandidates.filter((candidate) => allowedApplyLabels.has(candidate.label.toLowerCase()));
  const rawApplicationLinks = await session.page.locator('a[href]').evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const anchor = element as HTMLAnchorElement;
      if (anchor.closest('form') || anchor.getAttribute('aria-disabled') === 'true' ||
          anchor.getClientRects().length === 0 || getComputedStyle(anchor).visibility === 'hidden') return [];
      const label = (anchor.innerText || anchor.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      const embeddedApplication = /\/embed\/job_app(?:[/?#]|$)/i.test(anchor.pathname);
      return [{ index, label, href: anchor.href, embeddedApplication }];
    })
  );
  const applicationLinks = rawApplicationLinks.filter((link) => link.embeddedApplication || allowedApplyLabels.has(link.label.toLowerCase()));
  const resolvedApplicationLinks = applicationLinks.flatMap((link) => {
    const destination = resolveSupportedApplicationUrl(link.href);
    return destination && destination.provider !== 'custom'
      ? [{ ...link, selector: 'a[href]' }]
      : [];
  });
  const safeApplyCandidates = candidates.filter((candidate) => {
    if (!candidate.href) return true;
    try {
      const destination = new URL(candidate.href);
      if (destination.hostname.toLowerCase() === currentUrl.hostname.toLowerCase()) return true;
      const resolved = resolveSupportedApplicationUrl(candidate.href);
      return Boolean(resolved && resolved.provider !== 'custom');
    } catch {
      return false;
    }
  }).map((candidate) => ({ ...candidate, selector }));
  const safeCandidates = resolvedApplicationLinks.length ? resolvedApplicationLinks : safeApplyCandidates;
  if (!safeCandidates.length) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'no supported Apply control found', { provider: session.details.provider, host: currentUrl.hostname }, 'warn');
    throw new BrowserAssistanceError('Maxer could not locate a supported Apply control on this employer page. Open the employer’s Apply control in the visible browser, wait for the application form to load, then select Continue Auto Apply.', 409);
  }
  const longestLabel = Math.max(...safeCandidates.map((item) => item.label.length));
  const best = safeCandidates.filter((item) => item.label.length === longestLabel);
  if (best.length !== 1) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Apply control selection ambiguous', { candidates: safeCandidates.length }, 'warn');
    throw new BrowserAssistanceError('Multiple equally likely Apply controls were found. Select the correct Apply control manually in the visible browser, then continue Auto Apply.', 409);
  }
  const selected = best[0]!;
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'opening supported application destination', {
    provider: session.details.provider,
    host: currentUrl.hostname,
    candidates: safeCandidates.length
  });
  const selectedDestination = selected.href ? resolveSupportedApplicationUrl(selected.href) : null;
  if (selectedDestination && selectedDestination.provider !== 'custom') {
    await session.page.navigate(selectedDestination.url);
  } else if (selected.href) {
    if (!isPermittedBrowserRequestUrl(selected.href, session.details.provider, session.details.host)) {
      throw new BrowserAssistanceError('The employer Apply link points outside the permitted application host.', 403);
    }
    await session.page.navigate(selected.href);
  } else {
    await session.page.locator(selected.selector).nth(selected.index).click({ timeout: 2000 });
  }

  const transitionDeadline = Date.now() + 10_000;
  let nextUrl = new URL(await session.page.url());
  let nextInspection = await session.page.inspect();
  let nextControls = await getBrowserPageControlSignals(session.page, session.details.provider);
  let nextKind = classifyBrowserPageKind(nextInspection, nextControls);
  while (Date.now() < transitionDeadline &&
    nextUrl.toString() === currentUrl.toString() &&
    ['job_posting', 'unknown'].includes(nextKind)) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await requireRunningBrowserSession(session);
    nextUrl = new URL(await session.page.url());
    nextInspection = await session.page.inspect();
    nextControls = await getBrowserPageControlSignals(session.page, session.details.provider);
    nextKind = classifyBrowserPageKind(nextInspection, nextControls);
  }

  if (nextUrl.hostname.toLowerCase() !== currentUrl.hostname.toLowerCase()) {
    const destination = resolveSupportedApplicationUrl(nextUrl.toString());
    if (!destination || destination.provider === 'custom') {
      throw new BrowserAssistanceError('The employer Apply link left the page for an unsupported destination. Continue manually in the visible browser.', 403);
    }
    setApplicationBrowserAssistanceUrl(applicationId, destination.url);
    session.details.provider = destination.provider;
    session.details.host = destination.host;
    if (session.details.accountId && getConnectedAccount(session.details.accountId)?.platformId !== destination.provider) {
      session.details.accountId = null;
    }
    persistBrowserSession(session.details);
  } else if (nextUrl.toString() !== currentUrl.toString()) {
    setApplicationBrowserAssistanceUrl(applicationId, nextUrl.toString());
  }

  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer Apply link moved outside the permitted application host.', 403);
  }
  if (nextKind === 'application_form') {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form appeared after Apply navigation', {
      provider: session.details.provider,
      controls: nextControls.length
    });
    return false;
  }
  if (nextKind === 'verification') {
    throw new BrowserAssistanceError('The employer requires verification or has denied access. Complete the employer’s verification manually before continuing.', 423);
  }
  if (nextKind === 'email_verification') {
    throw new BrowserAssistanceError('The employer requires email verification. Complete it in the visible browser, then continue Auto Apply.', 423);
  }
  if (nextKind === 'session_expired') {
    throw new BrowserAssistanceError('The employer session expired during Apply navigation. Sign in again in the visible browser, then continue Auto Apply.', 423);
  }
  if (nextKind === 'already_applied') {
    throw new BrowserAssistanceError('The employer indicates that an application already exists. Maxer will not submit again; verify the application status directly.', 409);
  }
  if (nextKind === 'login' || nextKind === 'account_creation') {
    throw new BrowserAssistanceError('The employer requires sign-in or account creation. Complete that step in the visible browser, then continue Auto Apply.', 423);
  }
  if (nextKind === 'closed_posting') {
    throw new BrowserAssistanceError('This employer posting appears to be closed or no longer accepting applications.', 410);
  }
  if (nextKind === 'confirmation') {
    throw new BrowserAssistanceError('The employer page shows an application confirmation. Maxer will not submit the application again.', 409);
  }
  if (nextKind === 'error') {
    throw new BrowserAssistanceError('The employer application page returned a server error. Maxer stopped without retrying.', 502);
  }
  if (nextUrl.toString() === currentUrl.toString()) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'Apply control did not produce a detectable page transition', {
      provider: session.details.provider,
      pageKind: nextKind,
      controls: nextControls.length
    }, 'warn');
    throw new BrowserAssistanceError('Maxer clicked Apply but could not confirm that the employer opened an application form. Continue in the visible browser.', 409);
  }
  await requireRunningBrowserSession(session);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'employer Apply navigation completed', {
    provider: session.details.provider,
    host: nextUrl.hostname,
    pageKind: nextKind,
    controls: nextControls.length
  });
  return true;
}

export interface BrowserFormProgressState {
  url: string;
  stepFingerprint: string;
  controlFingerprint: string;
  invalidControlIds: string[];
  alertFingerprints: string[];
}

export function hasNewBrowserFormValidation(
  before: BrowserFormProgressState,
  after: BrowserFormProgressState
): boolean {
  return after.invalidControlIds.some((identity) => !before.invalidControlIds.includes(identity)) ||
    after.alertFingerprints.some((fingerprint) => !before.alertFingerprints.includes(fingerprint));
}

export function hasBrowserFormAdvanced(
  before: BrowserFormProgressState,
  after: BrowserFormProgressState
): boolean {
  return !hasNewBrowserFormValidation(before, after) && (
    before.url !== after.url ||
    before.stepFingerprint !== after.stepFingerprint ||
    before.controlFingerprint !== after.controlFingerprint
  );
}

async function inspectBrowserFormProgress(page: BrowserPage): Promise<BrowserFormProgressState> {
  const signals = await page.locator('body').evaluate(() => {
    const visible = (element: Element) => {
      const style = getComputedStyle(element);
      return element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
        style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
        !element.closest('[aria-hidden="true"]');
    };
    const clean = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 180);
    const identity = (element: Element) => {
      const attributes = ['id', 'name', 'role', 'autocomplete', 'aria-label', 'aria-labelledby', 'aria-current', 'aria-selected',
        'data-testid', 'data-automation-id', 'data-field-id'];
      return [element.tagName.toLowerCase(), ...attributes.map((name) => element.getAttribute(name) ?? '')].join('|');
    };
    const controls = Array.from(document.querySelectorAll(
      'input:not([type="hidden"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, [role="combobox"], [role="radio"], [role="checkbox"]'
    )).filter(visible).map((element, index) => identity(element) + '|' + index);
    const steps = Array.from(document.querySelectorAll(
      '[aria-current="step"], [aria-current="page"], [data-testid*="step"], [data-automation-id*="step"], h1, h2, [role="heading"]'
    )).filter(visible).slice(0, 12).map((element) =>
      identity(element) + '|' + clean(element.textContent ?? '')
    );
    const invalid = Array.from(document.querySelectorAll(
      'input:invalid, textarea:invalid, select:invalid, [aria-invalid="true"]'
    )).filter(visible).map((element, index) => identity(element) + '|' + index);
    const alerts = Array.from(document.querySelectorAll(
      '[role="alert"], [aria-live], [data-field-error], .error, .error-message, .field-error'
    )).filter(visible).map((element, index) =>
      identity(element) + '|' + index + '|' + clean(element.textContent ?? '')
    );
    return { controls, steps, invalid, alerts };
  });
  return {
    url: await page.url(),
    stepFingerprint: createHash('sha256').update(JSON.stringify(signals.steps)).digest('hex'),
    controlFingerprint: createHash('sha256').update(JSON.stringify(signals.controls)).digest('hex'),
    invalidControlIds: signals.invalid.map((identity) => createHash('sha256').update(identity).digest('hex')),
    alertFingerprints: signals.alerts.map((signal) => createHash('sha256').update(signal).digest('hex'))
  };
}

async function collectBrowserValidationErrors(page: BrowserPage, provider: BrowserProvider): Promise<string[]> {
  const selector = await resolveApplicationFormFieldSelector(page, provider);
  return page.locator(selector + ', [role="alert"], [aria-live], [data-field-error], .error-message, .field-error')
    .evaluateAll((elements) => {
      const visible = (element: Element) => {
        const style = getComputedStyle(element);
        return element.getClientRects().length > 0 && style.visibility !== 'hidden' &&
          style.display !== 'none' && element.getAttribute('aria-hidden') !== 'true' &&
          !element.closest('[aria-hidden="true"]');
      };
      const clean = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 220);
      const errors = new Set<string>();
      for (const element of elements) {
        if (!visible(element)) continue;
        const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
        const isControl = element.matches('input, textarea, select, [role="combobox"]');
        if (!isControl) {
          const message = clean(element.textContent ?? '');
          if (message && errors.size < 12) errors.add(message);
          continue;
        }
        const role = element.getAttribute('role') ?? '';
        const container = role === 'combobox'
          ? element.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]')
          : null;
        const selectedValue = role === 'combobox'
          ? Array.from(container?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
              .map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(', ')
          : '';
        const hiddenRequiredInput = role === 'combobox'
          ? container?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null
          : null;
        const effectiveValue = role === 'combobox'
          ? selectedValue || hiddenRequiredInput?.value?.trim() || ''
          : String(control.value ?? '').trim();
        const required = control.required || control.getAttribute('aria-required') === 'true' ||
          control.getAttribute('data-required') === 'true' || Boolean(hiddenRequiredInput?.required);
        const hiddenRequiredInvalid = Boolean(hiddenRequiredInput && (
          hiddenRequiredInput.getAttribute('aria-invalid') === 'true' || !hiddenRequiredInput.checkValidity()
        ));
        const nativeInvalid = role !== 'combobox' && element.matches('input, textarea, select')
          ? !control.checkValidity()
          : false;
        const invalid = control.getAttribute('aria-invalid') === 'true' || hiddenRequiredInvalid || nativeInvalid;
        if (!invalid && !(required && !effectiveValue)) continue;

        const group = element.closest('fieldset, [role="group"]');
        const fieldContainer = element.closest('[data-automation-id="formField"], .field, .form-field, [data-testid="field"], [data-test="field"], [data-field]');
        const labelledBy = (element.getAttribute('aria-labelledby') ?? '').split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
        const label = clean([
          ...Array.from(control.labels ?? []).map((item) => item.textContent ?? ''),
          labelledBy,
          element.getAttribute('aria-label') ?? '',
          group?.querySelector('legend')?.textContent ?? group?.getAttribute('aria-label') ?? '',
          fieldContainer?.querySelector('label, legend, [data-automation-id="label"], [data-testid="label"]')?.textContent ?? '',
          element.getAttribute('placeholder') ?? ''
        ].filter(Boolean).join(' ')) || 'Required field';
        const describedBy = (element.getAttribute('aria-errormessage') ?? '') + ' ' +
          (element.getAttribute('aria-describedby') ?? '');
        const describedErrors = describedBy.trim().split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? '')
          .filter(Boolean);
        const nearbyErrors = Array.from(fieldContainer?.querySelectorAll('[role="alert"], [aria-live], .error, .error-message, [data-field-error]') ?? [])
          .filter(visible).map((item) => item.textContent ?? '');
        const nativeMessage = 'validationMessage' in control ? control.validationMessage : '';
        const message = clean([...describedErrors, ...nearbyErrors, nativeMessage].filter(Boolean).join(' ')) ||
          (required ? 'This required field is incomplete.' : 'The employer rejected this field.');
        if (errors.size < 12) errors.add(label + ': ' + message);
      }
      return [...errors].slice(0, 12);
    });
}
export interface BrowserFormCheckpointControlIdentity {
  index: number;
  tagName: string;
  type: string;
  name: string;
  id: string;
  autocomplete: string;
  label: string;
  required: boolean;
}

export function createBrowserFormCheckpointHash(
  path: string,
  controls: readonly BrowserFormCheckpointControlIdentity[]
): string {
  return createHash('sha256').update(JSON.stringify({ path, controls })).digest('hex');
}

export async function getApplicationFormCheckpointHash(applicationId: string): Promise<string> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) ||
      !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before reading its form checkpoint.', 409);
  }
  await requireRunningBrowserSession(session);
  const pageUrl = new URL(await session.page.url());
  if (!isPermittedBrowserRequestUrl(pageUrl.href, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on the permitted host.', 403);
  }
  const fieldSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const controls = await session.page.locator(fieldSelector).evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      if (!['input', 'textarea', 'select'].includes(tagName) ||
          (control instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image', 'password', 'file'].includes(type)) ||
          control.disabled || control.getClientRects().length === 0 ||
          getComputedStyle(control).visibility === 'hidden' || getComputedStyle(control).display === 'none' ||
          control.getAttribute('aria-hidden') === 'true' || control.closest('[aria-hidden="true"]')) return [];
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '').join(' ');
      return [{
        index,
        tagName,
        type,
        name: (control.getAttribute('name') ?? '').slice(0, 160),
        id: control.id.slice(0, 160),
        autocomplete: (control.getAttribute('autocomplete') ?? '').slice(0, 80),
        label: labels.replace(/\s+/g, ' ').trim().slice(0, 200),
        required: control.required || control.getAttribute('aria-required') === 'true'
      }];
    }).slice(0, 500)
  );
  pageUrl.hash = '';
  return createBrowserFormCheckpointHash(pageUrl.pathname, controls);
}

export async function advanceApplicationFormStep(applicationId: string): Promise<{
  advanced: boolean;
  missingFields: string[];
  validationErrors: string[];
}> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted employer browser before advancing the application.', 409);
  }
  await requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on the permitted host.', 403);
  }

  const pageInspection = await session.page.inspect();
  const pageControls = await getBrowserPageControlSignals(session.page, session.details.provider);
  const pageKind = classifyBrowserPageKind(pageInspection, pageControls);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application step page classified', {
    provider: session.details.provider,
    pageKind,
    controls: pageControls.length,
    hasMainDocumentStatus: pageInspection.httpStatus !== null
  });
  if (pageKind !== 'application_form') {
    if (pageKind === 'verification') throw new BrowserAssistanceError('Complete the employer verification manually before continuing.', 423);
    if (pageKind === 'email_verification') throw new BrowserAssistanceError('Complete the employer email verification in the visible browser, then continue Auto Apply.', 423);
    if (pageKind === 'session_expired') throw new BrowserAssistanceError('The employer session expired. Sign in again in the visible browser, then continue Auto Apply.', 423);
    if (pageKind === 'already_applied') throw new BrowserAssistanceError('The employer indicates that an application already exists. Maxer will not submit again.', 409);
    if (pageKind === 'login' || pageKind === 'account_creation') throw new BrowserAssistanceError('Complete the employer sign-in or account creation in the visible browser, then continue Auto Apply.', 423);
    if (pageKind === 'closed_posting') throw new BrowserAssistanceError('This employer posting is closed or no longer accepting applications.', 410);
    if (pageKind === 'confirmation') throw new BrowserAssistanceError('The employer page shows an application confirmation. Maxer will not submit again.', 409);
    if (pageKind === 'error') throw new BrowserAssistanceError('The employer application page returned a server error.', 502);
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'no application form detected; refusing to advance', { provider: session.details.provider, pageKind }, 'warn');
    return { advanced: false, missingFields: [], validationErrors: [] };
  }
  const selector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const rawFields = await session.page.locator(selector).evaluateAll((elements) =>
    elements.flatMap((element) => {
      const control = element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;
      const tagName = control.tagName.toLowerCase();
      const type = control instanceof HTMLInputElement ? control.type.toLowerCase() : tagName;
      if (!['input', 'textarea', 'select'].includes(tagName) ||
          (control instanceof HTMLInputElement && ['hidden', 'submit', 'button', 'reset', 'image', 'password'].includes(type)) ||
          control.disabled || ((control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) && control.readOnly) ||
          control.getClientRects().length === 0 || getComputedStyle(control).visibility === 'hidden' ||
          getComputedStyle(control).display === 'none' || control.getAttribute('aria-hidden') === 'true' || control.closest('[aria-hidden="true"]')) return [];
      const labels = Array.from(control.labels ?? []).map((label) => label.textContent ?? '');
      const group = control.closest('fieldset, [role="group"]');
      const groupLabel = group?.querySelector('legend')?.textContent ??
        group?.getAttribute('aria-label') ??
        (group?.getAttribute('aria-labelledby') ?? '').split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
      const labelledBy = (control.getAttribute('aria-labelledby') ?? '').split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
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
      const fieldMetadata = window.__maxerBrowserPageHelpers?.extractFieldMetadata(control);
      const role = control.getAttribute('role') ?? '';
      const selectedValue = role === 'combobox' ? Array.from(control.closest('[class*="select__container"]')?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"]') ?? [])
          .map((item) => (item.textContent ?? '').trim()).filter(Boolean).join(', ') : '';
      const hiddenRequiredInput = role === 'combobox'
        ? control.closest('[class*="select__container"]')?.querySelector('input[required][aria-hidden="true"]') as HTMLInputElement | null
        : null;
      const rawLabel = fieldMetadata?.label || (isChoice ? groupLabel || containerLabel : '') ||
        labels.join(' ') || control.getAttribute('aria-label') || labelledBy ||
        containerLabel || control.getAttribute('placeholder') || control.getAttribute('name') || control.id;
      const label = (rawLabel || (control.required || control.getAttribute('aria-required') === 'true'
        ? 'Unlabeled required field (' + type + ')'
        : 'Unlabeled field (' + type + ')'))
        .replace(/\s+/g, ' ').trim().slice(0, 200);
      return [{
        label,
        name: control.getAttribute('name') || group?.id || control.id,
        type,
        role,
        groupLabel: fieldMetadata?.groupLabel || groupLabel || containerLabel,
        required: fieldMetadata?.required || control.required || control.getAttribute('aria-required') === 'true',
        valid: control.checkValidity() && (!hiddenRequiredInput || hiddenRequiredInput.checkValidity()) &&
          control.getAttribute('aria-invalid') !== 'true',
        answered: control instanceof HTMLInputElement && ['radio', 'checkbox'].includes(type)
          ? control.checked
          : type === 'file'
            ? control instanceof HTMLInputElement && (control.files?.length ?? 0) > 0
            : role === 'combobox' ? Boolean(selectedValue) : control.value.trim().length > 0
      }];
    })
  );
  const fields = rawFields.map((field) => ({ ...field, label: cleanBrowserLabel(field.label), groupLabel: cleanBrowserLabel(field.groupLabel) }));
  const missing = new Set<string>();
  const choiceGroups = new Map<string, { type: string; required: boolean; answered: boolean; valid: boolean; label: string }>();
  for (const field of fields) {
    if (field.type === 'radio' || field.type === 'checkbox') {
      const key = field.type + ':' + (field.name || field.label) + ':' + field.label;
      const group = choiceGroups.get(key) ?? {
        type: field.type, required: false, answered: false, valid: false, label: field.label
      };
      group.required ||= field.required;
      group.answered ||= field.answered;
      group.valid ||= field.valid;
      choiceGroups.set(key, group);
    } else if (field.required && (!field.answered || !field.valid)) {
      missing.add(field.label);
    }
  }
  for (const group of choiceGroups.values()) {
    const missingChoice = group.type === 'checkbox'
      ? !group.answered
      : !group.answered || !group.valid;
    if (group.required && missingChoice) missing.add(group.label);
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form fields inspected', { provider: session.details.provider, fields: fields.length, missingRequired: missing.size });
  if (missing.size) return { advanced: false, missingFields: [...missing], validationErrors: await collectBrowserValidationErrors(session.page, session.details.provider) };

  const buttons = await session.page.locator('button, input[type="submit"], [role="button"]').evaluateAll((elements) =>
    elements.flatMap((element, index) => {
      const control = element as HTMLElement | HTMLInputElement;
      if (control.getClientRects().length === 0 ||
          getComputedStyle(control).visibility === 'hidden' ||
          control.getAttribute('aria-disabled') === 'true' ||
          (control instanceof HTMLButtonElement && control.disabled) ||
          (control instanceof HTMLInputElement && control.disabled)) return [];
      const form = control.closest('form');
      const applicationRoot = form ?? control.closest(
        '[data-automation-id*="application"], [data-testid*="application"], [data-test*="application"], [class*="application"], main, [role="main"]'
      ) ?? document.body;
      const formSignal = [
        form?.id, form?.getAttribute('name'), form?.className, form?.getAttribute('action'),
        applicationRoot.id, applicationRoot.getAttribute('data-automation-id'),
        applicationRoot.getAttribute('data-testid'), applicationRoot.getAttribute('class')
      ].filter(Boolean).join(' ');
      const hasApplicationContext = Boolean(form?.querySelector('input[type="file"]')) ||
        /\b(application|candidate|job application)\b/i.test(formSignal) ||
        Array.from(applicationRoot.querySelectorAll('input, textarea, select')).filter((field) => {
          if ((field as HTMLInputElement).disabled || field.getClientRects().length === 0) return false;
          const label = [
            ...Array.from((field as HTMLInputElement).labels ?? []).map((item) => item.textContent ?? ''),
            field.getAttribute('aria-label') ?? '',
            field.getAttribute('placeholder') ?? '',
            field.getAttribute('name') ?? '',
            (field as HTMLElement).id
          ].join(' ').replace(/[._-]+/g, ' ').replace(/\s+/g, ' ').trim();
          return /\b(first name|last name|given name|family name|email|phone|resume|cover letter|work authorization|years of experience)\b/i.test(label);
        }).length >= 2;
      if (!hasApplicationContext) return [];
      const label = (control instanceof HTMLInputElement ? control.value : control.innerText || control.getAttribute('aria-label') || '')
        .replace(/\s+/g, ' ').trim();
      if (!/^(?:next|next step|continue|continue to next step|continue to next section|save and continue|review|review application|review your application|continue to review)$/i.test(label)) return [];
      return [{ index, label }];
    })
  );
  if (!buttons.length) {
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'no supported form progression control found', { provider: session.details.provider, fields: fields.length }, 'warn');
    return { advanced: false, missingFields: [], validationErrors: [] };
  }
  const longestLabel = Math.max(...buttons.map((button) => button.label.length));
  const best = buttons.filter((button) => button.label.length === longestLabel);
  if (best.length !== 1) return { advanced: false, missingFields: [], validationErrors: [] };
  const beforeInspection = await session.page.inspect();
  const beforeProgress = await inspectBrowserFormProgress(session.page);
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'advancing application form', { provider: session.details.provider, buttons: buttons.length });
  await session.page.locator('button, input[type="submit"], [role="button"]').nth(best[0]!.index)
    .click({ timeout: 2000 });
  let afterInspection = beforeInspection;
  let afterProgress = beforeProgress;
  let newValidationDetected = false;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    await requireRunningBrowserSession(session);
    afterInspection = await session.page.inspect();
    afterProgress = await inspectBrowserFormProgress(session.page);
    newValidationDetected = hasNewBrowserFormValidation(beforeProgress, afterProgress);
    if (newValidationDetected || hasBrowserFormAdvanced(beforeProgress, afterProgress)) break;
  }
  if (!isPermittedBrowserRequestUrl(afterInspection.url, session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer form moved outside the permitted host. Automation stopped.', 403);
  }
  const advanced = hasBrowserFormAdvanced(beforeProgress, afterProgress);
  if (!advanced) {
    const validationErrors = await collectBrowserValidationErrors(session.page, session.details.provider);
    recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form did not advance', {
      provider: session.details.provider,
      fields: fields.length,
      validationErrorCount: validationErrors.length
    }, 'warn');
    return { advanced: false, missingFields: [], validationErrors };
  }
  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'application form advanced', { provider: session.details.provider });
  return { advanced: true, missingFields: [], validationErrors: [] };
}

export async function autofillConfirmedProfile(applicationId: string): Promise<BrowserAutofillResult> {
  const session = activeSession;
  if (!session || session.details.applicationId !== applicationId || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the assisted browser for this application before autofilling.', 409);
  }
  try { requireApplicationCapability(applicationId, 'autofill'); }
  catch (error) { throw new BrowserAssistanceError(error instanceof Error ? error.message : 'Autofill is not permitted.', 403); }
  await requireRunningBrowserSession(session);
  if (!isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('The employer page is no longer on a supported destination. Autofill was stopped.', 409);
  }

  const profile = getConfirmedResumeProfile();
  if (!profile) {
    throw new BrowserAssistanceError('Confirm your resume profile before using autofill.', 409);
  }

  const debugEnabled = getSearchPreferences().browserDebugEnabled ?? false;
  const mappingConfig = getApplicationAdapterMappingConfig(applicationId);
  const baseSelector = await resolveApplicationFormFieldSelector(session.page, session.details.provider);
  const selector = [...new Set([baseSelector, ...mappingConfig.landingPage.applicationFormSelectors])].join(', ');
  const currentPageUrl = new URL(await session.page.url());
  const pageUrl = currentPageUrl.origin + currentPageUrl.pathname;
  const greenhouseSchema = await loadGreenhouseApplicationSchema(session.page, session.details.provider);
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
      const hasComboboxSignals = control instanceof HTMLInputElement && control.type === 'text' && (
        Boolean(control.getAttribute('aria-controls') || control.getAttribute('aria-owns')) ||
        ['list', 'both'].includes((control.getAttribute('aria-autocomplete') ?? '').toLowerCase()) ||
        Boolean(control.closest('[class*="select__container"], [class*="select__control"], [class*="select__input"], [data-testid*="select"], [data-automation-id*="select"]'))
      );
      const role = rawRole === 'combobox' || (!rawRole && hasComboboxSignals) ? 'combobox' : rawRole;
      const selectedValue = role === 'combobox' ? Array.from(control.closest('[class*="select__container"], [data-testid*="select"], [data-automation-id*="select"]')?.querySelectorAll('[class*="single-value"], [class*="multi-value__label"], [data-testid*="single-value"]') ?? [])
          .map((item) => (item.textContent ?? '').trim()).filter(Boolean).join(', ') : '';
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

  const controls = rawControls.map((control) => ({
    ...control,
    label: cleanBrowserLabel(control.label),
    groupLabel: cleanBrowserLabel(control.groupLabel),
    ariaLabel: cleanBrowserLabel(control.ariaLabel),
    placeholder: cleanBrowserLabel(control.placeholder)
  }));
  const profileFieldForControl = (control: BrowserFormField): ApplicationProfileField | null => {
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
    const exactSchemaName = schemaMatches.length === 1 ? schemaMatches[0]!.name : undefined;
    const signals = buildBrowserFieldIdentitySignals(control, exactSchemaName);
    const controlValue = control.type === 'checkbox' || control.type === 'radio'
      ? control.checked ? 'checked' : ''
      : control.role === 'combobox' ? control.selectedValue ?? '' : control.value ?? '';
    const state = control.disabled ? 'disabled' as const
      : control.readOnly ? 'readonly' as const
      : controlValue.trim() ? (control.valid ? 'populated' as const : 'invalid' as const)
      : 'blank' as const;
    return {
      id: control.uid,
      label: cleanBrowserLabel(control.label || control.ariaLabel || control.placeholder || '').slice(0, 160),
      tagName: control.tagName as 'input' | 'textarea' | 'select',
      type: control.type,
      role: control.role ?? '',
      widget: classifyApplicationFormWidget(control),
      classification: profileFieldForControl(control),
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
    if (schemaMatches.length === 1 && schemaMatches[0]!.options.length &&
        control.tagName.toLowerCase() === 'input' && control.type.toLowerCase() === 'text') {
      control.role = 'combobox';
    }
  }
  const orderedControls = [...controls].sort((left, right) =>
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
    const exactSchemaField = schemaMatches.length === 1 && controls.filter((candidate) =>
      candidate.name === schemaMatches[0]!.name || candidate.id === schemaMatches[0]!.name
    ).length === 1 ? schemaMatches[0] : undefined;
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
    if (existingValue && !hasGeneratedPhoneDialCode) {
      if (control.required && !control.valid) {
        skipped.push({ field: fieldLabel, reason: 'The employer field already contains a value that fails validation. Maxer did not overwrite it.' });
      }
      continue;
    }
    if (field === 'country' && !isConfirmedCurrentResidenceCountry(control) && !isConfirmedPhoneCountryControl(control)) {
      if (control.required) skipped.push({ field: fieldLabel, reason: 'This country field does not clearly identify current residence. Maxer will not assume it is your residence country.' });
      continue;
    }
    const rawValue = confirmedProfileFieldValueForControl(field, control, profile, controls);
    const value = formatProfileDateForControl(field, rawValue, control.type, control.label ?? '', control.placeholder ?? '');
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
          if (candidateSchema.length === 1 && candidateSchema[0]!.options.length &&
              candidate.tagName === 'input' && candidate.type === 'text') {
            candidate.role = 'combobox';
          }
        }
  
        const controlIndex = resolveConfirmedProfileControlIndex(control, currentControls);
        if (controlIndex === null) {
          if (control.required) skipped.push({ field: fieldLabel, reason: 'Maxer could not uniquely match this employer field after the form updated.' });
          continue;
        }
        currentMaxLength = currentControls[controlIndex]!.maxLength;
        locator = session.page.locator(selector).nth(controlIndex);
      }
      if (!(await locator.isVisible()) || !(await locator.isEnabled())) {
        skipped.push({ field: fieldLabel, reason: 'The matching employer field is hidden or disabled.' });
        continue;
      }
      let phoneCountry: { code: string; dialCode: string } | null = null;
      if (field === 'phone' && control.dataIntlTelInputId) {
        operationStage = 'initialize_phone_country';
        phoneCountry = await ensureInternationalPhoneCountry(session.page, locator, profile.country ?? '');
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
      if ((currentValue && !currentPhoneDialCode) || (control.role === 'combobox' && control.selectedValue?.trim())) continue;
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
        const selectedValues = matches.map((items) => items[0]!.value);
        attemptedWrite = true;
        evidenceMappingRule = matches.every((items, index) =>
          [items[0]!.label, items[0]!.value].some((candidate) =>
            normalizeApplicationAnswerOption(candidate) === normalizeApplicationAnswerOption(requested[index]!)
          )
        ) ? 'exact_option' : 'closed_alias';
        await locator.selectOption(selectedValues, { timeout: 2500 });
        const selected = await locator.evaluate((element) =>
          Array.from((element as HTMLSelectElement).selectedOptions).map((option) => option.label || option.textContent || '')
        );
        const expected = matches.map((items) => normalizeApplicationAnswerOption(items[0]!.label));
        readbackMatchesSource = selected.length === expected.length &&
          expected.every((item) => selected.map(normalizeApplicationAnswerOption).includes(item));
        retainedValue = selected.join(', ');
      } else if (control.role === 'combobox') {
        operationStage = 'select_combobox_option';
        attemptedWrite = true;
        const selection = await selectBrowserComboboxOption(session.page, locator, fieldLabel, value, field, profile, control);
        if (field === 'country' && isConfirmedPhoneCountryControl(control)) {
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
        const matches = options.filter((option) =>
          applicationAnswerMatchesOption(fieldLabel, value, option.label, option.value) ||
          confirmedProfileOptionMatches(field, value, option.label, option.value, control)
        );
        if (matches.length !== 1) {
          if (control.required) skipped.push({ field: fieldLabel, reason: 'Your confirmed profile country does not uniquely match an available employer option.' });
          continue;
        }
        attemptedWrite = true;
        await locator.selectOption(matches[0]!.value, { timeout: 2500 });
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
        recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'profile field validation failed', {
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
      verifiedFields.add(field === 'country'
        ? isConfirmedPhoneCountryControl(control) ? 'Phone country' : 'Country of residence'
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

  recordBrowserDebug(getSearchPreferences().browserDebugEnabled ?? false, 'browser', 'confirmed profile autofill summary', {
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

export async function handoffExternalCredentialToActiveBrowser(
  expectedHost: string,
  credential: { username: string | null; password: string }
): Promise<{ usernameFilled: boolean; passwordFilled: boolean; host: string }> {
  const session = activeSession;
  if (!session || (await session.page.isClosed()) || !(await session.driverSession.isConnected())) {
    throw new BrowserAssistanceError('Open the visible assisted browser for this application before handing off credentials.', 409);
  }
  const applicationId = session.details.applicationId;
  const target = getBrowserTarget(applicationId);
  let currentUrl: URL;
  try { currentUrl = new URL(await session.page.url()); } catch { throw new BrowserAssistanceError('The active browser page is not a valid destination.', 409); }
  if (!target || target.host !== expectedHost || session.details.host !== expectedHost ||
      currentUrl.protocol !== 'https:' || currentUrl.hostname.toLowerCase() !== expectedHost ||
      !isPermittedBrowserRequestUrl(await session.page.url(), session.details.provider, session.details.host)) {
    throw new BrowserAssistanceError('Credential handoff was blocked because the active page does not exactly match the linked password-manager URL.', 403);
  }
  if (!credential.password || credential.password.length > 2048) {
    throw new BrowserAssistanceError('The selected password-manager item has no valid password.', 422);
  }

  const passwordFields = session.page.locator('input[type="password"]:visible');
  if (await passwordFields.count() !== 1) {
    throw new BrowserAssistanceError('Credential handoff requires exactly one visible password field. Nothing was filled.', 422);
  }
  const passwordField = passwordFields.first();
  if (!(await passwordField.isEnabled()) || await passwordField.isDisabled() || (await passwordField.inputValue()).trim()) {
    throw new BrowserAssistanceError('The password field is disabled or already contains a value. Nothing was overwritten.', 409);
  }
  const passwordSignal = await passwordField.evaluate((element) => {
    const input = element as HTMLInputElement;
    return [
      input.autocomplete,
      input.name,
      input.id,
      input.getAttribute('aria-label') ?? '',
      Array.from(input.labels ?? []).map((label) => label.textContent ?? '').join(' ')
    ].join(' ').toLowerCase();
  });
  if (!passwordSignal.includes('current-password') && !/(current password|login password|sign in password|sign-in password)/.test(passwordSignal)) {
    throw new BrowserAssistanceError('The password field is not identified as an existing sign-in field. Nothing was filled.', 422);
  }

  let usernameFieldIndex: number | null = null;
  if (credential.username) {
    const usernameCandidates = await session.page.locator('input:visible').evaluateAll((elements) =>
      elements.flatMap((element, index) => {
        const input = element as HTMLInputElement;
        const signal = [
          input.getAttribute('autocomplete') ?? '',
          input.getAttribute('name') ?? '',
          input.id,
          input.getAttribute('aria-label') ?? '',
          input.getAttribute('placeholder') ?? '',
          Array.from(input.labels ?? []).map((label) => label.textContent ?? '').join(' ')
        ].join(' ').toLowerCase();
        if (input.disabled || input.readOnly || input.type === 'password' || !['text', 'email'].includes(input.type)) return [];
        if (input.getClientRects().length === 0 || !(/username|user name|login/.test(signal) || input.autocomplete.toLowerCase() === 'username')) return [];
        return [{ index, value: input.value }];
      })
    );
    if (usernameCandidates.length > 1) {
      throw new BrowserAssistanceError('More than one possible username field was found. Nothing was filled.', 422);
    }
    if (usernameCandidates.length === 1 && !usernameCandidates[0]!.value.trim()) usernameFieldIndex = usernameCandidates[0]!.index;
  }

  if (usernameFieldIndex !== null) {
    await session.page.locator('input:visible').nth(usernameFieldIndex).fill(credential.username!, { timeout: 2500 });
  }
  await passwordField.fill(credential.password, { timeout: 2500 });
  return { usernameFilled: usernameFieldIndex !== null, passwordFilled: true, host: expectedHost };
}



export async function stopBrowserProfileSession(accountId: string): Promise<boolean> {
  const current = activeSession;
  if (!current || current.details.accountId !== accountId) return false;
  return stopApplicationBrowserAssistance(current.details.applicationId);
}

export async function stopApplicationBrowserAssistance(applicationId: string): Promise<boolean> {
  if (!activeSession || activeSession.details.applicationId !== applicationId) return false;
  const current = activeSession;
  activeSession = null;
  if (current.monitor) clearInterval(current.monitor);
  if (current.leaseHeartbeat) clearInterval(current.leaseHeartbeat);
  current.monitor = null;
  current.leaseHeartbeat = null;
  await current.driverSession.close();
  current.details.status = 'stopped';
  current.details.attention = null;
  persistBrowserSession(current.details);
  return true;
}

export function getApplicationBrowserAssistanceSession(applicationId: string): BrowserAssistanceSession | null {
  initializeBrowserSessionRecovery();
  return activeSession?.details.applicationId === applicationId ? activeSession.details : persistedBrowserSession(applicationId);
}
