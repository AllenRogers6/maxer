ALTER TABLE local_ai_settings ADD COLUMN allow_resume_summary_editing INTEGER NOT NULL DEFAULT 1 CHECK (allow_resume_summary_editing IN (0,1));
ALTER TABLE local_ai_settings ADD COLUMN allow_resume_experience_editing INTEGER NOT NULL DEFAULT 1 CHECK (allow_resume_experience_editing IN (0,1));
ALTER TABLE local_ai_settings ADD COLUMN allow_resume_skills_editing INTEGER NOT NULL DEFAULT 1 CHECK (allow_resume_skills_editing IN (0,1));
ALTER TABLE local_ai_settings ADD COLUMN allow_cover_letter_editing INTEGER NOT NULL DEFAULT 1 CHECK (allow_cover_letter_editing IN (0,1));
