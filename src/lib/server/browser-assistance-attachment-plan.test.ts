import { describe, expect, it } from 'vitest';
import {
  employerFileInputIdentity,
  resolveEmployerAttachmentReviewFiles,
  planEmployerDocumentAssignments,
  type ApplicationUploadDocument,
  type EmployerFileInput,
  type VerifiedEmployerAttachment
} from './browser-assistance-attachments.js';

function makeInput(overrides: Partial<EmployerFileInput> = {}): EmployerFileInput {
  return {
    index: 0,
    id: '',
    name: '',
    testId: '',
    automationId: '',
    label: 'Resume',
    accessibleLabel: 'Resume',
    contextText: '',
    hasRemoveAction: false,
    uploadPending: false,
    uploadError: '',
    uploadErrorCategory: 'none',
    accept: '.pdf',
    advertisedFormats: ['pdf'],
    multiple: false,
    hasFiles: false,
    files: [],
    disabled: false,
    required: false,
    visible: true,
    triggerVisible: true,
    helpPresent: false,
    advertisedMaxBytes: null,
    advertisedMaxCount: null,
    describedByCount: 0,
    ariaInvalid: false,
    nativeValid: true,
    hasProgressIndicator: false,
    progressPercent: null,
    ...overrides
  };
}

function makeDocument(
  role: ApplicationUploadDocument['role'],
  filename: string,
  overrides: Partial<ApplicationUploadDocument> = {}
): ApplicationUploadDocument {
  return {
    role,
    filename,
    contentType: 'application/pdf',
    bytes: Buffer.from('%PDF-1.7 synthetic fixture'),
    documentType: role === 'resume' ? 'uploaded_resume' : role === 'coverLetter' ? 'cover_letter' : 'uploaded_resume',
    documentId: role + '-document',
    documentVersion: 1,
    format: 'pdf',
    ...overrides
  };
}

function assignmentsByRole(plan: ReturnType<typeof planEmployerDocumentAssignments>) {
  return [...plan.assignments.entries()].map(([index, documents]) => [
    index,
    documents.map((document) => document.role)
  ]);
}

