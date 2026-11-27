export type BrowserFieldSignalKind =
  | 'ats_schema'
  | 'control_identifier'
  | 'autocomplete'
  | 'accessible_name'
  | 'specialized_control';

export interface BrowserFieldIdentityInput {
  tagName: string;
  type: string;
  name?: string;
  id?: string;
  autocomplete?: string;
  role?: string;
  groupLabel?: string;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  dataIntlTelInputId?: string;
  dataAutomationId?: string;
  dataTestId?: string;
  dataTest?: string;
  dataQa?: string;
  dataFieldId?: string;
  ariaLabelledBy?: string;
}

export interface BrowserFieldEvidenceSignal {
  kind: BrowserFieldSignalKind;
  value: string;
}

export type BrowserFieldValueSource = 'confirmed_profile' | 'reviewed_answer';
export type BrowserFieldMappingRule = 'profile_field' | 'exact_option' | 'closed_alias' | 'reviewed_mapping';
export type BrowserFieldVerificationResult = 'passed' | 'failed';

export interface BrowserFieldEvidenceRecord {
  fieldId: string;
  label: string;
  pageUrl: string;
  signals: BrowserFieldEvidenceSignal[];
  valueSource: BrowserFieldValueSource;
  mappingRule: BrowserFieldMappingRule;
  verifyResult: BrowserFieldVerificationResult;
  verificationReason: string;
  recordedAt: string;
}

const VALID_MAPPING_RULES = new Set<BrowserFieldMappingRule>([
  'profile_field',
  'exact_option',
  'closed_alias',
  'reviewed_mapping'
]);

function normalizedSignal(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
}

export function buildBrowserFieldIdentitySignals(
  field: BrowserFieldIdentityInput,
  exactSchemaFieldName?: string
): BrowserFieldEvidenceSignal[] {
  const name = normalizedSignal(field.name);
  const id = normalizedSignal(field.id);
  const schemaName = normalizedSignal(exactSchemaFieldName);
  if (schemaName && (schemaName === name || schemaName === id)) {
    return [{ kind: 'ats_schema', value: schemaName }];
  }

  const signals: BrowserFieldEvidenceSignal[] = [];
  const atsIdentifiers = [
    ['data-automation-id', normalizedSignal(field.dataAutomationId)],
    ['data-testid', normalizedSignal(field.dataTestId)],
    ['data-test', normalizedSignal(field.dataTest)],
    ['data-qa', normalizedSignal(field.dataQa)],
    ['data-field-id', normalizedSignal(field.dataFieldId)]
  ] as const;
  const genericAtsIdentifiers = /^(?:field|formfield|form-field|textinput|text-input|textarea|select|checkbox|radio|combobox|application|applicationform|application-form|form|input|label|prompt)$/i;
  const atsIdentifier = atsIdentifiers.find(([, value]) =>
    value.length >= 3 && value.length <= 120 && !genericAtsIdentifiers.test(value)
  );
  const labelledByIds = normalizedSignal(field.ariaLabelledBy);
  const normalizedLabelledByIds = labelledByIds.replace(/[\s_.:-]+/g, '').toLowerCase();
  const labelledByIdentifier = labelledByIds && labelledByIds.length <= 120 &&
    /^[a-zA-Z0-9_:.-]+(?:\s+[a-zA-Z0-9_:.-]+)*$/.test(labelledByIds) &&
    !genericAtsIdentifiers.test(normalizedLabelledByIds)
    ? 'aria-labelledby:' + labelledByIds
    : '';
  const identifier = name ? 'name:' + name : id ? 'id:' + id :
    atsIdentifier ? atsIdentifier[0] + ':' + atsIdentifier[1] : labelledByIdentifier;
  if (identifier) signals.push({ kind: 'control_identifier', value: identifier });

  const autocomplete = normalizedSignal(field.autocomplete)
    .split(/\s+/)
    .filter((token) => token && !['on', 'off'].includes(token.toLowerCase()))
    .join(' ');
  if (autocomplete) signals.push({ kind: 'autocomplete', value: autocomplete });

  const accessibleName = normalizedSignal(field.ariaLabel) || normalizedSignal(field.label) ||
    normalizedSignal(field.placeholder);
  if (accessibleName) signals.push({ kind: 'accessible_name', value: accessibleName });

  const type = normalizedSignal(field.type).toLowerCase();
  const phoneWidget = Boolean(normalizedSignal(field.dataIntlTelInputId)) &&
    type === 'tel';
  const specializedType = ['email', 'tel', 'url'].includes(type);
  const phoneCountryControl = field.role?.toLowerCase() === 'combobox' &&
    normalizedSignal(field.groupLabel).toLowerCase() === 'phone';
  if (specializedType || phoneWidget || phoneCountryControl) {
    signals.push({
      kind: 'specialized_control',
      value: phoneCountryControl ? 'phone-country-combobox' : type
    });
  }

  return signals;
}

export function scoreBrowserFieldIdentitySignals(signals: readonly BrowserFieldEvidenceSignal[]): number {
  if (signals.some((signal) => signal.kind === 'ats_schema' && Boolean(signal.value.trim()))) return 100;
  const weights: Record<BrowserFieldSignalKind, number> = {
    ats_schema: 100, control_identifier: 45, autocomplete: 45, accessible_name: 30, specialized_control: 45
  };
  const kinds = new Set(signals.filter((signal) => signal.value.trim()).map((signal) => signal.kind));
  if (kinds.size < 2) return 0;
  return Math.min(100, [...kinds].reduce((score, kind) => score + weights[kind], 0));
}

export function hasStrongBrowserFieldIdentity(
  signals: readonly BrowserFieldEvidenceSignal[]
): boolean {
  return scoreBrowserFieldIdentitySignals(signals) >= 65;
}

export function mayWriteBrowserField(input: {
  fieldId: string;
  signals: readonly BrowserFieldEvidenceSignal[];
  valueSource: BrowserFieldValueSource;
  mappingRule: BrowserFieldMappingRule;
}): boolean {
  return /^field-[a-f0-9]{20}$/.test(input.fieldId) &&
    hasStrongBrowserFieldIdentity(input.signals) &&
    ['confirmed_profile', 'reviewed_answer'].includes(input.valueSource) &&
    VALID_MAPPING_RULES.has(input.mappingRule);
}

export function createBrowserFieldEvidenceRecord(input: BrowserFieldEvidenceRecord): BrowserFieldEvidenceRecord {
  if (!mayWriteBrowserField(input)) throw new Error('Field evidence does not satisfy the autofill safety policy.');
  if (!input.label.trim() || input.label.length > 160 ||
      !input.pageUrl.startsWith('https://') ||
      !['passed', 'failed'].includes(input.verifyResult) ||
      !input.verificationReason.trim() || input.verificationReason.length > 80 ||
      !Number.isFinite(Date.parse(input.recordedAt))) {
    throw new Error('Field evidence metadata is invalid.');
  }
  return {
    ...input,
    label: input.label.trim(),
    signals: input.signals.map((signal) => ({
      kind: signal.kind,
      value: normalizedSignal(signal.value)
    })).filter((signal) => signal.value)
  };
}
