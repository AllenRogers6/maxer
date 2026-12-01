import { createHmac } from 'node:crypto';
import { classifyConfirmedProfileField, type BrowserFormField, type ConfirmedProfileField } from './browser-assistance-profile.js';
import { cleanQuestionText, humanizeQuestionName } from './browser-assistance-questions.js';
import type { ApplicationFormModel } from './application-form-model.js';
import type { ApplicationFillPlan } from './application-fill-plan.js';
import type { BrowserFieldEvidenceRecord } from './application-field-evidence.js';
import type { GreenhouseApplicationSchema, GreenhouseSchemaField } from './browser-assistance-greenhouse.js';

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
  files: Array<{
    name: string; sizeBytes: number; contentType: string; sha256?: string | null;
    documentExportId?: string | null;
    documentType?: 'resume_tailoring' | 'cover_letter' | 'uploaded_resume';
    documentId?: string; documentVersion?: number; format?: 'txt' | 'pdf' | 'docx' | null;
    evidenceSource?: 'maxer_upload_verified';
  }>;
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

export function buildBrowserReviewValueFingerprints(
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
    const ignorePerOptionValidity = isChoice && type === 'checkbox' && control.required;
    const standardValue = standardField ? standardFieldValues.get(index) : undefined;
    const valueFingerprint = valueFingerprints.get(index);
    const field: BrowserReviewField = {
      label,
      type: tagName === 'input' ? type : tagName,
      required: control.required,
      status: standardField
        ? (populatedStandardFields.has(index) || selected) && control.valid !== false ? 'populated' : 'empty'
        : isChoice
          ? selected ? 'manual-review' : control.required ? 'empty' : 'manual-review'
          : control.answered === false || control.valid === false ? 'empty' : 'manual-review',
      invalid: !ignorePerOptionValidity && control.valid === false,
      ...(standardValue !== undefined ? { value: standardValue.slice(0, 500) } : {}),
      ...(valueFingerprint !== undefined ? { valueFingerprint } : {})
    };
    const groupKey = isChoice
      ? 'choice:' + type + ':' + (control.groupName || control.name) + ':' + label
      : tagName + ':' + (control.name || control.id || index) + ':' + index;
    const existing = fields.get(groupKey);
    if (!existing) fields.set(groupKey, field);
    else {
      existing.required ||= control.required;
      if (!ignorePerOptionValidity) existing.invalid ||= control.valid === false;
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
