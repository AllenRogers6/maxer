import { randomUUID } from 'node:crypto';
import type { getDatabase } from './db/index.js';

type SubmissionDocumentType = 'resume_tailoring' | 'cover_letter' | 'uploaded_resume';
type SubmissionDocumentFormat = 'txt' | 'pdf' | 'docx';

interface SubmissionDocumentFileEvidence {
  name: string;
  sizeBytes: number;
  contentType: string;
  sha256?: string | null;
  documentExportId?: string | null;
  documentType?: SubmissionDocumentType;
  documentId?: string;
  documentVersion?: number;
  format?: SubmissionDocumentFormat | null;
  evidenceSource?: 'maxer_upload_verified';
}

export interface SubmissionDocumentAttachmentEvidence {
  label: string;
  required: boolean;
  files: SubmissionDocumentFileEvidence[];
}

type SubmissionSqliteClient = ReturnType<typeof getDatabase>['sqlite'];

interface DocumentExportRow {
  id: string;
  document_type: SubmissionDocumentType;
  document_id: string;
  document_version: number;
  format: SubmissionDocumentFormat;
  file_sha256: string;
  byte_length: number;
}

function clean(value: string, maximum: number): string {
  return value.replace(/[\r\n\0]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maximum);
}

function validSha256(value: string | null | undefined): string | null {
  return typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value) ? value.toLowerCase() : null;
}

export function recordApplicationSubmissionDocuments(input: {
  client: SubmissionSqliteClient;
  submissionRunId: string;
  applicationId: string;
  attachments: readonly SubmissionDocumentAttachmentEvidence[];
  recordedAt: string;
}): number {
  const insert = input.client.prepare(
    'INSERT INTO application_submission_documents (id, submission_run_id, application_id, document_export_id, document_type, document_id, document_version, format, filename, field_label, content_type, byte_length, file_sha256, required, evidence_source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const findById = input.client.prepare(
    'SELECT id, document_type, document_id, document_version, format, file_sha256, byte_length FROM application_document_exports WHERE id = ? AND application_id = ?'
  );
  const findMatches = input.client.prepare(
    'SELECT id, document_type, document_id, document_version, format, file_sha256, byte_length FROM application_document_exports WHERE application_id = ? AND file_sha256 = ? AND byte_length = ? ORDER BY exported_at DESC LIMIT 2'
  );
  let recorded = 0;

  for (const attachment of input.attachments) {
    const fieldLabel = clean(attachment.label || 'File attachment', 500) || 'File attachment';
    for (const file of attachment.files) {
      const filename = clean(file.name, 200);
      const contentType = clean(file.contentType || 'application/octet-stream', 120) || 'application/octet-stream';
      const byteLength = file.sizeBytes;
      if (!filename || !Number.isSafeInteger(byteLength) || byteLength < 0) continue;
      const sha256 = validSha256(file.sha256);
      let matchedExport: DocumentExportRow | undefined;

      if (file.evidenceSource === 'maxer_upload_verified' && file.documentExportId && sha256) {
        const candidate = findById.get(file.documentExportId, input.applicationId) as DocumentExportRow | undefined;
        if (candidate && candidate.file_sha256 === sha256 && candidate.byte_length === byteLength &&
            (!file.documentType || candidate.document_type === file.documentType) &&
            (!file.documentId || candidate.document_id === file.documentId) &&
            (!file.documentVersion || candidate.document_version === file.documentVersion) &&
            (!file.format || candidate.format === file.format)) matchedExport = candidate;
      } else if (file.evidenceSource !== 'maxer_upload_verified' && sha256) {
        const candidates = findMatches.all(input.applicationId, sha256, byteLength) as DocumentExportRow[];
        if (candidates.length === 1) matchedExport = candidates[0];
      }

      const documentType = file.documentType ?? matchedExport?.document_type ?? null;
      const documentId = file.documentId ?? matchedExport?.document_id ?? null;
      const documentVersion = file.documentVersion ?? matchedExport?.document_version ?? null;
      const completeSourceIdentity = documentType && documentId && typeof documentVersion === 'number' && Number.isInteger(documentVersion) && documentVersion > 0;
      const exportId = matchedExport?.id ?? null;
      const evidenceSource = file.evidenceSource === 'maxer_upload_verified'
        ? 'maxer_upload_verified'
        : matchedExport ? 'matched_export' : 'employer_file_input';
      const format = file.format ?? matchedExport?.format ?? null;

      insert.run(
        randomUUID(), input.submissionRunId, input.applicationId, exportId,
        completeSourceIdentity ? documentType : null,
        completeSourceIdentity ? documentId : null,
        completeSourceIdentity ? documentVersion : null,
        format, filename, fieldLabel, contentType, byteLength, sha256,
        attachment.required ? 1 : 0, evidenceSource, input.recordedAt
      );
      recorded += 1;
    }
  }
  return recorded;
}
