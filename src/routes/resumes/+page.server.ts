import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types.js';
import { getConfirmedResumeProfile, listResumeDocuments } from '#lib/server/resumes.js';
import { listResumeBuilderDocuments } from '#lib/server/resume-builder-documents.js';
import { listResumeTailoringLibraryItems } from '#lib/server/resume-tailorings.js';
import { getDatabase } from '#lib/server/db/index.js';
import { listStructuredResumeEntries } from '#lib/server/structured-resume.js';

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  const resumes = listResumeDocuments();
  const builderDocuments = listResumeBuilderDocuments();
  const tailorings = listResumeTailoringLibraryItems();
  const libraryItems = [
    ...resumes.map((resume) => ({
      id: resume.id,
      kind: 'uploaded' as const,
      name: resume.filename,
      format: resume.contentType === 'application/pdf' ? 'PDF' : 'DOCX',
      sizeBytes: resume.sizeBytes,
      createdAt: resume.createdAt,
      updatedAt: resume.createdAt,
      details: 'Imported original · ' + resume.sizeBytes.toLocaleString() + ' bytes',
      previewName: resume.filename,
      previewHeading: 'Imported document',
      previewUrl: '/api/resumes/' + resume.id + '/preview',
      editUrl: '/resume-builder?source=' + resume.id,
      sha256: resume.sha256
    })),
    ...builderDocuments.map((document) => ({
      id: document.id,
      kind: 'builder' as const,
      name: document.title,
      format: 'PDF',
      sizeBytes: 0,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
      details: (document.title.startsWith('CV · ') ? 'CV Studio' : 'Resume Studio') + ' · v' + document.version + ' · ' + document.template,
      previewName: document.content.fullName,
      previewHeading: document.title.startsWith('CV · ') ? 'Curriculum Vitae' : document.content.targetTitle || document.content.targetEmployer || 'Resume',
      previewUrl: '/api/resume-builder/documents/' + document.id + '/preview',
      editUrl: '/resume-builder?document=' + document.id,
      version: document.version
    })),
    ...tailorings.map((tailoring) => ({
      id: tailoring.id,
      kind: 'tailored' as const,
      name: [tailoring.jobTitle, tailoring.employerName].filter(Boolean).join(' · ') + ' resume',
      format: 'PDF',
      sizeBytes: 0,
      createdAt: tailoring.updatedAt,
      updatedAt: tailoring.updatedAt,
      details: 'Job-tailored · ' + tailoring.status + ' · v' + tailoring.version,
      previewName: tailoring.jobTitle,
      previewHeading: tailoring.employerName,
      previewUrl: '/api/resume-tailorings/' + tailoring.id + '/preview',
      editUrl: '/resume-builder?tailoring=' + tailoring.id,
      version: tailoring.version,
      status: tailoring.status
    }))
  ].toSorted((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const confirmedProfile = getConfirmedResumeProfile();
  const profileEvidence = confirmedProfile ? listStructuredResumeEntries(getDatabase().sqlite) : [];
  return { resumes, libraryItems, confirmedProfile, profileEvidence };
};
