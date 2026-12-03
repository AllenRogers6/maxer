// oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { getConfirmedResumeProfile, updateConfirmedResumeProfile } from './resumes.js';
import { listStructuredResumeEntries, type StructuredResumeEntry } from './structured-resume.js';
import { matchesRequirementPhrase, normalizeMatchingText } from './resume-matching.js';
import type { ResumeTailoring } from './resume-tailorings.js';

export class ResumePreparationError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ResumePreparationError';
  }
}

export interface AtsCompatibilityReport {
  score: number;
  pageCount: number;
  sourceWords: number;
  extractedWords: number;
  textCoverage: number;
  readingOrder: number;
  headings: { expected: string[]; missing: string[] };
  dates: { expected: string[]; missing: string[] };
  fonts: { families: string[]; embedded: boolean; recognized: boolean };
  missingTokens: string[];
  extraTokens: string[];
  warnings: string[];
}

function tokens(value: string): string[] {
  return value.normalize('NFKC').toLowerCase().match(/[a-z0-9][a-z0-9+#./@'-]*/g) ?? [];
}

function normalized(value: string): string {
  return tokens(value).join(' ');
}

export async function lintAtsPdf(sourceText: string, pdfBytes: Buffer): Promise<AtsCompatibilityReport> {
  if (!pdfBytes.length || pdfBytes.length > 15 * 1024 * 1024) {
    throw new ResumePreparationError('The generated PDF is empty or exceeds the 15 MiB lint limit.', 413);
  }
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const data = new Uint8Array(pdfBytes.length);
  data.set(pdfBytes);
  const task = getDocument({ data, stopAtErrors: true, useWasm: false, useWorkerFetch: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 });
  try {
    const document = await task.promise;
    if (document.numPages < 1 || document.numPages > 25) {
      throw new ResumePreparationError('The generated PDF must contain between 1 and 25 pages.', 422);
    }
    const pageTexts: string[] = [];
    const fontFamilies = new Set<string>();
    let extractedLength = 0;
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      const styles = content.styles as Record<string, { fontFamily?: string }>;
      const pageParts: string[] = [];
      for (const item of content.items) {
        if (!('str' in item)) continue;
        pageParts.push(item.str + (item.hasEOL ? '\n' : ' '));
        if (item.fontName) {
          const family = styles[item.fontName]?.fontFamily ?? item.fontName;
          if (family.trim()) fontFamilies.add(family.trim());
        }
      }
      const pageText = pageParts.join('');
      pageTexts.push(pageText);
      extractedLength += pageText.length;
      page.cleanup();
      if (extractedLength > 100_000) throw new ResumePreparationError('The generated PDF contains too much extractable text.', 413);
    }
    const extractedText = pageTexts.join('\n');
    const sourceTokens = tokens(sourceText);
    const extractedTokens = tokens(extractedText);
    const sourceCounts = new Map<string, number>();
    const extractedCounts = new Map<string, number>();
    for (const token of sourceTokens) sourceCounts.set(token, (sourceCounts.get(token) ?? 0) + 1);
    for (const token of extractedTokens) extractedCounts.set(token, (extractedCounts.get(token) ?? 0) + 1);
    const missingTokens = [...sourceCounts].flatMap(([token, count]) =>
      Array(Math.max(0, count - (extractedCounts.get(token) ?? 0))).fill(token));
    const extraTokens = [...extractedCounts].flatMap(([token, count]) =>
      Array(Math.max(0, count - (sourceCounts.get(token) ?? 0))).fill(token));
    const matchedCount = sourceTokens.length - missingTokens.length;
    const textCoverage = sourceTokens.length ? matchedCount / sourceTokens.length : 0;

    let cursor = 0;
    let ordered = 0;
    for (const token of sourceTokens) {
      const found = extractedTokens.indexOf(token, cursor);
      if (found >= 0) {
        ordered += 1;
        cursor = found + 1;
      }
    }
    const readingOrder = sourceTokens.length ? ordered / sourceTokens.length : 0;
    const headings = [...new Set(sourceText.split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^[A-Z][A-Z0-9 &/()+-]{2,55}$/.test(line)))];
    const missingHeadings = headings.filter((heading) => !extractedText.toUpperCase().includes(heading));
    const dateMatches = [...new Set(sourceText.match(/\b(?:19|20)\d{2}(?:\s*[-–—/]\s*(?:(?:19|20)\d{2}|present|current))?\b/gi) ?? [])];
    const missingDates = dateMatches.filter((date) => !extractedText.toLowerCase().includes(date.toLowerCase()));
    const embedded = /\/FontFile(?:2|3)?\b/.test(pdfBytes.toString('latin1'));
    const families = [...fontFamilies].toSorted();
    const recognized = families.length > 0;
    const warnings: string[] = [];
    if (textCoverage < 0.98) warnings.push('Some source text did not survive PDF extraction.');
    if (readingOrder < 0.95) warnings.push('Extracted text order differs from the source document.');
    if (missingHeadings.length) warnings.push('One or more section headings are missing or unreadable.');
    if (missingDates.length) warnings.push('One or more source dates are missing or unreadable.');
    if (!embedded) warnings.push('No embedded PDF font program was detected.');
    if (!recognized) warnings.push('PDF.js could not identify a usable font family.');
    if (extraTokens.length > Math.max(8, Math.ceil(sourceTokens.length * 0.03))) warnings.push('The PDF contains text not present in the source; review for duplication or rendering artifacts.');

    const extraTextPenalty = Math.min(10, Math.ceil(extraTokens.length / Math.max(1, sourceTokens.length) * 100));
    const score = Math.max(0, Math.min(100, Math.round(
      textCoverage * 40 +
      readingOrder * 20 +
      (headings.length ? (headings.length - missingHeadings.length) / headings.length : 1) * 15 +
      (dateMatches.length ? (dateMatches.length - missingDates.length) / dateMatches.length : 1) * 10 +
      (embedded ? 7 : 0) + (recognized ? 3 : 0) +
      (document.numPages <= 2 ? 5 : document.numPages <= 3 ? 3 : 1) - extraTextPenalty
    )));
    return {
      score,
      pageCount: document.numPages,
      sourceWords: sourceTokens.length,
      extractedWords: extractedTokens.length,
      textCoverage: Math.round(textCoverage * 1000) / 10,
      readingOrder: Math.round(readingOrder * 1000) / 10,
      headings: { expected: headings, missing: missingHeadings },
      dates: { expected: dateMatches, missing: missingDates },
      fonts: { families, embedded, recognized },
      missingTokens: [...new Set(missingTokens)].slice(0, 80),
      extraTokens: [...new Set(extraTokens)].slice(0, 80),
      warnings
    };
  } catch (error) {
    if (error instanceof ResumePreparationError) throw error;
    throw new ResumePreparationError('The generated PDF could not be parsed for ATS compatibility.', 422);
  } finally {
    await task.destroy();
  }
}

