import { randomUUID, createHash } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { listStructuredResumeEntries, type StructuredResumeEntry } from './structured-resume.js';

interface SnippetRow {
  id: string;
  source_entry_id: string;
  source_section: string;
  source_entry_type: string;
  source_group_id: string | null;
  source_sort_order: number;
  source_title: string | null;
  source_organization: string | null;
  source_hash: string;
  source_text: string;
  snippet_text: string;
  label: string;
  reviewed_at: string;
  created_at: string;
  updated_at: string;
}

export interface ResumeEvidenceSnippet {
  id: string;
  sourceEntryId: string;
  sourceSection: string;
  label: string;
  sourceText: string;
  snippetText: string;
  currentSourceText: string | null;
  sourceHash: string;
  currentSourceHash: string | null;
  isStale: boolean;
  sourceMissing: boolean;
  reviewedAt: string;
  createdAt: string;
  updatedAt: string;
}

export class ResumeSnippetError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ResumeSnippetError';
  }
}

function hash(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function findCurrentEntry(row: SnippetRow, entries: StructuredResumeEntry[]): StructuredResumeEntry | null {
  const direct = entries.find((entry) => entry.id === row.source_entry_id);
  if (direct) return direct;
  const sameText = entries.find((entry) => entry.section === row.source_section &&
    entry.entryType === row.source_entry_type && entry.evidenceHash === row.source_hash);
  if (sameText) return sameText;
  const candidates = entries.filter((entry) => entry.section === row.source_section &&
    entry.entryType === row.source_entry_type &&
    (entry.title ?? '') === (row.source_title ?? '') &&
    (entry.organization ?? '') === (row.source_organization ?? ''));
  if (!candidates.length) return null;
  return candidates.find((entry) => entry.sortOrder === row.source_sort_order) ?? null;
}

function toSnippet(row: SnippetRow, entries: StructuredResumeEntry[]): ResumeEvidenceSnippet {
  const current = findCurrentEntry(row, entries);
  const currentSourceText = current?.sourceText ?? null;
  const currentSourceHash = current ? hash(current.sourceText) : null;
  const isStale = !current || currentSourceHash !== row.source_hash;
  return {
    id: row.id,
    sourceEntryId: row.source_entry_id,
    sourceSection: row.source_section,
    label: row.label,
    sourceText: row.source_text,
    snippetText: row.snippet_text,
    currentSourceText,
    currentSourceHash,
    sourceHash: row.source_hash,
    isStale,
    sourceMissing: !current,
    reviewedAt: row.reviewed_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export function listResumeEvidenceSnippets(): ResumeEvidenceSnippet[] {
  const client = getDatabase().sqlite;
  const rows = client.prepare('SELECT * FROM resume_evidence_snippets ORDER BY updated_at DESC, id').all() as SnippetRow[];
  const entries = listStructuredResumeEntries(client);
  return rows.map((row) => toSnippet(row, entries));
}

export function createResumeEvidenceSnippet(sourceEntryId: string, label?: string): ResumeEvidenceSnippet {
  if (!/^[a-f0-9]{64}$/i.test(sourceEntryId)) throw new ResumeSnippetError('Choose a valid confirmed evidence entry.', 400);
  const client = getDatabase().sqlite;
  const entry = listStructuredResumeEntries(client).find((item) => item.id === sourceEntryId);
  if (!entry) throw new ResumeSnippetError('The selected evidence entry is no longer in the confirmed profile.', 409);
  const text = entry.sourceText.trim();
  if (!text || text.length > 12000) throw new ResumeSnippetError('The selected evidence entry cannot be saved as a snippet.', 422);
  const safeLabel = (label ?? entry.title ?? entry.value).trim().slice(0, 100) || entry.section;
  const now = new Date().toISOString();
  const id = randomUUID();
  client.prepare(
    'INSERT INTO resume_evidence_snippets (id,source_entry_id,source_section,source_entry_type,source_group_id,source_sort_order,source_title,source_organization,source_hash,source_text,snippet_text,label,reviewed_at,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
  ).run(id, entry.id, entry.section, entry.entryType, entry.groupId, entry.sortOrder, entry.title, entry.organization,
    entry.evidenceHash, text, text, safeLabel, now, now, now);
  return listResumeEvidenceSnippets().find((item) => item.id === id)!;
}

export function reviewUpdatedResumeEvidenceSnippet(id: string): ResumeEvidenceSnippet {
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT * FROM resume_evidence_snippets WHERE id = ?').get(id) as SnippetRow | undefined;
  if (!row) throw new ResumeSnippetError('Reusable snippet not found.', 404);
  const current = findCurrentEntry(row, listStructuredResumeEntries(client));
  if (!current) throw new ResumeSnippetError('The original profile entry no longer exists. Create a new snippet from a current evidence entry.', 409);
  const text = current.sourceText.trim();
  if (!text || text.length > 12000) throw new ResumeSnippetError('The updated evidence entry cannot be used.', 422);
  const now = new Date().toISOString();
  client.prepare(
    'UPDATE resume_evidence_snippets SET source_entry_id=?,source_section=?,source_entry_type=?,source_group_id=?,source_sort_order=?,source_title=?,source_organization=?,source_hash=?,source_text=?,snippet_text=?,reviewed_at=?,updated_at=? WHERE id=?'
  ).run(current.id, current.section, current.entryType, current.groupId, current.sortOrder, current.title,
    current.organization, current.evidenceHash, text, text, now, now, id);
  return listResumeEvidenceSnippets().find((item) => item.id === id)!;
}

export function deleteResumeEvidenceSnippet(id: string): void {
  const result = getDatabase().sqlite.prepare('DELETE FROM resume_evidence_snippets WHERE id = ?').run(id);
  if (!result.changes) throw new ResumeSnippetError('Reusable snippet not found.', 404);
}
