ALTER TABLE application_sessions ADD COLUMN pause_reason_code TEXT
  CHECK (pause_reason_code IS NULL OR pause_reason_code IN (
    'user_paused',
    'verification_required',
    'browser_interrupted',
    'uncertain_submission',
    'user_input_required',
    'daily_quota_reached',
    'stopped_by_user',
    'manual_review_required'
  ));

UPDATE application_sessions
SET pause_reason_code = CASE
  WHEN pause_reason LIKE 'Verification required:%' THEN 'verification_required'
  WHEN pause_reason LIKE 'Browser interrupted:%' THEN 'browser_interrupted'
  WHEN pause_reason LIKE 'Auto Apply needs your input:%' THEN 'user_input_required'
  WHEN lower(pause_reason) LIKE '%manual verification%' THEN 'uncertain_submission'
  WHEN pause_reason = 'Paused by user' THEN 'user_paused'
  WHEN pause_reason = 'Daily submission quota reached' THEN 'daily_quota_reached'
  WHEN pause_reason = 'Stopped by user' THEN 'stopped_by_user'
  ELSE pause_reason_code
END
WHERE status IN ('paused','stopped');
