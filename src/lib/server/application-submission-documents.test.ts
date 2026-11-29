import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { recordApplicationSubmissionDocuments } from './application-submission-documents.js';

let database: Database.Database;

beforeEach(() => {
  database = new Database(':memory:');
  database.exec(`
    CREATE TABLE applications (id TEXT PRIMARY KEY);
    CREATE TABLE application_submission_runs (id TEXT PRIMARY KEY);
    CREATE TABLE application_document_exports (
      id TEXT PRIMARY KEY, application_id TEXT NOT NULL, document_type TEXT NOT NULL,
      document_id TEXT NOT NULL, document_version INTEGER NOT NULL, format TEXT NOT NULL,
      file_sha256 TEXT NOT NULL, byte_length INTEGER NOT NULL, exported_at TEXT NOT NULL
    );
    CREATE TABLE application_submission_documents (
      id TEXT PRIMARY KEY, submission_run_id TEXT NOT NULL, application_id TEXT NOT NULL,
      document_export_id TEXT, document_type TEXT, document_id TEXT, document_version INTEGER,
      format TEXT, filename TEXT NOT NULL, field_label TEXT NOT NULL, content_type TEXT NOT NULL,
      byte_length INTEGER NOT NULL, file_sha256 TEXT, required INTEGER NOT NULL,
      evidence_source TEXT NOT NULL, recorded_at TEXT NOT NULL
    );
    INSERT INTO applications (id) VALUES ('application-1');
    INSERT INTO application_submission_runs (id) VALUES ('run-1');
  `);
});

afterEach(() => database.close());

describe('application submission document provenance', () => {
  it('links a Maxer-verified upload to the exact export and source version', () => {
    const sha256 = 'a'.repeat(64);
    database.prepare(
      'INSERT INTO application_document_exports (id, application_id, document_type, document_id, document_version, format, file_sha256, byte_length, exported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('export-1', 'application-1', 'resume_tailoring', 'tailoring-1', 3, 'pdf', sha256, 2048, '2026-11-29T12:00:00.000Z');

    const recorded = recordApplicationSubmissionDocuments({
      client: database, submissionRunId: 'run-1', applicationId: 'application-1', recordedAt: '2026-11-29T12:01:00.000Z',
      attachments: [{
        label: 'Resume', required: true,
        files: [{
          name: 'resume.pdf', sizeBytes: 2048, contentType: 'application/pdf', sha256,
          documentExportId: 'export-1', documentType: 'resume_tailoring',
          documentId: 'tailoring-1', documentVersion: 3, format: 'pdf', evidenceSource: 'maxer_upload_verified'
        }]
      }]
    });

    expect(recorded).toBe(1);
    expect(database.prepare('SELECT * FROM application_submission_documents').get()).toMatchObject({
      submission_run_id: 'run-1', document_export_id: 'export-1', document_type: 'resume_tailoring',
      document_id: 'tailoring-1', document_version: 3, file_sha256: sha256,
      evidence_source: 'maxer_upload_verified', required: 1
    });
  });

  it('links a manually present file only when its hash and size match one unique export', () => {
    const sha256 = 'b'.repeat(64);
    database.prepare(
      'INSERT INTO application_document_exports (id, application_id, document_type, document_id, document_version, format, file_sha256, byte_length, exported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run('export-2', 'application-1', 'uploaded_resume', 'resume-1', 1, 'pdf', sha256, 512, '2026-11-29T12:00:00.000Z');

    recordApplicationSubmissionDocuments({
      client: database, submissionRunId: 'run-1', applicationId: 'application-1', recordedAt: '2026-11-29T12:01:00.000Z',
      attachments: [{
        label: 'Resume', required: false,
        files: [{ name: 'candidate.pdf', sizeBytes: 512, contentType: 'application/pdf', sha256 }]
      }]
    });

    expect(database.prepare('SELECT * FROM application_submission_documents').get()).toMatchObject({
      document_export_id: 'export-2', document_id: 'resume-1', evidence_source: 'matched_export'
    });
  });

  it('does not guess when multiple exports have identical bytes', () => {
    const sha256 = 'c'.repeat(64);
    const insert = database.prepare(
      'INSERT INTO application_document_exports (id, application_id, document_type, document_id, document_version, format, file_sha256, byte_length, exported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    );
    insert.run('export-a', 'application-1', 'uploaded_resume', 'resume-a', 1, 'pdf', sha256, 128, '2026-11-29T12:00:00.000Z');
    insert.run('export-b', 'application-1', 'uploaded_resume', 'resume-b', 1, 'pdf', sha256, 128, '2026-11-29T12:00:00.000Z');

    recordApplicationSubmissionDocuments({
      client: database, submissionRunId: 'run-1', applicationId: 'application-1', recordedAt: '2026-11-29T12:01:00.000Z',
      attachments: [{ label: 'Other file', required: false, files: [{ name: 'same.pdf', sizeBytes: 128, contentType: 'application/pdf', sha256 }] }]
    });

    expect(database.prepare('SELECT document_export_id AS exportId, evidence_source AS source FROM application_submission_documents').get())
      .toEqual({ exportId: null, source: 'employer_file_input' });
  });

  it('retains metadata when the employer file cannot be hashed', () => {
    recordApplicationSubmissionDocuments({
      client: database, submissionRunId: 'run-1', applicationId: 'application-1', recordedAt: '2026-11-29T12:01:00.000Z',
      attachments: [{ label: 'Portfolio', required: false, files: [{ name: 'portfolio.pdf', sizeBytes: 4096, contentType: 'application/pdf' }] }]
    });

    expect(database.prepare('SELECT file_sha256 AS sha256, document_export_id AS exportId, evidence_source AS source FROM application_submission_documents').get())
      .toEqual({ sha256: null, exportId: null, source: 'employer_file_input' });
  });
});
