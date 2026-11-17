import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';

export type ApplicationDocumentType = 'resume_tailoring' | 'cover_letter' | 'uploaded_resume';
export type ApplicationDocumentFormat = 'txt' | 'pdf' | 'docx';

export function recordApplicationDocumentExport(input: {
  documentType: ApplicationDocumentType;
  documentId: string;
  documentVersion: number;
  format: ApplicationDocumentFormat;
  fileSha256: string;
  byteLength: number;
}): string | null {
  if (!Number.isInteger(input.documentVersion) || input.documentVersion < 1) throw new Error('A confirmed document version is required.');
  if (!Number.isInteger(input.byteLength) || input.byteLength < 0) throw new Error('A valid export byte length is required.');
  if (!/^[a-f0-9]{64}$/i.test(input.fileSha256)) throw new Error('A SHA-256 file hash is required.');
  const client = getDatabase().sqlite;
  const selectedColumn = input.documentType === 'resume_tailoring'
    ? 'selected_tailoring_id'
    : input.documentType === 'cover_letter' ? 'selected_cover_letter_id' : 'selected_resume_id';
  const application = client.prepare('SELECT id FROM applications WHERE ' + selectedColumn + ' = ? LIMIT 1')
    .get(input.documentId) as { id: string } | undefined;
  if (!application) return null;
  const id = randomUUID();
  client.prepare(
    'INSERT INTO application_document_exports (id, application_id, document_type, document_id, document_version, format, file_sha256, byte_length, exported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    id, application.id, input.documentType, input.documentId, input.documentVersion,
    input.format, input.fileSha256.toLowerCase(), input.byteLength, new Date().toISOString()
  );
  return id;
}
