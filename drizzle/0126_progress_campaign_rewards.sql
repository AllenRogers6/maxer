CREATE TABLE progress_events_next (
  id TEXT PRIMARY KEY,
  event_key TEXT NOT NULL UNIQUE CHECK(length(event_key) BETWEEN 1 AND 240),
  event_type TEXT NOT NULL CHECK(event_type IN (
    'job_saved','application_created','application_applied','interview','offer',
    'resume_tailored','cover_letter_created','career_assessment_completed',
    'career_saved','career_plan_step_completed','achievement_bonus','goal_bonus',
    'quest_bonus','chapter_bonus'
  )),
  points INTEGER NOT NULL CHECK(points BETWEEN 0 AND 100000),
  created_at TEXT NOT NULL
);

INSERT INTO progress_events_next (id,event_key,event_type,points,created_at)
SELECT id,event_key,event_type,points,created_at FROM progress_events;

DROP TABLE progress_events;
ALTER TABLE progress_events_next RENAME TO progress_events;

CREATE INDEX progress_events_created_idx ON progress_events(created_at DESC);
CREATE INDEX progress_events_type_date_idx ON progress_events(event_type,created_at);
