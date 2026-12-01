import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { appendVersionedDocumentRevision, getVersionedDocumentRevision, listVersionedDocumentRevisions, persistVersionedDocumentRevision, VersionedDocumentError } from './versioned-documents.js';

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
    INSERT INTO resume_tailorings VALUES ('r1', 'job1', '{"summary":"old"}', 'draft', '2026-01-01T00:00:00.000Z');
    INSERT INTO resume_tailoring_revisions VALUES ('rr1', 'r1', 1, 'draft', '{"summary":"old"}', NULL, '2026-01-01T00:00:00.000Z');
    INSERT INTO cover_letters VALUES ('c1', 'job1', '{"opening":"old"}', 'draft', '2026-01-01T00:00:00.000Z');
    INSERT INTO cover_letter_revisions VALUES ('cr1', 'c1', 1, 'draft', '{"opening":"old"}', NULL, '2026-01-01T00:00:00.000Z');
  `);
  return database;
}

describe('shared versioned-document revisions', () => {
  it('appends resume revisions with optimistic version checks', () => {
    const db = setup();
    expect(appendVersionedDocumentRevision(db, {
      kind: 'resume_tailoring', documentId: 'r1', contentJson: '{"summary":"new"}',
      status: 'draft', expectedVersion: 1, timestamp: '2026-01-02T00:00:00.000Z'
    })).toEqual({ version: 2, changed: true });
    expect(db.prepare('SELECT version, content_json FROM resume_tailoring_revisions WHERE resume_tailoring_id = ? ORDER BY version DESC LIMIT 1').get('r1'))
      .toMatchObject({ version: 2, content_json: '{"summary":"new"}' });
  });

  it('uses the same path for cover letters and ignores no-op saves', () => {
    const db = setup();
    expect(appendVersionedDocumentRevision(db, {
      kind: 'cover_letter', documentId: 'c1', contentJson: '{"opening":"old"}',
      status: 'draft', expectedVersion: 1
    })).toEqual({ version: 1, changed: false });
    expect(appendVersionedDocumentRevision(db, {
      kind: 'cover_letter', documentId: 'c1', contentJson: '{"opening":"new"}',
      status: 'draft', expectedVersion: 1
    })).toEqual({ version: 2, changed: true });
  });

  it('rejects stale tabs and missing documents without adding revisions', () => {
    const db = setup();
    expect(() => appendVersionedDocumentRevision(db, {
      kind: 'resume_tailoring', documentId: 'r1', contentJson: '{}',
      status: 'draft', expectedVersion: 2
    })).toThrow(VersionedDocumentError);
    let missingDocumentError: unknown;
    try {
      appendVersionedDocumentRevision(db, {
        kind: 'cover_letter', documentId: 'missing', contentJson: '{}',
        status: 'draft', expectedVersion: 1
      });
    } catch (error) {
      missingDocumentError = error;
    }
    expect(missingDocumentError).toBeInstanceOf(VersionedDocumentError);
    expect(missingDocumentError).toMatchObject({ status: 404 });
    expect(db.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_revisions').get()).toMatchObject({ count: 1 });
  });
  it('shares persistence, revision reads, and job-scoped revision lists across both document kinds', () => {
    const db = setup();
    for (const item of [
      { kind: 'resume_tailoring' as const, id: 'r1', content: '{"summary":"new"}' },
      { kind: 'cover_letter' as const, id: 'c1', content: '{"opening":"new"}' }
    ]) {
      expect(persistVersionedDocumentRevision(db, {
        kind: item.kind, documentId: item.id, contentJson: item.content,
        status: 'confirmed', expectedVersion: 1, timestamp: '2026-01-02T00:00:00.000Z'
      })).toEqual({ version: 2, changed: true });
      const table = item.kind === 'resume_tailoring' ? 'resume_tailorings' : 'cover_letters';
      expect(db.prepare('SELECT content_json, status, updated_at FROM ' + table + ' WHERE id = ?').get(item.id))
        .toEqual({
          content_json: item.content,
          status: 'confirmed',
          updated_at: '2026-01-02T00:00:00.000Z'
        });
      expect(getVersionedDocumentRevision(db, item.kind, item.id, 2)).toMatchObject({
        documentId: item.id,
        version: 2,
        status: 'confirmed',
        contentJson: item.content
      });
      expect(listVersionedDocumentRevisions(db, item.kind, 'job1')).toHaveLength(2);
      expect(listVersionedDocumentRevisions(db, item.kind, 'other-job')).toHaveLength(0);
    }
  });

  it('does not rewrite the current document for no-op saves and maps missing revision reads', () => {
    const db = setup();
    expect(persistVersionedDocumentRevision(db, {
      kind: 'cover_letter', documentId: 'c1', contentJson: '{"opening":"old"}',
      status: 'draft', expectedVersion: 1, timestamp: '2026-01-03T00:00:00.000Z'
    })).toEqual({ version: 1, changed: false });
    expect(db.prepare('SELECT updated_at FROM cover_letters WHERE id = ?').get('c1'))
      .toMatchObject({ updated_at: '2026-01-01T00:00:00.000Z' });
    expect(() => getVersionedDocumentRevision(db, 'cover_letter', 'c1', 9))
      .toThrow(VersionedDocumentError);
  });

  it('treats equivalent JSON content with different formatting as a no-op', () => {
    const db = setup();
    expect(appendVersionedDocumentRevision(db, {
      kind: 'resume_tailoring', documentId: 'r1', contentJson: '{ "summary": "old" }',
      status: 'draft', expectedVersion: 1
    })).toEqual({ version: 1, changed: false });
    expect(db.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_revisions WHERE resume_tailoring_id = ?').get('r1'))
      .toMatchObject({ count: 1 });
  });

  it('rolls back the appended revision when the current document update fails', () => {
    const db = setup();
    db.exec(`
      CREATE TRIGGER reject_confirmed_cover_letter
      BEFORE UPDATE ON cover_letters
      WHEN NEW.status = 'confirmed'
      BEGIN
        SELECT RAISE(ABORT, 'forced update failure');
      END;
    `);
    expect(() => persistVersionedDocumentRevision(db, {
      kind: 'cover_letter', documentId: 'c1', contentJson: '{"opening":"new"}',
      status: 'confirmed', expectedVersion: 1, timestamp: '2026-01-02T00:00:00.000Z'
    })).toThrow(/forced update failure/);
    expect(db.prepare('SELECT content_json, status FROM cover_letters WHERE id = ?').get('c1'))
      .toMatchObject({ content_json: '{"opening":"old"}', status: 'draft' });
    expect(db.prepare('SELECT COUNT(*) AS count FROM cover_letter_revisions WHERE cover_letter_id = ?').get('c1'))
      .toMatchObject({ count: 1 });
  });

});
