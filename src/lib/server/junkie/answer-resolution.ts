import { normalizeJunkieOption } from './normalize.js';
import { validateJunkieAnswerFormat } from './intent.js';
import type {
  JunkieControlAssessment,
  JunkieProfileField
} from './types.js';

type JunkieAnswerSource = 'confirmed_profile' | 'reviewed_answer';

export interface JunkieAnswerCandidate {
  value: string;
  source: JunkieAnswerSource;
  confidence?: number;
  profileField?: JunkieProfileField;
  questionId?: string;
  reviewedAt?: string;
  provenance?: string;
}

export interface JunkieAnswerResolution {
  status: 'resolved' | 'missing' | 'blocked' | 'ambiguous' | 'invalid';
  value?: string;
  source?: JunkieAnswerSource;
  confidence: number;
  reason: string;
  provenance?: string;
}

export function matchesJunkieReviewedQuestionIdentity(input: {
  currentQuestionId: string;
  persistedQuestionId: string;
  scope: 'shared' | 'application';
  reusableQuestionId?: string;
}): boolean {
  if (!input.currentQuestionId || !input.persistedQuestionId) return false;
  if (input.persistedQuestionId === input.currentQuestionId) return true;
  return input.scope === 'shared' &&
    Boolean(input.reusableQuestionId) &&
    input.persistedQuestionId === input.reusableQuestionId;
}

export function resolveJunkieAnswer(input: {
  assessment: JunkieControlAssessment;
  questionId: string;
  candidates: readonly JunkieAnswerCandidate[];
  minimumConfidence?: number;
}): JunkieAnswerResolution {
  const minimumConfidence = input.minimumConfidence ?? 75;
  if (!Number.isInteger(minimumConfidence) || minimumConfidence < 65 || minimumConfidence > 100) {
    return { status: 'blocked', confidence: 0, reason: 'The configured answer confidence threshold is outside the supported range.' };
  }
  if (input.assessment.sensitive || input.assessment.analysis.risk === 'sensitive') {
    return { status: 'blocked', confidence: 0, reason: 'Sensitive application questions require manual completion.' };
  }

  const candidates = input.candidates.filter((candidate) => {
    if (!candidate.value.trim()) return false;
    if (candidate.source === 'confirmed_profile') {
      return input.assessment.analysis.risk === 'low' &&
        !input.assessment.requiresReview &&
        Boolean(input.assessment.profileField) &&
        candidate.profileField === input.assessment.profileField;
    }
    return candidate.questionId === input.questionId &&
      typeof candidate.reviewedAt === 'string' &&
      Number.isFinite(Date.parse(candidate.reviewedAt));
  });
  if (!candidates.length) {
    return {
      status: 'missing',
      confidence: 0,
      reason: 'No answer has a confirmed profile mapping or an exact reviewed-question identity.'
    };
  }

  const valid: Array<{ candidate: JunkieAnswerCandidate; confidence: number }> = [];
  const invalidReasons: string[] = [];
  for (const candidate of candidates) {
    const format = validateJunkieAnswerFormat(input.assessment.analysis.answerFormat, candidate.value);
    if (!format.valid) {
      invalidReasons.push(format.reason ?? 'The answer does not match the employer field format.');
      continue;
    }
    const sourceConfidence = candidate.confidence ?? (candidate.source === 'reviewed_answer' ? 100 : 90);
    if (!Number.isFinite(sourceConfidence) || sourceConfidence < 0 || sourceConfidence > 100) continue;
    const confidence = Math.min(sourceConfidence, input.assessment.confidence);
    if (confidence < minimumConfidence) continue;
    valid.push({ candidate, confidence });
  }

  if (!valid.length) {
    return {
      status: invalidReasons.length ? 'invalid' : 'blocked',
      confidence: 0,
      reason: invalidReasons[0] ?? 'The answer source did not meet the minimum confidence threshold.'
    };
  }

  const distinctValues = new Set(valid.map(({ candidate }) => normalizeJunkieOption(candidate.value)));
  if (distinctValues.size !== 1) {
    return {
      status: 'ambiguous',
      confidence: Math.min(...valid.map((item) => item.confidence)),
      reason: 'Multiple confirmed answer sources disagree. No value was selected.'
    };
  }

  valid.sort((left, right) => right.confidence - left.confidence);
  const selected = valid[0];
  if (!selected) {
    return {
      status: invalidReasons.length ? 'invalid' : 'blocked',
      confidence: 0,
      reason: invalidReasons[0] ?? 'The answer source did not meet the minimum confidence threshold.'
    };
  }
  return {
    status: 'resolved',
    value: selected.candidate.value.trim(),
    source: selected.candidate.source,
    confidence: selected.confidence,
    reason: selected.candidate.source === 'reviewed_answer'
      ? 'The answer is reviewed for this exact question and matches its response format.'
      : 'The answer maps to the confirmed profile field and matches its response format.',
    ...(selected.candidate.provenance ? { provenance: selected.candidate.provenance } : {})
  };
}
