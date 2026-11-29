import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';
import { createApplication } from './jobs.js';
import { recordApplicationDocumentExport } from './application-document-exports.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-document-exports-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => deleteWorkspaceData());

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('application document export provenance', () => {
  it('records the exact selected document version, format, hash, and byte length', () => {
    const client = getDatabase().sqlite;
    const now = new Date().toISOString();
    const jobId = randomUUID();
    const tailoringId = randomUUID();
    const coverLetterId = randomUUID();
    const uploadedResumeId = randomUUID();
    const uploadedAttachmentId = randomUUID();
    client.prepare(
      "INSERT INTO job_postings (id, canonical_key, title, employer_name, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, 'active', ?, ?)"
    ).run(jobId, 'application-export-' + jobId, 'Support Associate', 'Example Co', now, now);

    const application = createApplication(jobId);
    client.prepare(
      "INSERT INTO resume_tailorings (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, '{}', '{}', '{}', '{}', 'confirmed', ?, ?)"
    ).run(tailoringId, jobId, now, now);
    client.prepare(
      "INSERT INTO cover_letters (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, '{}', '{}', '{}', '{}', 'confirmed', ?, ?)"
    ).run(coverLetterId, jobId, now, now);
    const uploadedBytes = Buffer.from('%PDF-1.4 uploaded resume');
    const uploadedHash = createHash('sha256').update(uploadedBytes).digest('hex');
    client.prepare(
      'INSERT INTO resume_documents (id, original_filename, media_type, size_bytes, sha256, storage_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run(uploadedResumeId, 'resume.pdf', 'application/pdf', uploadedBytes.length, uploadedHash, uploadedResumeId + '.pdf', now);
    client.prepare('INSERT INTO resume_documents (id, original_filename, media_type, size_bytes, sha256, storage_key, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(uploadedAttachmentId, 'portfolio.pdf', 'application/pdf', 12, 'c'.repeat(64), uploadedAttachmentId + '.pdf', now);
    client.prepare('UPDATE applications SET selected_resume_id = ?, selected_tailoring_id = ?, selected_cover_letter_id = ?, attachments_json = ? WHERE id = ?')
      .run(uploadedResumeId, tailoringId, coverLetterId, JSON.stringify([uploadedAttachmentId]), application.id);

    const file = Buffer.from('confirmed resume export');
    const hash = createHash('sha256').update(file).digest('hex');
    const resumeExportId = recordApplicationDocumentExport({
      documentType: 'resume_tailoring', documentId: tailoringId, documentVersion: 4,
      format: 'pdf', fileSha256: hash, byteLength: file.length
    });
    const coverExportId = recordApplicationDocumentExport({
      documentType: 'cover_letter', documentId: coverLetterId, documentVersion: 2,
      format: 'docx', fileSha256: createHash('sha256').update('cover letter').digest('hex'),
      byteLength: Buffer.byteLength('cover letter')
    });
    const uploadedExportId = recordApplicationDocumentExport({
      documentType: 'uploaded_resume', documentId: uploadedResumeId, documentVersion: 1,
      format: 'pdf', fileSha256: uploadedHash, byteLength: uploadedBytes.length
    });
    const attachmentExportId = recordApplicationDocumentExport({
      applicationId: application.id, documentType: 'uploaded_resume', documentId: uploadedAttachmentId,
      documentVersion: 1, format: 'pdf', fileSha256: 'c'.repeat(64), byteLength: 12
    });
    expect(resumeExportId).toBeTruthy();
    expect(coverExportId).toBeTruthy();
    expect(uploadedExportId).toBeTruthy();
    expect(attachmentExportId).toBeTruthy();
    const rows = client.prepare(
      'SELECT document_type AS documentType, document_id AS documentId, document_version AS documentVersion, format, file_sha256 AS fileSha256, byte_length AS byteLength FROM application_document_exports WHERE application_id = ? ORDER BY document_type'
    ).all(application.id) as Array<{
      documentType: string; documentId: string; documentVersion: number;
      format: string; fileSha256: string; byteLength: number;
    }>;
    expect(rows).toEqual(expect.arrayContaining([
      expect.objectContaining({
        documentType: 'resume_tailoring', documentId: tailoringId, documentVersion: 4,
        format: 'pdf', fileSha256: hash, byteLength: file.length
      }),
      expect.objectContaining({
        documentType: 'cover_letter', documentId: coverLetterId, documentVersion: 2, format: 'docx'
      }),
      expect.objectContaining({
        documentType: 'uploaded_resume', documentId: uploadedResumeId, documentVersion: 1,
        format: 'pdf', fileSha256: uploadedHash, byteLength: uploadedBytes.length
      }),
      expect.objectContaining({
        documentType: 'uploaded_resume', documentId: uploadedAttachmentId, documentVersion: 1,
        format: 'pdf', fileSha256: 'c'.repeat(64), byteLength: 12
      })
    ]));
    expect(recordApplicationDocumentExport({
      documentType: 'resume_tailoring', documentId: randomUUID(), documentVersion: 1,
      format: 'txt', fileSha256: 'a'.repeat(64), byteLength: 10
    })).toBeNull();
    expect(recordApplicationDocumentExport({
      applicationId: randomUUID(), documentType: 'resume_tailoring', documentId: tailoringId, documentVersion: 1,
      format: 'pdf', fileSha256: 'a'.repeat(64), byteLength: 10
    })).toBeNull();
  });
});
