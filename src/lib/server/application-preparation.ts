import { getDatabase } from './db/index.js';
import { getConfirmedResumeProfile, listResumeDocuments } from './resumes.js';
import { listResumeTailorings } from './resume-tailorings.js';
import { listCoverLetters } from './cover-letters.js';
import { APPLICATION_PREPARATION_KEYS, parseApplicationPreparationChecklist, updateApplication } from './jobs.js';

export interface ApplicationPreparationSelection {
  resumeId: string | null;
  tailoringId: string | null;
  coverLetterId: string | null;
  attachmentIds: string[];
}

function readIds(value: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(value ?? '[]');
    return Array.isArray(parsed) ? [...new Set(parsed.filter((item): item is string => typeof item === 'string' && /^[0-9a-f-]{36}$/i.test(item)))].slice(0, 10) : [];
  } catch { return []; }
}

export function getApplicationPreparationReview(applicationId: string) {
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT a.id, a.job_posting_id AS jobId, a.selected_resume_id AS resumeId, a.selected_tailoring_id AS tailoringId, a.selected_cover_letter_id AS coverLetterId, a.attachments_json AS attachmentsJson, a.preparation_checklist_json AS checklistJson, a.final_reviewed_at AS finalReviewedAt, j.title, j.employer_name AS employerName FROM applications a JOIN job_postings j ON j.id = a.job_posting_id WHERE a.id = ?').get(applicationId) as {
    id: string; jobId: string; resumeId: string | null; tailoringId: string | null; coverLetterId: string | null;
    attachmentsJson: string; checklistJson: string; finalReviewedAt: string | null; title: string; employerName: string;
  } | undefined;
  if (!row) throw new Error('Application not found.');
  const resumes = listResumeDocuments();
  const tailorings = listResumeTailorings(row.jobId);
  const coverLetters = listCoverLetters(row.jobId);
  const attachmentIds = readIds(row.attachmentsJson);
  const profile = getConfirmedResumeProfile();
  const answerCounts = client.prepare('SELECT COUNT(*) AS total, SUM(CASE WHEN reviewed_at IS NOT NULL THEN 1 ELSE 0 END) AS reviewed FROM application_answer_drafts WHERE application_id = ?').get(applicationId) as { total: number; reviewed: number | null };
  const selectedTailoring = tailorings.find((item) => item.id === row.tailoringId) ?? null;
  const selectedResume = selectedTailoring ? null : resumes.find((item) => item.id === row.resumeId) ?? null;
  const selectedCoverLetter = coverLetters.find((item) => item.id === row.coverLetterId) ?? null;
  const selectedAttachments = attachmentIds.map((id) => resumes.find((item) => item.id === id)).filter((item): item is NonNullable<typeof item> => Boolean(item));
  const profileFields = [
    { label: 'Full name', value: profile?.fullName?.trim() ?? '', required: true },
    { label: 'Email', value: profile?.email?.trim() ?? '', required: true },
    { label: 'Phone', value: profile?.phone?.trim() ?? '', required: false },
    { label: 'Location', value: profile?.location?.trim() ?? '', required: false }
  ];
  const missing = profileFields.filter((field) => field.required && !field.value).map((field) => field.label + ' is missing from the confirmed profile.');
  if (!selectedResume && !selectedTailoring) missing.push('Select one original or tailored resume.');
  if (selectedTailoring && selectedTailoring.status !== 'confirmed') missing.push('Confirm the selected tailored resume.');
  if (row.coverLetterId && (!selectedCoverLetter || selectedCoverLetter.status !== 'confirmed')) missing.push('Confirm the selected cover letter.');
  if (selectedTailoring?.stale.isStale) missing.push('Review or regenerate the selected tailored resume because its source profile or job posting changed.');
  if (selectedCoverLetter?.stale.isStale) missing.push('Review or regenerate the selected cover letter because its source profile or job posting changed.');
  const checklist = parseApplicationPreparationChecklist(row.checklistJson);
  const checklistComplete = APPLICATION_PREPARATION_KEYS.every((key) => checklist[key]);
  if (answerCounts.total > (answerCounts.reviewed ?? 0)) missing.push('Review or remove every unfinished screening-answer draft.');
  return {
    applicationId, jobId: row.jobId, employerName: row.employerName, jobTitle: row.title,
    selection: { resumeId: selectedResume?.id ?? null, tailoringId: selectedTailoring?.id ?? null, coverLetterId: row.coverLetterId, attachmentIds },
    resumes, tailorings: tailorings.map((item) => ({ id: item.id, status: item.status, version: item.version, label: 'Tailored resume v' + item.version + ' · ' + item.status })),
    coverLetters: coverLetters.map((item) => ({ id: item.id, status: item.status, version: item.version, label: 'Cover letter v' + item.version + ' · ' + item.status })),
    selectedDocuments: {
      resume: selectedTailoring
        ? { id: selectedTailoring.id, filename: (selectedTailoring.content.targetTitle || row.title) + '-resume.pdf' }
        : selectedResume,
      tailoring: selectedTailoring ? { id: selectedTailoring.id, status: selectedTailoring.status, version: selectedTailoring.version } : null,
      coverLetter: selectedCoverLetter ? { id: selectedCoverLetter.id, status: selectedCoverLetter.status, version: selectedCoverLetter.version } : null,
      attachments: selectedAttachments
    },
    profileFields, screening: { total: answerCounts.total, reviewed: answerCounts.reviewed ?? 0, pending: Math.max(0, answerCounts.total - (answerCounts.reviewed ?? 0)) },
    checklist, checklistComplete, missing, finalReviewedAt: row.finalReviewedAt
  };
}

