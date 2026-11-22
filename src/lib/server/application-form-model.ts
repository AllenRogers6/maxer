import { z } from 'zod';
import type { BrowserFieldEvidenceSignal } from './application-field-evidence.js';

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
  if (input.type === 'date' || input.type === 'month') return 'date-picker';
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
  return result.data;
}
