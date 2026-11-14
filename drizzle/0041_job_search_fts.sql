CREATE VIRTUAL TABLE job_postings_fts USING fts5(
  title,
  employer_name,
  description_text,
  content='job_postings',
  content_rowid='rowid',
  tokenize='porter unicode61 remove_diacritics 2',
  prefix='2 3 4'
);
CREATE TRIGGER job_postings_fts_insert AFTER INSERT ON job_postings BEGIN
  INSERT INTO job_postings_fts(rowid, title, employer_name, description_text)
  VALUES (new.rowid, new.title, new.employer_name, COALESCE(new.description_text, ''));
END;
CREATE TRIGGER job_postings_fts_delete AFTER DELETE ON job_postings BEGIN
  INSERT INTO job_postings_fts(job_postings_fts, rowid, title, employer_name, description_text)
  VALUES ('delete', old.rowid, old.title, old.employer_name, COALESCE(old.description_text, ''));
END;
CREATE TRIGGER job_postings_fts_update AFTER UPDATE OF title, employer_name, description_text ON job_postings BEGIN
  INSERT INTO job_postings_fts(job_postings_fts, rowid, title, employer_name, description_text)
  VALUES ('delete', old.rowid, old.title, old.employer_name, COALESCE(old.description_text, ''));
  INSERT INTO job_postings_fts(rowid, title, employer_name, description_text)
  VALUES (new.rowid, new.title, new.employer_name, COALESCE(new.description_text, ''));
END;
INSERT INTO job_postings_fts(job_postings_fts) VALUES('rebuild');