export interface EvidenceGraphRow {
  requirement: string;
  category: string;
  status: 'supported' | 'not_supported' | 'unknown';
  evidenceId: string;
  section: string;
  bullet: string;
  evidenceHash: string;
}

export function buildEvidenceGraph(tailoring: ResumeTailoring): EvidenceGraphRow[] {
  const entries = listStructuredResumeEntries(getDatabase().sqlite);
  const rows: EvidenceGraphRow[] = [];
  for (const item of tailoring.analysis.requirementCoverage ?? []) {
    const status = item.status ?? (item.supported ? 'supported' : 'not_supported');
    const matched = status === 'supported' ? entries.filter((entry) => {
      if (entry.entryType === 'experience') return false;
      const text = entry.sourceText.replace(/^\s*[•●▪◦*-]\s+/, '').trim();
      return matchesRequirementPhrase(text, item.requirement);
    }) : [];
    const rankedIds = new Set((tailoring.analysis.experienceEvidence ?? [])
      .filter((evidence) => evidence.matchedRequirements.includes(item.requirement) && evidence.sourceEntryId)
      .map((evidence) => evidence.sourceEntryId));
    const candidates = matched.toSorted((a, b) =>
      Number(rankedIds.has(b.id)) - Number(rankedIds.has(a.id)) || a.sortOrder - b.sortOrder);
    if (!candidates.length) {
      rows.push({ requirement: item.requirement, category: item.category, status, evidenceId: '', section: '', bullet: '', evidenceHash: '' });
      continue;
    }
    for (const entry of candidates.slice(0, 5)) rows.push({
      requirement: item.requirement,
      category: item.category,
      status,
      evidenceId: entry.id,
      section: entry.section,
      bullet: entry.sourceText.replace(/^\s*[•●▪◦*-]\s+/, '').trim(),
      evidenceHash: entry.evidenceHash
    });
  }
  return rows;
}

