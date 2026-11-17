UPDATE application_sessions
SET mode = 'prepare', automatic_consent_at = NULL, updated_at = CURRENT_TIMESTAMP
WHERE mode <> 'prepare';

UPDATE application_adapters
SET allowed_capabilities_json = COALESCE((
  SELECT json_group_array(value)
  FROM json_each(application_adapters.allowed_capabilities_json)
  WHERE value IN ('open', 'autofill', 'screening')
), '[]'),
permission_status = 'declared',
reviewed_at = NULL,
updated_at = CURRENT_TIMESTAMP
WHERE allowed_capabilities_json LIKE '%"attach"%'
   OR allowed_capabilities_json LIKE '%"submit"%';

UPDATE application_session_items
SET status = 'needs_user',
    last_error = 'A previous submission attempt must be verified manually. Maxer does not retry or submit.',
    updated_at = CURRENT_TIMESTAMP
WHERE status = 'submitting';

UPDATE application_sessions
SET status = 'paused',
    pause_reason = 'A previous submission attempt needs manual verification',
    updated_at = CURRENT_TIMESTAMP
WHERE id IN (
  SELECT session_id FROM application_session_items WHERE status = 'needs_user'
);