export function saveApplicationPreparation(applicationId: string, input: ApplicationPreparationSelection) {
  const client = getDatabase().sqlite;
  const row = client.prepare('SELECT job_posting_id FROM applications WHERE id = ?').get(applicationId) as { job_posting_id: string } | undefined;
  if (!row) throw new Error('Application not found.');
  if (input.resumeId && input.tailoringId) throw new Error('Select either an original resume or a tailored resume, not both.');
  const exists = (table: string, id: string) => client.prepare('SELECT 1 FROM ' + table + ' WHERE id = ?').get(id);
  if (input.resumeId && !exists('resume_documents', input.resumeId)) throw new Error('Selected resume does not exist.');
  if (input.tailoringId && !client.prepare('SELECT 1 FROM resume_tailorings WHERE id = ? AND job_posting_id = ?').get(input.tailoringId, row.job_posting_id)) throw new Error('Selected tailored resume does not belong to this job.');
  if (input.coverLetterId && !client.prepare('SELECT 1 FROM cover_letters WHERE id = ? AND job_posting_id = ?').get(input.coverLetterId, row.job_posting_id)) throw new Error('Selected cover letter does not belong to this job.');
  const attachmentIds = [...new Set(input.attachmentIds)].filter((id) => id !== input.resumeId).slice(0, 10);
  for (const id of attachmentIds) if (!exists('resume_documents', id)) throw new Error('An attachment document was not found.');
  const changed = client.prepare("UPDATE applications SET selected_resume_id = ?, selected_tailoring_id = ?, selected_cover_letter_id = ?, attachments_json = ?, final_reviewed_at = NULL, status = CASE WHEN status = 'ready' THEN 'preparing' ELSE status END, updated_at = ? WHERE id = ?")
    .run(input.resumeId, input.tailoringId, input.coverLetterId, JSON.stringify(attachmentIds), new Date().toISOString(), applicationId).changes;
  if (!changed) throw new Error('Application could not be updated.');
  return getApplicationPreparationReview(applicationId);
}

export function updateApplicationReview(applicationId: string, action: 'edit' | 'approve' | 'cancel') {
  if (action === 'edit') {
    const changed = getDatabase().sqlite.prepare("UPDATE applications SET final_reviewed_at = NULL, status = CASE WHEN status = 'ready' THEN 'preparing' ELSE status END, updated_at = ? WHERE id = ?").run(new Date().toISOString(), applicationId).changes;
    if (!changed) throw new Error('Application not found.');
  } else if (action === 'approve') {
    const review = getApplicationPreparationReview(applicationId);
    if (review.missing.length) throw new Error('Complete the required information first: ' + review.missing.join('; '));
    if (!review.checklistComplete) throw new Error('Complete every preparation checklist item before approval.');
    updateApplication(applicationId, { finalReview: true });
  } else {
    const client = getDatabase().sqlite;
    const changed = client.prepare("UPDATE applications SET status = 'withdrawn', final_reviewed_at = NULL, updated_at = ? WHERE id = ?").run(new Date().toISOString(), applicationId).changes;
    if (!changed) throw new Error('Application not found.');
    client.prepare("UPDATE application_session_items SET status = 'blocked', last_error = 'Cancelled with the application by the user', updated_at = ? WHERE application_id = ? AND status IN ('queued','preparing','ready','awaiting_approval','paused')").run(new Date().toISOString(), applicationId);
  }
  return getApplicationPreparationReview(applicationId);
}
