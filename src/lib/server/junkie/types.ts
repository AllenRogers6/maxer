export type JunkieWidget =
  | 'native-text'
  | 'native-select'
  | 'date-picker'
  | 'radio'
  | 'checkbox'
  | 'switch'
  | 'combobox'
  | 'listbox'
  | 'spinbutton'
  | 'slider'
  | 'contenteditable'
  | 'file-upload'
  | 'custom'
  | 'unsupported';

export type JunkieQuestionKind =
  | 'short-text'
  | 'long-text'
  | 'single-choice'
  | 'multi-select'
  | 'checkbox'
  | 'date'
  | 'number'
  | 'file'
  | 'email'
  | 'url'
  | 'telephone'
  | 'unknown';

export type JunkieProfileField =
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'city'
  | 'state'
  | 'postalCode'
  | 'country'
  | 'linkedinUrl'
  | 'githubUrl'
  | 'portfolioUrl';

export type JunkieEvidenceKind =
  | 'schema'
  | 'identifier'
  | 'autocomplete'
  | 'accessible-name'
  | 'role'
  | 'specialized-type';

export interface JunkieControlDescriptor {
  index?: number;
  reviewedUid?: string;
  tagName: string;
  type?: string;
  role?: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  label?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaHasPopup?: string;
  ariaPressed?: string;
  placeholder?: string;
  title?: string;
  description?: string;
  groupName?: string;
  groupLabel?: string;
  formId?: string;
  formName?: string;
  formLabel?: string;
  sectionLabel?: string;
  stepLabel?: string;
  stepId?: string;
  frameUrl?: string;
  repeaterId?: string;
  repeaterItemId?: string;
  repeaterItemStable?: boolean;
  dataAutomationId?: string;
  dataTestId?: string;
  dataTest?: string;
  dataQa?: string;
  dataFieldId?: string;
  contentEditable?: boolean;
  multiline?: boolean;
  multiple?: boolean;
  required?: boolean;
  disabled?: boolean;
  readOnly?: boolean;
  value?: string;
  selectedValue?: string;
  checked?: boolean;
  selected?: boolean;
  invalid?: boolean;
  maxLength?: number;
  options?: readonly { label: string; value?: string; selected?: boolean; disabled?: boolean }[];
  schemaName?: string;
}

export interface JunkieEvidenceSignal {
  kind: JunkieEvidenceKind;
  value: string;
}

export interface JunkieControlAssessment {
  widget: JunkieWidget;
  questionKind: JunkieQuestionKind;
  prompt: string;
  normalizedPrompt: string;
  profileField: JunkieProfileField | null;
  analysis: JunkieQuestionAnalysis;
  sensitive: boolean;
  requiresReview: boolean;
  required: boolean;
  answered: boolean;
  invalid: boolean;
  confidence: number;
  evidence: JunkieEvidenceSignal[];
}

export type JunkieAnswerFormat =
  | 'text' | 'long-text' | 'email' | 'url' | 'telephone'
  | 'date' | 'date-month' | 'date-week' | 'time' | 'datetime-local'
  | 'number' | 'single-choice' | 'multi-select' | 'boolean' | 'file' | 'unknown';

export type JunkieCardinality = 'one' | 'many' | 'boolean' | 'unknown';
export type JunkieRiskLevel = 'low' | 'medium' | 'high' | 'sensitive';

export type JunkieQuestionIntent =
  | 'work-eligibility' | 'self-identification' | 'compensation' | 'health-accommodation'
  | 'consent-attestation' | 'background-screening' | 'relocation' | 'travel'
  | 'work-location' | 'work-mode' | 'availability' | 'start-date' | 'references'
  | 'certifications' | 'skills' | 'education' | 'employment-history'
  | 'experience-duration' | 'personal-contact' | 'application-screening' | 'unknown';

export interface JunkieQuestionAnalysis {
  intent: JunkieQuestionIntent;
  risk: JunkieRiskLevel;
  answerFormat: JunkieAnswerFormat;
  cardinality: JunkieCardinality;
  confidence: number;
  signals: string[];
  requiresReview: boolean;
}
