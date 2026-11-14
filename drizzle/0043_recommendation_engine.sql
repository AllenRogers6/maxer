ALTER TABLE preferences ADD COLUMN recommendation_focus TEXT NOT NULL DEFAULT 'balanced'
  CHECK(recommendation_focus IN ('balanced','pay','commute','relevance'));
ALTER TABLE preferences ADD COLUMN include_stretch_roles INTEGER NOT NULL DEFAULT 1
  CHECK(include_stretch_roles IN (0,1));
ALTER TABLE preferences ADD COLUMN recommendation_exploration_percent INTEGER NOT NULL DEFAULT 10
  CHECK(recommendation_exploration_percent BETWEEN 0 AND 30);

CREATE TABLE recommendation_events (
  id TEXT PRIMARY KEY,
  job_posting_id TEXT NOT NULL REFERENCES job_postings(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK(event_type IN ('impression','click','feedback')),
  section TEXT NOT NULL DEFAULT 'unknown' CHECK(length(section) BETWEEN 1 AND 40),
  position INTEGER CHECK(position IS NULL OR position BETWEEN 1 AND 100),
  recommendation_score INTEGER CHECK(recommendation_score IS NULL OR recommendation_score BETWEEN 0 AND 100),
  feedback_reason TEXT CHECK(feedback_reason IS NULL OR feedback_reason IN (
    'not_interested','pay_too_low','too_far','too_senior','wrong_industry','wrong_company','low_quality'
  )),
  created_at TEXT NOT NULL
);
CREATE INDEX recommendation_events_created_idx ON recommendation_events(created_at);
CREATE INDEX recommendation_events_job_idx ON recommendation_events(job_posting_id, created_at);
CREATE INDEX recommendation_events_type_idx ON recommendation_events(event_type, created_at);
