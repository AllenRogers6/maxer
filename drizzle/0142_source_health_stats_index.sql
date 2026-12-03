CREATE INDEX source_health_stats_source_date_idx ON source_health_events(source_configuration_id, completed_at DESC);

DELETE FROM source_health_events
WHERE id NOT IN (
  SELECT id FROM source_health_events ORDER BY id DESC LIMIT 12000
);