describe('browser-assisted document assignment safety', () => {
  it('keeps verified upload identity stable when employer UI adds the uploaded filename and remove action', () => {
    const beforeUpload = makeInput({
      id: 'resume-file',
      name: 'resume',
      label: 'resume resume-file Upload resume Upload resume',
      accessibleLabel: 'resume resume-file Upload resume'
    });
    const afterUpload = makeInput({
      ...beforeUpload,
      name: '',
      label: 'resume-file Upload resume Upload resume morgan-lee-lifecycle-resume.pdf Remove',
      accessibleLabel: 'resume-file Upload resume morgan-lee-lifecycle-resume.pdf Remove',
      contextText: 'Upload resume morgan-lee-lifecycle-resume.pdf Remove',
      hasFiles: true,
      hasRemoveAction: true,
      files: [{
        name: 'morgan-lee-lifecycle-resume.pdf',
        size: 745,
        contentType: 'application/pdf',
        sha256: 'a'.repeat(64)
      }]
    });
    const verified: VerifiedEmployerAttachment = {
      controlIdentity: employerFileInputIdentity(beforeUpload),
      label: 'Resume',
      files: [{
        name: 'morgan-lee-lifecycle-resume.pdf',
        sizeBytes: 745,
        contentType: 'application/pdf',
        sha256: 'a'.repeat(64),
        documentExportId: 'document-export-1',
        documentType: 'uploaded_resume',
        documentId: 'resume-1',
        documentVersion: 1,
        format: 'pdf',
        evidenceSource: 'maxer_upload_verified'
      }]
    };

    expect(employerFileInputIdentity(afterUpload)).toBe(verified.controlIdentity);
    expect(resolveEmployerAttachmentReviewFiles(
      afterUpload.files,
      verified.files,
      true
    )).toMatchObject([{
      name: 'morgan-lee-lifecycle-resume.pdf',
      sha256: 'a'.repeat(64),
      evidenceSource: 'maxer_upload_verified',
      documentExportId: 'document-export-1'
    }]);
  });

  it('maps selected resumes, cover letters, and supporting files only to their matching labelled fields', () => {
    const inputs = [
      makeInput({ index: 0, id: 'resume', label: 'Resume / CV', accessibleLabel: 'Resume' }),
      makeInput({ index: 1, id: 'cover-letter', label: 'Cover letter', accessibleLabel: 'Cover letter' }),
      makeInput({ index: 2, id: 'supporting', label: 'Supporting documents', accessibleLabel: 'Supporting documents' })
    ];
    const documents = [
      makeDocument('resume', 'resume.pdf'),
      makeDocument('coverLetter', 'cover-letter.pdf'),
      makeDocument('attachment', 'portfolio.pdf')
    ];

    const plan = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: inputs,
      documents,
      verifiedAttachments: [],
      pendingAttachments: []
    });

    expect(assignmentsByRole(plan)).toEqual([
      [0, ['resume']],
      [1, ['coverLetter']],
      [2, ['attachment']]
    ]);
    expect(plan.assigned.size).toBe(3);
  });

  it('does not take over employer-owned selections, disabled fields, or fields with a remove action', () => {
    const inputs = [
      makeInput({
        index: 0,
        label: 'Resume',
        hasFiles: true,
        files: [{ name: 'existing.pdf', size: 12, contentType: 'application/pdf' }],
        contextText: 'existing.pdf'
      }),
      makeInput({ index: 1, label: 'Cover letter', disabled: true }),
      makeInput({ index: 2, label: 'Supporting documents', hasRemoveAction: true })
    ];

    const plan = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: inputs,
      documents: [makeDocument('resume', 'resume.pdf')],
      verifiedAttachments: [],
      pendingAttachments: []
    });

    expect(plan.assignments.size).toBe(0);
    expect(plan.availableInputIndices.size).toBe(0);
  });

  it('reuses a populated field only for a matching Maxer-pending selection and rejects stale pending metadata', () => {
    const matchingInput = makeInput({
      id: 'resume',
      hasFiles: true,
      files: [{ name: 'resume.pdf', size: 28, contentType: 'application/pdf' }],
      contextText: 'resume.pdf'
    });
    const pending = [{
      controlIdentity: employerFileInputIdentity(matchingInput),
      files: [{ name: 'resume.pdf', sizeBytes: 28, contentType: 'application/pdf', sha256: 'a'.repeat(64) }]
    }];
    const resume = makeDocument('resume', 'resume.pdf');

    const matchingPlan = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: [matchingInput],
      documents: [resume],
      verifiedAttachments: [],
      pendingAttachments: pending
    });
    expect(matchingPlan.assigned.has(resume)).toBe(true);
    expect(matchingPlan.stalePendingControlIdentities).toEqual([]);

    const staleInput = makeInput({
      id: 'resume',
      hasFiles: true,
      files: [{ name: 'resume.pdf', size: 29, contentType: 'application/pdf' }],
      contextText: 'resume.pdf'
    });
    const stalePlan = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: [staleInput],
      documents: [resume],
      verifiedAttachments: [],
      pendingAttachments: pending
    });
    expect(stalePlan.assignments.size).toBe(0);
    expect(stalePlan.stalePendingControlIdentities).toEqual([employerFileInputIdentity(staleInput)]);
  });

  it('does not reuse a field already verified as uploaded in the active browser session', () => {
    const input = makeInput({ id: 'resume' });
    const verified: VerifiedEmployerAttachment = {
      controlIdentity: employerFileInputIdentity(input),
      label: 'Resume',
      files: [{
        name: 'resume.pdf',
        sizeBytes: 28,
        contentType: 'application/pdf',
        sha256: 'a'.repeat(64),
        documentExportId: null,
        documentType: 'uploaded_resume',
        documentId: 'resume-1',
        documentVersion: 1,
        format: 'pdf',
        evidenceSource: 'maxer_upload_verified'
      }]
    };

    const plan = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: [input],
      documents: [makeDocument('resume', 'resume.pdf')],
      verifiedAttachments: [verified],
      pendingAttachments: []
    });

    expect(plan.assignments.size).toBe(0);
    expect(plan.availableInputIndices.size).toBe(0);
  });

  it('leaves ambiguous generic upload fields untouched rather than guessing their document roles', () => {
    const inputs = [
      makeInput({ index: 0, label: 'Upload a document', accessibleLabel: 'Upload a document' }),
      makeInput({ index: 1, label: 'Attach a file', accessibleLabel: 'Attach a file' })
    ];

    const plan = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: inputs,
      documents: [makeDocument('resume', 'resume.pdf')],
      verifiedAttachments: [],
      pendingAttachments: []
    });

    expect(plan.assignments.size).toBe(0);
  });

  it('uses one multiple-file input only when every selected document matches its accepted format', () => {
    const input = makeInput({
      label: 'Upload files',
      accessibleLabel: 'Upload files',
      multiple: true,
      accept: '.pdf'
    });
    const documents = [
      makeDocument('resume', 'resume.pdf'),
      makeDocument('coverLetter', 'cover-letter.pdf'),
      makeDocument('attachment', 'portfolio.pdf')
    ];

    const plan = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: [input],
      documents,
      verifiedAttachments: [],
      pendingAttachments: []
    });

    expect(assignmentsByRole(plan)).toEqual([[0, ['resume', 'coverLetter', 'attachment']]]);
  });

  it('does not map documents when the employer field rejects the extension or MIME type', () => {
    const rejectedExtension = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: [makeInput({ label: 'Resume', accept: '.docx' })],
      documents: [makeDocument('resume', 'resume.pdf')],
      verifiedAttachments: [],
      pendingAttachments: []
    });
    expect(rejectedExtension.assignments.size).toBe(0);

    const rejectedMime = planEmployerDocumentAssignments({
      provider: 'greenhouse',
      fileInputs: [makeInput({ label: 'Resume', accept: 'application/pdf' })],
      documents: [makeDocument('resume', 'resume.pdf', { contentType: 'application/octet-stream' })],
      verifiedAttachments: [],
      pendingAttachments: []
    });
    expect(rejectedMime.assignments.size).toBe(0);
  });
});
