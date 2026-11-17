UPDATE local_ai_settings
SET context_tokens = 8192
WHERE context_tokens = 4096 AND setup_completed_at IS NULL;
