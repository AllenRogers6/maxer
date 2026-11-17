import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { appendVersionedDocumentRevision, VersionedDocumentError } from './versioned-documents.js';

let database: Database.Database | undefined;

afterEach(() => {
  database?.close();
  database = undefined;
});

function setup(): Database.Database {
  database = new Database(':memory:');
  database.exec(`
    CREATE TABLE resume_tailorings (id TEXT PRIMARY KEY, content_json TEXT NOT NULL, status TEXT NOT NULL);
    CREATE TABLE resume_tailoring_revisions (id TEXT PRIMARY KEY, resume_tailoring_id TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, content_json TEXT NOT NULL, change_note TEXT, created_at TEXT NOT NULL);
    CREATE TABLE cover_letters (id TEXT PRIMARY KEY, content_json TEXT NOT NULL, status TEXT NOT NULL);
    CREATE TABLE cover_letter_revisions (id TEXT PRIMARY KEY, cover_letter_id TEXT NOT NULL, version INTEGER NOT NULL, status TEXT NOT NULL, content_json TEXT NOT NULL, change_note TEXT, created_at TEXT NOT NULL);
    INSERT INTO resume_tailorings VALUES ('r1', '{"summary":"old"}', 'draft');
    INSERT INTO resume_tailoring_revisions VALUES ('rr1', 'r1', 1, 'draft', '{"summary":"old"}', NULL, '2026-01-01T00:00:00.000Z');
    INSERT INTO cover_letters VALUES ('c1', '{"opening":"old"}', 'draft');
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
    try {
      appendVersionedDocumentRevision(db, {
        kind: 'cover_letter', documentId: 'missing', contentJson: '{}',
        status: 'draft', expectedVersion: 1
      });
      throw new Error('Expected missing-document failure.');
    } catch (error) {
      expect(error).toBeInstanceOf(VersionedDocumentError);
      expect(error).toMatchObject({ status: 404 });
    }
    expect(db.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_revisions').get()).toMatchObject({ count: 1 });
  });
});
