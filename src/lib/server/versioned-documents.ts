import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';

export type VersionedDocumentKind = 'resume_tailoring' | 'cover_letter';

const DOCUMENT_TABLES: Record<VersionedDocumentKind, {
  table: string;
  revisionTable: string;
  foreignKey: string;
}> = {
  resume_tailoring: { table: 'resume_tailorings', revisionTable: 'resume_tailoring_revisions', foreignKey: 'resume_tailoring_id' },
  cover_letter: { table: 'cover_letters', revisionTable: 'cover_letter_revisions', foreignKey: 'cover_letter_id' }
};

export class VersionedDocumentError extends Error {
  constructor(message: string, readonly status: 404 | 409) {
    super(message);
    this.name = 'VersionedDocumentError';
  }
}

function normalizeJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalizeJsonValue);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .toSorted(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
        .map(([key, entry]) => [key, normalizeJsonValue(entry)])
    );
  }
  return value;
}

function hasEquivalentJsonContent(left: string, right: string): boolean {
  try {
    return JSON.stringify(normalizeJsonValue(JSON.parse(left) as unknown)) ===
      JSON.stringify(normalizeJsonValue(JSON.parse(right) as unknown));
  } catch {
    return left === right;
  }
}

export function appendVersionedDocumentRevision(
  sqlite: Database.Database,
  input: {
    kind: VersionedDocumentKind;
    documentId: string;
    contentJson: string;
    status: 'draft' | 'confirmed';
    expectedVersion: number;
    changeNote?: string | null;
    timestamp?: string;
  }
): { version: number; changed: boolean } {
  if (!Number.isInteger(input.expectedVersion) || input.expectedVersion < 1) {
    throw new VersionedDocumentError('A valid current document version is required.', 409);
  }
  const tables = DOCUMENT_TABLES[input.kind];
  const current = sqlite.prepare(
    'SELECT content_json AS contentJson, status FROM ' + tables.table + ' WHERE id = ?'
  ).get(input.documentId) as { contentJson: string; status: string } | undefined;
  if (!current) throw new VersionedDocumentError('The document no longer exists.', 404);
  const latest = sqlite.prepare(
    'SELECT COALESCE(MAX(version), 0) AS version FROM ' + tables.revisionTable + ' WHERE ' + tables.foreignKey + ' = ?'
  ).get(input.documentId) as { version: number };
  if (latest.version !== input.expectedVersion) {
    throw new VersionedDocumentError('This document changed in another tab. Reload the latest version before saving.', 409);
  }
  if (hasEquivalentJsonContent(current.contentJson, input.contentJson) && current.status === input.status) {
    return { version: latest.version, changed: false };
  }
  const note = input.changeNote?.trim().slice(0, 200) ||
    (input.status === 'confirmed' ? 'Confirmed after review' : 'Saved draft changes');
  sqlite.prepare(
    'INSERT INTO ' + tables.revisionTable +
    ' (id, ' + tables.foreignKey + ', version, status, content_json, change_note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(randomUUID(), input.documentId, latest.version + 1, input.status, input.contentJson, note, input.timestamp ?? new Date().toISOString());
  return { version: latest.version + 1, changed: true };
}

export interface VersionedDocumentRevision {
  id: string;
  documentId: string;
  version: number;
  status: 'draft' | 'confirmed';
  contentJson: string;
  changeNote: string | null;
  createdAt: string;
}

export function persistVersionedDocumentRevision(
  sqlite: Database.Database,
  input: {
    kind: VersionedDocumentKind;
    documentId: string;
    contentJson: string;
    status: 'draft' | 'confirmed';
    expectedVersion: number;
    changeNote?: string | null;
    timestamp?: string;
  }
): { version: number; changed: boolean } {
  const timestamp = input.timestamp ?? new Date().toISOString();
  const revisionInput = { ...input, timestamp };
  return sqlite.transaction(() => {
    const revision = appendVersionedDocumentRevision(sqlite, revisionInput);
    if (revision.changed) {
      const tables = DOCUMENT_TABLES[input.kind];
      const updated = sqlite.prepare(
        'UPDATE ' + tables.table + ' SET content_json = ?, status = ?, updated_at = ? WHERE id = ?'
      ).run(input.contentJson, input.status, timestamp, input.documentId);
      if (updated.changes !== 1) throw new VersionedDocumentError('The document no longer exists.', 404);
    }
    return revision;
  })();
}

export function getVersionedDocumentRevision(
  sqlite: Database.Database,
  kind: VersionedDocumentKind,
  documentId: string,
  version: number
): VersionedDocumentRevision {
  if (!Number.isInteger(version) || version < 1) {
    throw new VersionedDocumentError('A valid document version is required.', 409);
  }
  const tables = DOCUMENT_TABLES[kind];
  const row = sqlite.prepare(
    'SELECT id, ' + tables.foreignKey + ' AS documentId, version, status, content_json AS contentJson, change_note AS changeNote, created_at AS createdAt FROM ' +
    tables.revisionTable + ' WHERE ' + tables.foreignKey + ' = ? AND version = ?'
  ).get(documentId, version) as VersionedDocumentRevision | undefined;
  if (!row) throw new VersionedDocumentError('Document revision not found.', 404);
  return row;
}

export function listVersionedDocumentRevisions(
  sqlite: Database.Database,
  kind: VersionedDocumentKind,
  jobId: string,
  limit = 100
): VersionedDocumentRevision[] {
  const requestedLimit = Number.isFinite(limit) ? Math.trunc(limit) : 100;
  const boundedLimit = Math.max(1, Math.min(200, requestedLimit));
  const tables = DOCUMENT_TABLES[kind];
  return sqlite.prepare(
    'SELECT v.id, v.' + tables.foreignKey + ' AS documentId, v.version, v.status, v.content_json AS contentJson, v.change_note AS changeNote, v.created_at AS createdAt FROM ' +
    tables.revisionTable + ' v JOIN ' + tables.table + ' d ON d.id = v.' + tables.foreignKey +
    ' WHERE d.job_posting_id = ? ORDER BY v.created_at DESC, v.version DESC LIMIT ?'
  ).all(jobId, boundedLimit) as VersionedDocumentRevision[];
}
