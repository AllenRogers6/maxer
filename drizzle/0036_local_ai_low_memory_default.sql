UPDATE local_ai_settings
SET performance_mode = 'low-memory',
    context_tokens = 4096,
    updated_at = CURRENT_TIMESTAMP
WHERE setup_completed_at IS NULL
  AND performance_mode = 'balanced';
