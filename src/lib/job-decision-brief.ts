import type { ParsedJobContent } from './job-content.js';

interface DecisionRequirementMatch {
  requirement: string;
  category: string;
  importance: 'must' | 'should' | 'nice';
  status: 'matched' | 'not_matched' | 'unknown';
  confidence: number;
  hardKnockout: boolean;
}

export interface JobDecisionBrief {
  matchScore: number | null;
  matchConfidence: number | null;
  qualificationSummary: {
    total: number;
    matched: number;
    notFound: number;
    unknown: number;
    requiredTotal: number;
    requiredMatched: number;
    requiredNotFound: number;
    requiredUnknown: number;
  } | null;
  strengths: DecisionRequirementMatch[];
  requirementsToReview: DecisionRequirementMatch[];
  extractedSignalCount: number;
  parserVersion: string;
  extractionDiagnostics: string[];
}

function parseObject(value: string | null): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(value ?? 'null');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : null;
  } catch {
    return null;
  }
}

function parseRequirementMatches(value: string | null): DecisionRequirementMatch[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item): DecisionRequirementMatch[] => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return [];
      const record = item as Record<string, unknown>;
      if (typeof record.requirement !== 'string' || !record.requirement.trim() ||
        !['must', 'should', 'nice'].includes(String(record.importance)) ||
        !['matched', 'not_matched', 'unknown'].includes(String(record.status)) ||
        typeof record.confidence !== 'number' || !Number.isFinite(record.confidence)) return [];
      return [{
        requirement: record.requirement.trim().slice(0, 240),
        category: typeof record.category === 'string' ? record.category.slice(0, 80) : 'general',
        importance: record.importance as DecisionRequirementMatch['importance'],
        status: record.status as DecisionRequirementMatch['status'],
        confidence: Math.max(0, Math.min(1, record.confidence)),
        hardKnockout: record.hardKnockout === true
      }];
    }).slice(0, 100);
  } catch {
    return [];
  }
}

function percentage(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(0, Math.min(100, Math.round(value)))
    : null;
}

function importanceRank(value: DecisionRequirementMatch['importance']): number {
  return value === 'must' ? 0 : value === 'should' ? 1 : 2;
}

/**
 * Builds a presentation-only summary from the existing match snapshot and job parser.
 * It intentionally does not recalculate or reinterpret the match score.
 */
function countRequirementsByStatus(items: readonly DecisionRequirementMatch[], status: DecisionRequirementMatch['status']): number {
  return items.filter((item) => item.status === status).length;
}

export function buildJobDecisionBrief(input: {
  matchScore: number | null;
  breakdownJson: string | null;
  requirementMatchesJson: string | null;
  parsed: Pick<ParsedJobContent, 'items' | 'parserVersion' | 'diagnostics'>;
}): JobDecisionBrief {
  const breakdown = parseObject(input.breakdownJson);
  const matches = parseRequirementMatches(input.requirementMatchesJson);
  const required = matches.filter((item) => item.importance === 'must');

  const strengths = matches
    .filter((item) => item.status === 'matched')
    .toSorted((left, right) =>
      importanceRank(left.importance) - importanceRank(right.importance) ||
      right.confidence - left.confidence
    )
    .slice(0, 4);

  const requirementsToReview = matches
    .filter((item) => item.importance === 'must' && item.status !== 'matched')
    .toSorted((left, right) =>
      Number(right.hardKnockout) - Number(left.hardKnockout) ||
      importanceRank(left.importance) - importanceRank(right.importance) ||
      right.confidence - left.confidence
    )
    .slice(0, 6);

  return {
    matchScore: percentage(input.matchScore),
    matchConfidence: percentage(breakdown?.confidence),
    qualificationSummary: matches.length ? {
      total: matches.length,
      matched: countRequirementsByStatus(matches, 'matched'),
      notFound: countRequirementsByStatus(matches, 'not_matched'),
      unknown: countRequirementsByStatus(matches, 'unknown'),
      requiredTotal: required.length,
      requiredMatched: countRequirementsByStatus(required, 'matched'),
      requiredNotFound: countRequirementsByStatus(required, 'not_matched'),
      requiredUnknown: countRequirementsByStatus(required, 'unknown')
    } : null,
    strengths,
    requirementsToReview,
    extractedSignalCount: input.parsed.items.length,
    parserVersion: input.parsed.parserVersion,
    extractionDiagnostics: input.parsed.diagnostics
      .map((diagnostic) => diagnostic.message.trim())
      .filter(Boolean)
      .slice(0, 5)
  };
}
