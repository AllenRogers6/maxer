import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import type { ResumeDesignOptions, ResumeSectionConfig, ResumeTemplate } from './document-rendering.js';
import type { TailoredResumeContent } from './resume-tailorings.js';

export type ResumeBuilderSourceKind = 'profile' | 'uploaded' | 'tailoring';

export interface ResumeBuilderDocument {
  id: string;
  title: string;
  content: TailoredResumeContent;
  sections: ResumeSectionConfig[];
  template: ResumeTemplate;
  design: ResumeDesignOptions;
  sourceKind: ResumeBuilderSourceKind;
  sourceId: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
}

export class ResumeBuilderDocumentError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ResumeBuilderDocumentError';
  }
}

interface ResumeBuilderDocumentRow {
  id: string;
  title: string;
  content_json: string;
  sections_json: string;
  template: ResumeTemplate;
  design_json: string;
  source_kind: ResumeBuilderSourceKind;
  source_id: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

function parseDocument(row: ResumeBuilderDocumentRow): ResumeBuilderDocument {
  return {
    id: row.id,
    title: row.title,
    content: JSON.parse(row.content_json) as TailoredResumeContent,
    sections: JSON.parse(row.sections_json) as ResumeSectionConfig[],
    template: row.template,
    design: JSON.parse(row.design_json) as ResumeDesignOptions,
    sourceKind: row.source_kind,
    sourceId: row.source_id,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function findDocument(id: string): ResumeBuilderDocumentRow | undefined {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return getDatabase().sqlite.prepare(
    'SELECT id, title, content_json, sections_json, template, design_json, source_kind, source_id, version, created_at, updated_at ' +
    'FROM resume_builder_documents WHERE id = ?'
  ).get(id) as ResumeBuilderDocumentRow | undefined;
}

export function listResumeBuilderDocuments(): ResumeBuilderDocument[] {
  const rows = getDatabase().sqlite.prepare(
    'SELECT id, title, content_json, sections_json, template, design_json, source_kind, source_id, version, created_at, updated_at ' +
    'FROM resume_builder_documents ORDER BY updated_at DESC, id DESC'
  ).all() as ResumeBuilderDocumentRow[];
  return rows.map(parseDocument);
}

export function getResumeBuilderDocument(id: string): ResumeBuilderDocument | null {
  const row = findDocument(id);
  return row ? parseDocument(row) : null;
}

export function saveResumeBuilderDocument(input: {
  id?: string;
  expectedVersion?: number;
  title: string;
  content: TailoredResumeContent;
  sections: ResumeSectionConfig[];
  template: ResumeTemplate;
  design: ResumeDesignOptions;
  sourceKind: ResumeBuilderSourceKind;
  sourceId: string | null;
}): ResumeBuilderDocument {
  const sqlite = getDatabase().sqlite;
  const timestamp = new Date().toISOString();
  const contentJson = JSON.stringify(input.content);
  const sectionsJson = JSON.stringify(input.sections);
  const designJson = JSON.stringify(input.design);
  const title = input.title.trim().slice(0, 180);

  if (input.id) {
    const expectedVersion = input.expectedVersion;
    if (typeof expectedVersion !== 'number' || !Number.isInteger(expectedVersion) || expectedVersion < 1) {
      throw new ResumeBuilderDocumentError('Reload this resume before saving changes.', 409);
    }
    const updated = sqlite.prepare(
      'UPDATE resume_builder_documents SET title = ?, content_json = ?, sections_json = ?, template = ?, design_json = ?, ' +
      'source_kind = ?, source_id = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?'
    ).run(
      title, contentJson, sectionsJson, input.template, designJson,
      input.sourceKind, input.sourceId, timestamp, input.id, expectedVersion
    );
    if (updated.changes !== 1) {
      throw new ResumeBuilderDocumentError('This resume changed in another editor. Reload it before saving to avoid overwriting newer work.', 409);
    }
    const saved = getResumeBuilderDocument(input.id);
    if (!saved) throw new ResumeBuilderDocumentError('The saved resume could not be reopened.', 500);
    return saved;
  }

  const id = randomUUID();
  sqlite.prepare(
    'INSERT INTO resume_builder_documents (id, title, content_json, sections_json, template, design_json, source_kind, source_id, version, created_at, updated_at) ' +
    'VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)'
  ).run(
    id, title, contentJson, sectionsJson, input.template, designJson,
    input.sourceKind, input.sourceId, timestamp, timestamp
  );
  const saved = getResumeBuilderDocument(id);
  if (!saved) throw new ResumeBuilderDocumentError('The saved resume could not be reopened.', 500);
  return saved;
}
