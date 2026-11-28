import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { persistVersionedDocumentRevision } from './versioned-documents.js';

let database: Database.Database | undefined;

afterEach(() => {
  database?.close();
  database = undefined;
});

function setup(): Database.Database {
  database = new Database(':memory:');
  database.exec(`
    CREATE TABLE resume_tailorings (id TEXT PRIMARY KEY, job_posting_id TEXT NOT NULL, content_json TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE resume_tailoring_revisions (id TEXT PRIMARY KEY, resume_tailoring_id TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, content_json TEXT NOT NULL, change_note TEXT, created_at TEXT NOT NULL);
    CREATE TABLE cover_letters (id TEXT PRIMARY KEY, job_posting_id TEXT NOT NULL, content_json TEXT NOT NULL, status TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE cover_letter_revisions (id TEXT PRIMARY KEY, cover_letter_id TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, content_json TEXT NOT NULL, change_note TEXT, created_at TEXT NOT NULL);
    INSERT INTO resume_tailorings VALUES ('resume-1', 'job-1', '{"summary":"current"}', 'draft', '2026-01-01T00:00:00.000Z');
    INSERT INTO resume_tailoring_revisions VALUES ('revision-1', 'resume-1', 1, 'draft', '{"summary":"current"}', NULL, '2026-01-01T00:00:00.000Z');
  `);
  return database;
}

describe('versioned-document failure recovery', () => {
  it('leaves the current document and revision history unchanged when revision insertion fails', () => {
    const db = setup();
    db.exec(`
      CREATE TRIGGER reject_revision_insert
      BEFORE INSERT ON resume_tailoring_revisions
      WHEN NEW.version = 2
      BEGIN
        SELECT RAISE(ABORT, 'forced revision insert failure');
      END;
    `);

    expect(() => persistVersionedDocumentRevision(db, {
      kind: 'resume_tailoring',
      documentId: 'resume-1',
      contentJson: '{"summary":"must not persist"}',
      status: 'confirmed',
      expectedVersion: 1,
      timestamp: '2026-01-02T00:00:00.000Z'
    })).toThrow(/forced revision insert failure/);

    expect(db.prepare('SELECT content_json, status, updated_at FROM resume_tailorings WHERE id = ?').get('resume-1'))
      .toEqual({ content_json: '{"summary":"current"}', status: 'draft', updated_at: '2026-01-01T00:00:00.000Z' });
    expect(db.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_revisions WHERE resume_tailoring_id = ?').get('resume-1'))
      .toMatchObject({ count: 1 });
  });
});