import { createHash } from 'node:crypto';
import type { ResumeTailoring } from './resume-tailorings.js';
import { resumeExportBlocks } from './document-export.js';
import { renderDocumentPdf } from './document-rendering.js';
import { extractPdfText } from './resume-parsing.js';

export interface AtsCompatibilityIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface AtsCompatibilityReport {
  score: number;
  grade: 'strong' | 'review' | 'weak';
  pageCount: number;
  extractedText: string;
  sourceText: string;
  tokenRecall: number;
  readingOrder: number;
  headingCoverage: number;
  dateCoverage: number;
  embeddedFonts: boolean;
  unicodeMapping: boolean;
  missingHeadings: string[];
  missingDates: string[];
  issues: AtsCompatibilityIssue[];
  pdfSha256: string;
}

const HEADINGS = [
  'PROFESSIONAL SUMMARY',
  'SKILLS',
  'WORK EXPERIENCE',
  'EDUCATION',
  'CERTIFICATIONS AND LICENSES',
  'PROJECTS AND SELECTED WORK',
  'VOLUNTEER EXPERIENCE',
  'AWARDS AND HONORS',
  'LANGUAGES',
  'PROFESSIONAL LINKS'
];

function normalize(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('en-US')
    .replace(/[‐‑‒–—]/g, '-')
    .replace(/[^\p{L}\p{N}+#.%$@/-]+/gu, ' ')
    .replace(/\s+/g, ' ').trim();
}

function tokens(value: string): string[] {
  return normalize(value).split(' ').filter((item) => item.length > 1);
}

function tokenRecall(source: string[], extracted: string[]): number {
  if (!source.length) return 1;
  const available = new Map<string, number>();
  for (const token of extracted) available.set(token, (available.get(token) ?? 0) + 1);
  let matched = 0;
  for (const token of source) {
    const count = available.get(token) ?? 0;
    if (count > 0) {
      matched += 1;
      available.set(token, count - 1);
    }
  }
  return matched / source.length;
}

function readingOrder(source: string[], extracted: string[]): number {
  if (!source.length) return 1;
  const positions = new Map<string, number[]>();
  extracted.forEach((token, index) => positions.set(token, [...(positions.get(token) ?? []), index]));
  const cursors = new Map<string, number>();
  let cursor = -1;
  let matched = 0;
  for (const token of source) {
    const list = positions.get(token) ?? [];
    let offset = cursors.get(token) ?? 0;
    while (offset < list.length && list[offset]! <= cursor) offset += 1;
    cursors.set(token, offset + 1);
    if (offset < list.length) {
      cursor = list[offset]!;
      matched += 1;
    }
  }
  return matched / source.length;
}

function dates(value: string): string[] {
  return [...new Set(value.match(/\b(?:19|20)\d{2}(?:[-/.](?:0?[1-9]|1[0-2]))?\b|\b(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(?:19|20)\d{2}\b/gi) ?? [])];
}

export function buildAtsCompatibilityReport(sourceText: string, extractedText: string, pageCount: number, pdf: Buffer): AtsCompatibilityReport {
  const sourceTokens = tokens(sourceText);
  const extractedTokens = tokens(extractedText);
  const recall = tokenRecall(sourceTokens, extractedTokens);
  const order = readingOrder(sourceTokens, extractedTokens);
  const sourceNormalized = normalize(sourceText);
  const extractedNormalized = normalize(extractedText);
  const expectedHeadings = HEADINGS.filter((heading) => sourceNormalized.includes(normalize(heading)));
  const missingHeadings = expectedHeadings.filter((heading) => !extractedNormalized.includes(normalize(heading)));
  const headingCoverage = expectedHeadings.length ? (expectedHeadings.length - missingHeadings.length) / expectedHeadings.length : 1;
  const sourceDates = dates(sourceText);
  const missingDates = sourceDates.filter((date) => !extractedText.toLocaleLowerCase('en-US').includes(date.toLocaleLowerCase('en-US')));
  const dateCoverage = sourceDates.length ? (sourceDates.length - missingDates.length) / sourceDates.length : 1;
  const pdfLatin = pdf.toString('latin1');
  const embeddedFonts = /\/FontFile[23]?\b/.test(pdfLatin);
  const unicodeMapping = /\/ToUnicode\b/.test(pdfLatin);
  const issues: AtsCompatibilityIssue[] = [];
  if (recall < 0.97) issues.push({ code: 'text-loss', severity: recall < 0.9 ? 'error' : 'warning', message: 'Some source text is missing or changed in the generated PDF extraction.' });
  if (order < 0.92) issues.push({ code: 'reading-order', severity: order < 0.8 ? 'error' : 'warning', message: 'Extracted text order differs from the source document.' });
  if (missingHeadings.length) issues.push({ code: 'missing-headings', severity: 'warning', message: 'Some expected section headings were not extracted: ' + missingHeadings.join(', ') + '.' });
  if (missingDates.length) issues.push({ code: 'missing-dates', severity: 'warning', message: 'Some source dates were not found in the extracted PDF: ' + missingDates.join(', ') + '.' });
  if (!embeddedFonts) issues.push({ code: 'unembedded-fonts', severity: 'error', message: 'The PDF does not expose an embedded font program.' });
  if (!unicodeMapping) issues.push({ code: 'missing-unicode-map', severity: 'error', message: 'The PDF does not expose ToUnicode mappings for text extraction.' });
  if (pageCount > 3) issues.push({ code: 'page-count', severity: 'warning', message: 'The generated resume is longer than three pages.' });
  const score = Math.round(100 * (recall * 0.35 + order * 0.25 + headingCoverage * 0.2 + dateCoverage * 0.1 + (embeddedFonts ? 0.05 : 0) + (unicodeMapping ? 0.05 : 0)));
  return {
    score,
    grade: score >= 90 ? 'strong' : score >= 75 ? 'review' : 'weak',
    pageCount,
    extractedText,
    sourceText,
    tokenRecall: Math.round(recall * 1000) / 1000,
    readingOrder: Math.round(order * 1000) / 1000,
    headingCoverage: Math.round(headingCoverage * 1000) / 1000,
    dateCoverage: Math.round(dateCoverage * 1000) / 1000,
    embeddedFonts,
    unicodeMapping,
    missingHeadings,
    missingDates,
    issues,
    pdfSha256: createHash('sha256').update(pdf).digest('hex')
  };
}

export async function lintResumeTailoringPdf(tailoring: ResumeTailoring): Promise<AtsCompatibilityReport> {
  if (tailoring.status !== 'confirmed') throw new Error('Confirm this tailored resume before running the ATS compatibility check.');
  const sourceText = [
    tailoring.content.fullName,
    [tailoring.content.email, tailoring.content.phone, tailoring.content.location].filter(Boolean).join(' | '),
    [tailoring.content.targetTitle, tailoring.content.targetEmployer].filter(Boolean).join(' | '),
    tailoring.content.summary,
    tailoring.content.skills,
    tailoring.content.experience,
    tailoring.content.education,
    tailoring.content.certifications,
    tailoring.content.projects ?? '',
    tailoring.content.volunteerExperience ?? '',
    tailoring.content.awards ?? '',
    tailoring.content.languages ?? '',
    [tailoring.content.linkedinUrl, tailoring.content.portfolioUrl, tailoring.content.githubUrl, tailoring.content.otherLinks].filter(Boolean).join('\n')
  ].filter(Boolean).join('\n');
  const pdf = renderDocumentPdf(resumeExportBlocks(tailoring.content), tailoring.content.targetTitle || tailoring.jobTitle, 'ats');
  const extracted = await extractPdfText(pdf);
  return buildAtsCompatibilityReport(sourceText, extracted.text, extracted.pageCount, pdf);
}