function csvCell(value: string): string {
  const safe = /^\s*[=+\-@]/.test(value) ? "'" + value : value;
  return '"' + safe.replace(/"/g, '""') + '"';
}

export function evidenceGraphCsv(rows: EvidenceGraphRow[]): string {
  const header = ['requirement', 'category', 'status', 'evidence_id', 'source_section', 'source_bullet', 'source_hash'];
  return [header, ...rows.map((row) => [
    row.requirement, row.category, row.status, row.evidenceId, row.section, row.bullet, row.evidenceHash
  ])].map((cells) => cells.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export interface RepeatedUnknownSkill {
  skill: string;
  jobCount: number;
  jobTitles: string[];
}

const EXCLUDED_CONFIRMATION = /\b(?:work authorization|authorized to work|right to work|visa|sponsorship|security clearance|citizenship|background check|drug test|eligible to work|driver'?s license|license|certification)\b/i;

export function listRepeatedUnknownSkills(): RepeatedUnknownSkill[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT r.job_posting_id AS jobId, j.title, r.analysis_json AS analysisJson FROM resume_tailorings r JOIN job_postings j ON j.id = r.job_posting_id ORDER BY r.created_at DESC'
  ).all() as Array<{ jobId: string; title: string; analysisJson: string }>;
  const newestByJob = new Map<string, { title: string; analysisJson: string }>();
  for (const row of rows) if (!newestByJob.has(row.jobId)) newestByJob.set(row.jobId, row);
  const profile = getConfirmedResumeProfile();
  const knownSkills = new Set((profile?.skills ?? '').split(/\r?\n|[,;|]/).map((value) => normalizeMatchingText(value)).filter(Boolean));
  const counts = new Map<string, { skill: string; jobs: Set<string>; titles: Set<string> }>();
  for (const [jobId, row] of newestByJob) {
    let analysis: { requirements?: { skills?: string[] }; jobTermsNotFoundInProfile?: string[] };
    try { analysis = JSON.parse(row.analysisJson) as typeof analysis; } catch { continue; }
    const absent = new Set((analysis.jobTermsNotFoundInProfile ?? []).map((value) => normalizeMatchingText(value)));
    for (const skill of analysis.requirements?.skills ?? []) {
      const key = normalizeMatchingText(skill);
      if (key.length < 3 || EXCLUDED_CONFIRMATION.test(skill) || knownSkills.has(key) || !absent.has(key)) continue;
      const current = counts.get(key) ?? { skill: skill.trim(), jobs: new Set<string>(), titles: new Set<string>() };
      current.jobs.add(jobId);
      current.titles.add(row.title);
      counts.set(key, current);
    }
  }
  return [...counts.values()].filter((item) => item.jobs.size >= 3)
    .toSorted((a, b) => b.jobs.size - a.jobs.size || a.skill.localeCompare(b.skill))
    .slice(0, 12)
    .map((item) => ({ skill: item.skill, jobCount: item.jobs.size, jobTitles: [...item.titles].slice(0, 4) }));
}

export function confirmRepeatedUnknownSkill(skill: string): { profileSkills: string; skill: string } {
  const candidate = listRepeatedUnknownSkills().find((item) => normalizeMatchingText(item.skill) === normalizeMatchingText(skill));
  if (!candidate) throw new ResumePreparationError('This skill is no longer eligible for one-tap confirmation.', 409);
  const profile = getConfirmedResumeProfile();
  if (!profile) throw new ResumePreparationError('Confirm a resume profile before adding a skill.', 409);
  const current = profile.skills.split(/\r?\n|[,;|]/).map((item) => item.trim()).filter(Boolean);
  if (current.some((item) => normalizeMatchingText(item) === normalizeMatchingText(candidate.skill))) {
    throw new ResumePreparationError('This skill is already in your confirmed profile.', 409);
  }
  const updated = updateConfirmedResumeProfile({ ...profile, skills: [...current, candidate.skill].join('\n') });
  return { profileSkills: updated.skills, skill: candidate.skill };
}

export interface ResumeEvidenceSnippet {
  id: string;
  sourceEntryId: string;
  sourceLocator: string;
  sourceEntryHash: string;
  snippetText: string;
  reviewedAt: string;
  createdAt: string;
  updatedAt: string;
  stale: boolean;
  previousSourceText: string;
  currentSourceText: string;
  sourceMissing: boolean;
  removedLines: string[];
  addedLines: string[];
}

function snippetRow(row: Record<string, unknown>): ResumeEvidenceSnippet {
  const previous = String(row.source_text_snapshot ?? '');
  const current = String(row.current_source_text ?? '');
  const sourceMissing = row.current_source_hash == null;
  const stale = sourceMissing || String(row.source_entry_hash) !== String(row.current_source_hash);
  const oldLines = new Set(previous.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  const newLines = new Set(current.split(/\r?\n/).map((line) => line.trim()).filter(Boolean));
  return {
    id: String(row.id),
    sourceEntryId: String(row.current_source_id ?? row.source_entry_id),
    sourceLocator: String(row.source_entry_locator),
    sourceEntryHash: String(row.source_entry_hash),
    snippetText: String(row.snippet_text),
    reviewedAt: String(row.reviewed_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    stale,
    previousSourceText: previous,
    currentSourceText: current,
    sourceMissing,
    removedLines: [...oldLines].filter((line) => !newLines.has(line)),
    addedLines: [...newLines].filter((line) => !oldLines.has(line))
  };
}

function listSnippetRows(): ResumeEvidenceSnippet[] {
  const sqlite = getDatabase().sqlite;
  const rows = sqlite.prepare(
    'SELECT * FROM resume_evidence_snippets ORDER BY updated_at DESC'
  ).all() as Array<Record<string, unknown>>;
  const entries = listStructuredResumeEntries(sqlite);
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]));
  const entriesByLocator = new Map(entries.map((entry) => [entryLocator(entry), entry]));
  return rows.map((row) => {
    const current = entriesById.get(String(row.source_entry_id)) ??
      entriesByLocator.get(String(row.source_entry_locator));
    return snippetRow({
      ...row,
      current_source_id: current?.id ?? null,
      current_source_hash: current?.evidenceHash ?? null,
      current_source_text: current?.sourceText ?? null
    });
  });
}

export function listResumeEvidenceSnippets(): ResumeEvidenceSnippet[] {
  return listSnippetRows();
}

function entryLocator(entry: StructuredResumeEntry): string {
  return JSON.stringify([entry.section, entry.entryType, entry.title ?? '', entry.organization ?? '', entry.startDate ?? '', entry.endDate ?? '', entry.sortOrder]);
}

function getCurrentEntry(id: string): StructuredResumeEntry {
  const entry = listStructuredResumeEntries(getDatabase().sqlite).find((item) => item.id === id);
  if (!entry) throw new ResumePreparationError('The source resume entry no longer exists.', 404);
  return entry;
}

function sourceContainsSnippet(sourceText: string, snippetText: string): boolean {
  const source = normalized(sourceText.replace(/^\s*[•●▪◦*-]\s+/, ''));
  const snippet = normalized(snippetText.replace(/^\s*[•●▪◦*-]\s+/, ''));
  return snippet.length >= 3 && source.includes(snippet);
}

export function createResumeEvidenceSnippet(input: { sourceEntryId: string; snippetText: string; reviewed: boolean }): ResumeEvidenceSnippet {
  if (input.reviewed !== true) throw new ResumePreparationError('Review the source evidence before saving a reusable snippet.', 400);
  const snippetText = input.snippetText.trim();
  if (snippetText.length < 3 || snippetText.length > 1200) throw new ResumePreparationError('Snippet text must contain 3 to 1,200 characters.', 400);
  const entry = getCurrentEntry(input.sourceEntryId);
  if (!sourceContainsSnippet(entry.sourceText, snippetText)) {
    throw new ResumePreparationError('A reusable snippet must be an exact excerpt of its confirmed source entry.', 400);
  }
  const id = randomUUID();
  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'INSERT INTO resume_evidence_snippets (id, source_entry_id, source_entry_locator, source_entry_hash, source_text_snapshot, snippet_text, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(id, entry.id, entryLocator(entry), entry.evidenceHash, entry.sourceText, snippetText, timestamp, timestamp, timestamp);
  const savedSnippet = listSnippetRows().find((item) => item.id === id);
  if (!savedSnippet) throw new ResumePreparationError('The reusable snippet was saved but could not be reloaded.', 500);
  return savedSnippet;
}

export function refreshResumeEvidenceSnippet(id: string, reviewed: boolean): ResumeEvidenceSnippet {
  if (reviewed !== true) throw new ResumePreparationError('Confirm that you reviewed the source diff before refreshing this snippet.', 400);
  const snippet = listSnippetRows().find((item) => item.id === id);
  if (!snippet) throw new ResumePreparationError('Reusable snippet not found.', 404);
  const entry = listStructuredResumeEntries(getDatabase().sqlite).find((item) => item.id === snippet.sourceEntryId || entryLocator(item) === snippet.sourceLocator);
  if (!entry) throw new ResumePreparationError('The source resume entry no longer exists.', 409);
  if (!sourceContainsSnippet(entry.sourceText, snippet.snippetText)) {
    throw new ResumePreparationError('The saved snippet no longer appears in its source entry. Edit or replace it before reuse.', 409);
  }
  const timestamp = new Date().toISOString();
  getDatabase().sqlite.prepare(
    'UPDATE resume_evidence_snippets SET source_entry_id = ?, source_entry_locator = ?, source_entry_hash = ?, source_text_snapshot = ?, reviewed_at = ?, updated_at = ? WHERE id = ?'
  ).run(entry.id, entryLocator(entry), entry.evidenceHash, entry.sourceText, timestamp, timestamp, id);
  const savedSnippet = listSnippetRows().find((item) => item.id === id);
  if (!savedSnippet) throw new ResumePreparationError('The reusable snippet was saved but could not be reloaded.', 500);
  return savedSnippet;
}

export function reuseResumeEvidenceSnippet(id: string): { snippetText: string; sourceEntryId: string } {
  const snippet = listSnippetRows().find((item) => item.id === id);
  if (!snippet) throw new ResumePreparationError('Reusable snippet not found.', 404);
  if (snippet.stale) throw new ResumePreparationError('This snippet is stale. Review the source diff and refresh it before reuse.', 409);
  const entry = listStructuredResumeEntries(getDatabase().sqlite).find((item) => item.id === snippet.sourceEntryId || entryLocator(item) === snippet.sourceLocator);
  if (!entry || !sourceContainsSnippet(entry.sourceText, snippet.snippetText) || entry.evidenceHash !== snippet.sourceEntryHash) {
    throw new ResumePreparationError('The source evidence changed. Review the diff before reusing this snippet.', 409);
  }
  return { snippetText: snippet.snippetText, sourceEntryId: entry.id };
}
