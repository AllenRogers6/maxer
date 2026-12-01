export interface OfferNegotiationPosition {
  rangeValid: boolean;
  targetGap: number | null;
  targetGapPercent: number | null;
  minimumGap: number | null;
}

export interface OfferNegotiationDraftInput {
  title: string;
  employerName: string;
  currency: string;
  plan: {
    targetAnnualBasePay: number | null;
    minimumAnnualBasePay: number | null;
    targetSigningBonus: number | null;
    priorities: string[];
    supportingEvidence: string;
    fallbackOptions: string;
    privateNotes: string;
  };
}

export function calculateOfferNegotiationPosition(
  currentAnnualizedBasePay: number | null,
  targetAnnualBasePay: number | null,
  minimumAnnualBasePay: number | null
): OfferNegotiationPosition {
  const rangeValid = targetAnnualBasePay === null || minimumAnnualBasePay === null ||
    minimumAnnualBasePay <= targetAnnualBasePay;
  const targetGap = currentAnnualizedBasePay !== null && targetAnnualBasePay !== null
    ? Math.round((targetAnnualBasePay - currentAnnualizedBasePay) * 100) / 100
    : null;
  const targetGapPercent = targetGap !== null && currentAnnualizedBasePay !== null && currentAnnualizedBasePay > 0
    ? Math.round((targetGap / currentAnnualizedBasePay) * 1000) / 10
    : null;
  const minimumGap = currentAnnualizedBasePay !== null && minimumAnnualBasePay !== null
    ? Math.round((minimumAnnualBasePay - currentAnnualizedBasePay) * 100) / 100
    : null;
  return { rangeValid, targetGap, targetGapPercent, minimumGap };
}

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0
    }).format(amount);
  } catch {
    return amount.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ' + currency;
  }
}

/**
 * Builds a discussion draft only from details the user entered.
 * The private minimum and private notes are intentionally never included.
 */
export function buildOfferNegotiationDraft(input: OfferNegotiationDraftInput): string {
  const plan = input.plan;
  const priorities = plan.priorities.map((item) => item.trim()).filter(Boolean).slice(0, 8);
  const evidence = plan.supportingEvidence.trim();
  const fallback = plan.fallbackOptions.trim();
  const hasAsk = plan.targetAnnualBasePay !== null || plan.targetSigningBonus !== null ||
    priorities.length > 0 || evidence.length > 0 || fallback.length > 0;
  if (!hasAsk) return '';

export interface OfferNegotiationPosition {
  rangeValid: boolean;
  targetGap: number | null;
  targetGapPercent: number | null;
  minimumGap: number | null;
}

export interface OfferNegotiationDraftInput {
  title: string;
  employerName: string;
  currency: string;
  plan: {
    targetAnnualBasePay: number | null;
    minimumAnnualBasePay: number | null;
    targetSigningBonus: number | null;
    priorities: string[];
    supportingEvidence: string;
    fallbackOptions: string;
    privateNotes: string;
  };
}

export function calculateOfferNegotiationPosition(
  currentAnnualizedBasePay: number | null,
  targetAnnualBasePay: number | null,
  minimumAnnualBasePay: number | null
): OfferNegotiationPosition {
  const rangeValid = targetAnnualBasePay === null || minimumAnnualBasePay === null ||
    minimumAnnualBasePay <= targetAnnualBasePay;
  const targetGap = currentAnnualizedBasePay !== null && targetAnnualBasePay !== null
    ? Math.round((targetAnnualBasePay - currentAnnualizedBasePay) * 100) / 100
    : null;
  const targetGapPercent = targetGap !== null && currentAnnualizedBasePay !== null && currentAnnualizedBasePay > 0
    ? Math.round((targetGap / currentAnnualizedBasePay) * 1000) / 10
    : null;
  const minimumGap = currentAnnualizedBasePay !== null && minimumAnnualBasePay !== null
    ? Math.round((minimumAnnualBasePay - currentAnnualizedBasePay) * 100) / 100
    : null;
  return { rangeValid, targetGap, targetGapPercent, minimumGap };
}

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0
    }).format(amount);
  } catch {
    return amount.toLocaleString('en-US', { maximumFractionDigits: 0 }) + ' ' + currency;
  }
}

/**
 * Builds a discussion draft only from details the user entered.
 * The private minimum and private notes are intentionally never included.
 */
export function buildOfferNegotiationDraft(input: OfferNegotiationDraftInput): string {
  const plan = input.plan;
  const priorities = plan.priorities.map((item) => item.trim()).filter(Boolean).slice(0, 8);
  const evidence = plan.supportingEvidence.trim();
  const fallback = plan.fallbackOptions.trim();
  const hasAsk = plan.targetAnnualBasePay !== null || plan.targetSigningBonus !== null ||
    priorities.length > 0 || evidence.length > 0 || fallback.length > 0;
  if (!hasAsk) return '';

  const singleLine = (value: string, limit: number) =>
    Array.from(value).filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return code > 0x1f || code === 0x09 || code === 0x0a || code === 0x0d;
    }).join('').replace(/\s+/g, ' ').trim().slice(0, limit);
  const role = singleLine(input.title, 160) || 'this role';
  const employer = singleLine(input.employerName, 160);
  const employerLabel = employer ? ' at ' + employer : '';
  const lines = [
    'Hello,',
    '',
    'Thank you for the offer for ' + role + employerLabel + '. I appreciate the opportunity and would like to discuss a few parts of the package.'
  ];

  if (plan.targetAnnualBasePay !== null) {
    lines.push('', 'Would you be open to an annual base salary of ' +
      formatCurrency(plan.targetAnnualBasePay, input.currency) + '?');
  }
  if (plan.targetSigningBonus !== null) {
    lines.push('', 'I would also like to discuss a one-time signing bonus of ' +
      formatCurrency(plan.targetSigningBonus, input.currency) + '.');
  }
  if (priorities.length) {
    lines.push('', 'Other priorities I would like to discuss include: ' + priorities.join('; ') + '.');
  }
  if (evidence) lines.push('', 'Context I would like to discuss: ' + evidence);
  if (fallback) {
    lines.push('', 'If there is limited flexibility on base pay, I would be open to discussing ' + fallback + '.');
  }
  lines.push('', 'Thank you for considering these points. I look forward to discussing the details.', '', 'Best,', '[Your name]');
  return lines.join('\n');
}
