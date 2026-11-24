import { validateJunkieAnswerFormat } from './intent.js';
import { validateJunkieFieldConstraints } from './constraints.js';
import type { JunkieFieldConstraints } from './constraints.js';
import type { JunkieControlAssessment, JunkieProfileField } from './types.js';

export type JunkieValueSource = 'confirmed_profile' | 'reviewed_answer';
export type JunkieMappingRule = 'confirmed_profile_field' | 'exact_option' | 'reviewed_question';

const PROFILE_FIELDS = new Set<JunkieProfileField>([
  'fullName', 'firstName', 'middleName', 'lastName', 'email', 'phone',
  'city', 'state', 'postalCode', 'country', 'linkedinUrl', 'githubUrl', 'portfolioUrl'
]);

export interface JunkieFillDecision {
  allowed: boolean;
  reason: string;
}

export function evaluateJunkieFillPolicy(input: {
  assessment: JunkieControlAssessment;
  value: string;
  source: JunkieValueSource;
  mapping: JunkieMappingRule;
  confidenceThreshold?: number;
  replaceInvalid?: boolean;
  constraints?: JunkieFieldConstraints;
}): JunkieFillDecision {
  const threshold = input.confidenceThreshold ?? 75;
  if (!Number.isInteger(threshold) || threshold < 65 || threshold > 100) {
    return { allowed: false, reason: 'The configured confidence threshold is outside the safe range.' };
  }
  if (!input.value.trim()) return { allowed: false, reason: 'No confirmed value is available.' };
  const formatValidation = validateJunkieAnswerFormat(input.assessment.analysis.answerFormat, input.value);
  if (!formatValidation.valid) {
    return { allowed: false, reason: formatValidation.reason ?? 'The answer does not match the employer field format.' };
  }
  const constraintValidation = validateJunkieFieldConstraints({
    value: input.value,
    ...(input.constraints ? { constraints: input.constraints } : {})
  });
  if (!constraintValidation.valid) {
    return { allowed: false, reason: constraintValidation.reason ?? 'The answer does not satisfy the employer field constraints.' };
  }
  if (input.assessment.sensitive || input.assessment.analysis.risk === 'sensitive') {
    return { allowed: false, reason: 'Sensitive questions cannot be auto-filled by Junkie.' };
  }
  if (input.assessment.requiresReview && input.source !== 'reviewed_answer') {
    return { allowed: false, reason: 'This question requires an explicitly reviewed application answer.' };
  }
  if (input.assessment.confidence < threshold) {
    return { allowed: false, reason: 'The control identity did not reach the safe confidence threshold.' };
  }
  if (input.assessment.invalid && input.replaceInvalid !== true) {
    return { allowed: false, reason: 'The existing employer value is invalid and needs explicit repair approval.' };
  }
  if (input.assessment.answered && input.replaceInvalid !== true) {
    return { allowed: false, reason: 'The employer control already contains an answer.' };
  }
  if (input.source === 'confirmed_profile' && (!input.assessment.profileField || !PROFILE_FIELDS.has(input.assessment.profileField))) {
    return { allowed: false, reason: 'This field is not mapped to a supported confirmed-profile value.' };
  }
  if (input.source === 'reviewed_answer' && input.mapping !== 'reviewed_question') {
    return { allowed: false, reason: 'A reviewed answer must use its exact reviewed-question mapping.' };
  }
  if (input.source === 'confirmed_profile' && input.mapping !== 'confirmed_profile_field') {
    return { allowed: false, reason: 'A profile value must use a confirmed-profile mapping.' };
  }
  return { allowed: true, reason: 'The field has a confirmed source and sufficient identity evidence.' };
}
