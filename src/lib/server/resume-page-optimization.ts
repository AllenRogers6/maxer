import { createHash } from 'node:crypto';
import type { TailoredResumeContent } from './resume-tailorings.js';
import { buildResumeDocumentBlocks, renderDocumentPdf, type ResumeTemplate } from './document-rendering.js';
import { normalizeMatchingText } from './resume-matching.js';
import { normalizeJobDescription, parseJobRequirements } from '#lib/job-content.js';

interface ResumePageSuggestion {
  id: string;
  lineIndex: number;
  text: string;
  relevanceScore: number;
  reason: string;
}

export interface ResumePagePlan {
  targetPages: 1 | 2;
  currentPages: number;
  projectedPages: number;
  reachedTarget: boolean;
  suggestions: ResumePageSuggestion[];
}

const STOP_WORDS = new Set(['and', 'the', 'with', 'for', 'from', 'that', 'this', 'your', 'have', 'has', 'had', 'was', 'were', 'are', 'will', 'our', 'you', 'their', 'they', 'them', 'into', 'over', 'under', 'using', 'use']);

function pageCount(content: TailoredResumeContent, template: ResumeTemplate): number {
  const pdf = renderDocumentPdf(buildResumeDocumentBlocks(content), 'Resume page optimization', template).toString('latin1');
  return (pdf.match(/\/Type \/Page \/Parent/g) ?? []).length;
}

function tokenSet(value: string): Set<string> {
  return new Set(normalizeMatchingText(value).split(/\s+/).filter((word) => word.length > 2 && !STOP_WORDS.has(word)));
}

function bulletScore(
  bullet: string,
  roleBullets: string[],
  requirements: Array<{ text: string; weight: number }>
): { score: number; duplicate: boolean } {
  const words = tokenSet(bullet);
  let totalWeight = 0;
  let matchedWeight = 0;
  for (const requirement of requirements) {
    const terms = tokenSet(requirement.text);
    if (!terms.size) continue;
    totalWeight += requirement.weight;
    const overlap = [...terms].filter((term) => words.has(term)).length;
    if (overlap) matchedWeight += requirement.weight * (overlap / terms.size);
  }
  let duplicate = false;
  for (const other of roleBullets) {
    if (other === bullet) continue;
    const otherWords = tokenSet(other);
    if (!words.size || !otherWords.size) continue;
    const intersection = [...words].filter((word) => otherWords.has(word)).length;
    const similarity = intersection / new Set([...words, ...otherWords]).size;
    if (similarity >= 0.78) { duplicate = true; break; }
  }
  const requirementScore = totalWeight ? matchedWeight / totalWeight : 0;
  const metricBonus = /(?:\b\d+(?:[.,]\d+)?\s*(?:%|\+|k|m|years?|months?|hours?|days?)\b|\$\s*\d)/i.test(bullet) ? 0.12 : 0;
  return { score: Math.round(Math.min(1, requirementScore + metricBonus) * 100), duplicate };
}

export function buildResumePagePlan(
  content: TailoredResumeContent,
  jobDescription: string,
  targetPages: 1 | 2,
  template: ResumeTemplate = 'ats'
): ResumePagePlan {
  const lines = content.experience.replace(/\r\n?/g, '\n').split('\n');
  let group = 0;
  const groups = new Map<number, number[]>();
  const roleLabels = new Map<number, string>();
  const bulletLines: Array<{ lineIndex: number; text: string; group: number; role: string }> = [];
  const bulletPattern = /^\s*[•●▪◦*-]\s+(.+)$/;
  const datePattern = /^(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:19|20)\d{2}\s*(?:-|–|—|to)\s*(?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:(?:19|20)\d{2}|present|current|now)$/i;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (line === undefined) continue;
    const normalizedLine = line.trim();
    const bullet = bulletPattern.exec(normalizedLine);
    const bulletText = bullet?.[1];
    if (bulletText) {
      const indexes = groups.get(group) ?? [];
      indexes.push(lineIndex);
      groups.set(group, indexes);
      bulletLines.push({ lineIndex, text: bulletText, group, role: roleLabels.get(group) ?? 'Experience' });
    } else if (normalizedLine && !datePattern.test(normalizedLine)) {
      group += 1;
      roleLabels.set(group, normalizedLine.slice(0, 180));
    }
  }

  const parsed = parseJobRequirements(normalizeJobDescription(jobDescription) ?? '');
  const requirements = [
    ...parsed.required.map((text) => ({ text, weight: 5 })),
    ...parsed.experience.map((text) => ({ text, weight: 4 })),
    ...parsed.skills.map((text) => ({ text, weight: 3 })),
    ...parsed.responsibilities.map((text) => ({ text, weight: 3 })),
    ...parsed.certifications.map((text) => ({ text, weight: 2 })),
    ...parsed.education.map((text) => ({ text, weight: 2 })),
    ...parsed.preferred.map((text) => ({ text, weight: 1 }))
  ];
  const bulletsByGroup = new Map<number, string[]>();
  for (const bullet of bulletLines) {
    const values = bulletsByGroup.get(bullet.group) ?? [];
    values.push(bullet.text);
    bulletsByGroup.set(bullet.group, values);
  }

  const ranked = bulletLines
    .filter((bullet) => (groups.get(bullet.group)?.length ?? 0) > 1)
    .map((bullet) => {
      const scored = bulletScore(bullet.text, bulletsByGroup.get(bullet.group) ?? [], requirements);
      const id = createHash('sha256').update(bullet.role + '\0' + bullet.text + '\0' + bullet.lineIndex).digest('hex').slice(0, 20);
      return {
        id, lineIndex: bullet.lineIndex, text: bullet.text, relevanceScore: scored.score,
        duplicate: scored.duplicate, role: bullet.role
      };
    })
    .toSorted((a, b) => Number(b.duplicate) - Number(a.duplicate) || a.relevanceScore - b.relevanceScore || a.lineIndex - b.lineIndex);

  const currentPages = pageCount(content, template);
  const removed = new Set<number>();
  const suggestions: ResumePageSuggestion[] = [];
  let projectedPages = currentPages;
  for (const candidate of ranked) {
    if (projectedPages <= targetPages) break;
    removed.add(candidate.lineIndex);
    const nextExperience = lines.filter((_, index) => !removed.has(index)).join('\n');
    projectedPages = pageCount({ ...content, experience: nextExperience }, template);
    suggestions.push({
      id: candidate.id,
      lineIndex: candidate.lineIndex,
      text: candidate.text,
      relevanceScore: candidate.relevanceScore,
      reason: candidate.duplicate
        ? 'Similar to another bullet in the same role.'
        : 'Lower overlap with the job posting than the remaining bullets.'
    });
  }
  return {
    targetPages,
    currentPages,
    projectedPages,
    reachedTarget: projectedPages <= targetPages,
    suggestions
  };
}
