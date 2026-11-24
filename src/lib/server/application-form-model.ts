import { z } from 'zod';
import type { BrowserFieldEvidenceSignal } from './application-field-evidence.js';
import { buildApplicationQuestionIdentity } from './application-question-identity.js';

export const APPLICATION_FORM_MODEL_VERSION = 1 as const;
export const ApplicationFormWidgetSchema = z.enum([
  'native', 'aria-combobox', 'custom-select', 'international-phone', 'checkbox', 'radio', 'date-picker'
]);
export function classifyApplicationFormWidget(input: {
  tagName: string; type: string; role?: string; dataIntlTelInputId?: string;
}): z.infer<typeof ApplicationFormWidgetSchema> {
  if (input.type === 'checkbox') return 'checkbox';
  if (input.type === 'radio') return 'radio';
  if (input.dataIntlTelInputId) return 'international-phone';
  if (['date', 'month', 'week', 'time', 'datetime-local'].includes(input.type)) return 'date-picker';
  if (input.role === 'combobox') return input.tagName === 'input' ? 'aria-combobox' : 'custom-select';
  return 'native';
}
export const ApplicationFormModelSchema = z.object({
  version: z.literal(APPLICATION_FORM_MODEL_VERSION),
  provider: z.string().min(1).max(40),
  pageUrl: z.string().url().max(2048),
  scannedAt: z.string().datetime(),
  mutationVersion: z.string().max(500).nullable(),
  fields: z.array(z.object({
    id: z.string().min(1).max(100),
    label: z.string().max(160),
    structuralKey: z.string().regex(/^question-structural-[a-f0-9]{40}$/).optional(),
    semanticKey: z.string().regex(/^question-semantic-[a-f0-9]{40}$/).optional(),
    identityTrust: z.enum(['stable', 'weak', 'ambiguous']).optional(),
    tagName: z.enum(['input','textarea','select']),
    type: z.string().max(32),
    role: z.string().max(32),
    widget: ApplicationFormWidgetSchema,
    classification: z.string().max(64).nullable(),
    required: z.boolean(),
    state: z.enum(['blank','populated','invalid','disabled','readonly']),
    confidence: z.number().min(0).max(100),
    evidence: z.array(z.object({
      kind: z.enum(['ats_schema','control_identifier','autocomplete','accessible_name','specialized_control']),
      value: z.string().max(160)
    }).strict()).max(8),
    optionCount: z.number().int().min(0).max(500),
    maxLength: z.number().int().min(-1).max(100_000)
  }).strict()).max(500)
}).strict().superRefine((model, context) => {
  const ids = model.fields.map((field) => field.id);
  if (new Set(ids).size !== ids.length) context.addIssue({ code: 'custom', path: ['fields'], message: 'Form field IDs must be unique.' });
});
export type ApplicationFormModel = z.infer<typeof ApplicationFormModelSchema>;
export type ApplicationFormFieldEvidence = BrowserFieldEvidenceSignal;
export function buildApplicationFormModel(value: unknown): ApplicationFormModel {
  const result = ApplicationFormModelSchema.safeParse(value);
  if (!result.success) throw new Error('The live application form model failed validation.');
  return {
    ...result.data,
    fields: result.data.fields.map((field) => {
      const structuralSignals = field.evidence.flatMap((signal) => {
        if (signal.kind === 'ats_schema') return ['schema:' + signal.value];
        if (signal.kind !== 'control_identifier') return [];
        const [kind, ...parts] = signal.value.split(':');
        const identifier = parts.join(':').trim();
        if (!identifier) return [];
        if (kind === 'name' || kind === 'id') return [kind + ':' + identifier];
        if (kind === 'data-automation-id') return ['automation:' + identifier];
        if (kind === 'data-testid') return ['testid:' + identifier];
        if (kind === 'data-test') return ['test:' + identifier];
        if (kind === 'data-qa') return ['qa:' + identifier];
        if (kind === 'data-field-id') return ['field:' + identifier];
        return [];
      });
      const identity = buildApplicationQuestionIdentity({
        prompt: field.label,
        answerKind: field.type,
        scope: [result.data.provider, result.data.pageUrl],
        structuralSignals
      });
      return {
        ...field,
        structuralKey: identity.structuralKey,
        semanticKey: identity.semanticKey,
        identityTrust: identity.identityTrust
      };
    })
  };
}
