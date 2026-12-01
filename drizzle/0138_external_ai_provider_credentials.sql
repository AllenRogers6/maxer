ALTER TABLE local_ai_settings ADD COLUMN provider_api_base_url TEXT NOT NULL DEFAULT 'https://api.openai.com/v1';
ALTER TABLE local_ai_settings ADD COLUMN provider_model TEXT;
ALTER TABLE local_ai_settings ADD COLUMN provider_api_key TEXT;
