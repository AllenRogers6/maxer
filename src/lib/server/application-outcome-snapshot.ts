import { getDatabase } from './db/index.js';

export function captureAppliedResumeVariant(applicationId: string): void {
  getDatabase().sqlite.prepare(
    `UPDATE applications SET
      applied_resume_variant = COALESCE(applied_resume_variant,
        CASE WHEN selected_tailoring_id IS NOT NULL THEN COALESCE((
          SELECT CASE WHEN json_valid(rt.content_json) THEN json_extract(rt.content_json, '$.targetTitle') END || ' (tailored)'
          FROM resume_tailorings rt WHERE rt.id = applications.selected_tailoring_id
        ), 'Tailored resume')
        ELSE COALESCE((
          SELECT rd.original_filename FROM resume_documents rd
          WHERE rd.id = applications.selected_resume_id
        ), 'No resume recorded') END),
      applied_tailoring_enabled = COALESCE(applied_tailoring_enabled,
        CASE WHEN selected_tailoring_id IS NULL THEN 0 ELSE 1 END)
     WHERE id = ?`
  ).run(applicationId);
}
