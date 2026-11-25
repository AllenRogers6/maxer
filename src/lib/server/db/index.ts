import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { APPLICATION_PLATFORM_CATALOG } from '#lib/application-platforms.js';
import { schema } from './schema.js';

export type MaxerDatabase = BetterSQLite3Database<typeof schema>;

let sqlite: Database.Database | undefined;
let orm: MaxerDatabase | undefined;

export function getDataDirectory(): string {
  const configured = process.env.MAXER_DATA_DIR?.trim();
  if (configured) return resolve(configured);
  if (platform() === 'win32') return resolve(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'Maxer');
  if (platform() === 'darwin') return resolve(homedir(), 'Library', 'Application Support', 'Maxer');
  return resolve(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'maxer');
}

function assertDatabaseIntegrity(client: Database.Database, stage: string): void {
  const result = client.pragma('integrity_check', { simple: true });
  if (result !== 'ok') throw new Error('Maxer database integrity check failed ' + stage + '. Restore the latest verified backup before continuing.');
}

function getDatabaseFilePath(client: Database.Database): string | null {
  const databases = client.pragma('database_list') as Array<{ name: string; file: string }>;
  return databases.find((database) => database.name === 'main')?.file || null;
}

function createPreMigrationBackup(client: Database.Database): string | null {
  const path = getDatabaseFilePath(client);
  if (!path) return null;
  const directory = join(dirname(path), 'migration-backups');
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch { /* POSIX permissions are unavailable on Windows. */ }
  const backup = join(directory, 'pre-migration-' + new Date().toISOString().replace(/[:.]/g, '-') + '-' + randomUUID() + '.sqlite');
  client.exec("VACUUM INTO '" + backup.replace(/'/g, "''") + "'");
  try { chmodSync(backup, 0o600); } catch { /* POSIX permissions are unavailable on Windows. */ }
  return backup;
}

function removeMigrationTemporaryFiles(path: string): void {
  for (const file of [path, path + '-wal', path + '-shm', path + '-journal']) {
    if (existsSync(file)) rmSync(file, { force: true });
  }
}

function pruneMigrationBackups(directory: string, maximum = 10): void {
  const retained = readdirSync(directory).flatMap((name) => {
    if (!name.startsWith('pre-migration-') || !name.endsWith('.sqlite')) return [];
    const path = join(directory, name);
    try {
      const info = lstatSync(path);
      if (!info.isFile() || info.isSymbolicLink()) return [];
      return [{ path, modifiedAt: info.mtimeMs }];
    } catch { return []; }
  }).sort((left, right) => right.modifiedAt - left.modifiedAt);
  for (const item of retained.slice(Math.max(0, maximum))) rmSync(item.path, { force: true });
}

function applyMigrations(client: Database.Database, pending: string[]): void {
  for (const name of pending) {
    const migration = readFileSync(resolve(process.cwd(), 'drizzle', name), 'utf8');
    if (name === '0015_expand_source_kinds.sql' || name === '0019_public_page_sources.sql' || name === '0033_expand_public_ats_source_kinds.sql' || name === '0045_expand_verified_ats_source_kinds.sql' || name === '0046_add_workday_source_kind.sql' || name === '0047_expand_workable_personio_source_kinds.sql' || name === '0050_careeronestop_government_jobs.sql' || name === '0054_jooble_source_kind.sql' || name === '0056_enterprise_ats_sharding_policy_expiry.sql' || name === '0090_auto_apply_custom_employer_pages.sql' || name === '0101_expand_browser_assistance_adapter_registry.sql') {
      client.pragma('foreign_keys = OFF');
      try {
        client.exec('BEGIN IMMEDIATE');
        try {
          client.exec(migration);
          client.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
          client.exec('COMMIT');
        } catch (error) {
          client.exec('ROLLBACK');
          throw error;
        }
      } finally {
        client.pragma('foreign_keys = ON');
      }
      const violations = client.pragma('foreign_key_check') as unknown[];
      if (violations.length > 0) throw new Error('Source migration left database foreign-key violations.');
    } else {
      client.transaction(() => {
        client.exec(migration);
        client.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
      })();
    }
  }
}

function preflightMigrations(client: Database.Database, pending: string[]): void {
  if (pending.length === 0) return;
  const hasWorkspaceTables = client.prepare(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations' LIMIT 1"
  ).get();
  if (!hasWorkspaceTables) return;
  assertDatabaseIntegrity(client, 'before migration');
  const backup = createPreMigrationBackup(client);
  if (!backup) throw new Error('Could not create a pre-migration backup. Database migrations were not started.');
  const dryRun = backup + '.dry-run-' + randomUUID();
  try {
    copyFileSync(backup, dryRun);
    try { chmodSync(dryRun, 0o600); } catch { /* POSIX permissions are unavailable on Windows. */ }
    const rehearsal = new Database(dryRun);
    try {
      rehearsal.pragma('foreign_keys = ON');
      rehearsal.pragma('busy_timeout = 5000');
      applyMigrations(rehearsal, pending);
      assertDatabaseIntegrity(rehearsal, 'during migration rehearsal');
    } finally {
      rehearsal.close();
      removeMigrationTemporaryFiles(dryRun);
    }
  } catch (error) {
    removeMigrationTemporaryFiles(dryRun);
    throw new Error('Migration rehearsal failed. The live database was left unchanged and a pre-migration backup was retained.', { cause: error });
  }
}

function runMigrations(client: Database.Database): void {
  client.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const migrations = ['0001_initial.sql', '0002_manual_job_url.sql', '0003_match_exclusions.sql', '0004_scheduled_worker.sql', '0005_source_health_history.sql', '0006_resume_documents.sql', '0007_resume_profile.sql', '0008_resume_tailorings.sql', '0009_cover_letters.sql', '0010_document_revisions.sql', '0011_ai_consent.sql', '0012_application_preparation.sql', '0013_application_browser_url.sql', '0014_custom_boards.sql', '0015_expand_source_kinds.sql', '0016_enhanced_search_preferences.sql', '0017_source_access_policies.sql', '0018_custom_feeds.sql', '0019_public_page_sources.sql', '0020_source_request_budgets.sql', '0021_connected_accounts.sql', '0022_credential_vault.sql', '0023_credential_provider_links.sql', '0024_application_automation.sql', '0025_user_controlled_application_submission.sql', '0026_browser_lifecycle.sql', '0027_expand_browser_assistance_providers.sql', '0028_application_materials.sql', '0029_application_submission_runs.sql', '0030_discovery_presets_notifications.sql', '0031_analytics_categories_plugins.sql', '0032_reclassify_builtin_categories.sql', '0033_expand_public_ats_source_kinds.sql', '0034_local_ai.sql', '0035_local_ai_context_default.sql', '0036_local_ai_low_memory_default.sql', '0037_requirement_matches.sql', '0038_work_arrangement_preference.sql', '0039_matching_preferences.sql', '0040_currency_rates.sql', '0041_job_search_fts.sql', '0042_preference_hardness.sql', '0043_recommendation_engine.sql', '0044_recommendation_platform.sql', '0045_expand_verified_ats_source_kinds.sql', '0046_add_workday_source_kind.sql', '0047_expand_workable_personio_source_kinds.sql', '0048_source_ingestion_funnel.sql', '0049_source_crawl_queue.sql', '0050_careeronestop_government_jobs.sql', '0051_job_description_hashes.sql', '0052_distributed_source_crawl_hosts.sql', '0053_source_http_cache.sql', '0054_jooble_source_kind.sql', '0055_source_http_host_limits.sql', '0056_enterprise_ats_sharding_policy_expiry.sql', '0057_resumable_source_page_crawls.sql', '0058_web_data_commons_employer_discoveries.sql', '0059_job_posting_availability_checks.sql', '0060_employer_board_verifications.sql', '0061_discovery_resolution_and_mailbox.sql', '0062_resumable_crawl_dedup.sql', '0063_source_discovery_fetch_funnel.sql', '0064_employer_discovery_verification.sql', '0065_distributed_cluster_coordination.sql', '0066_ai_consent_delivery_outcomes.sql', '0067_application_document_exports.sql', '0068_structured_resume_profile.sql', '0069_uploaded_resume_document_exports.sql', '0070_auto_tailor_applications.sql', '0071_labor_market_data.sql', '0072_progress_gamification.sql', '0073_plugin_runtime.sql', '0074_plugin_storage.sql', '0075_international_labor_market.sql', '0076_first_run_onboarding.sql', '0077_advanced_local_ai.sql', '0078_ai_task_permissions.sql', '0079_workspace_lock_preferences.sql', '0080_career_discovery.sql', '0081_match_scoring_signals.sql', '0082_source_access_defaults.sql', '0083_custom_feed_permissions.sql', '0084_application_permission_defaults.sql', '0085_application_board_permission_inheritance.sql', '0086_browser_extension_connections.sql', '0087_auto_apply_browser_settings.sql', '0088_auto_apply_reviewed_answers.sql', '0089_browser_session_visibility.sql', '0090_auto_apply_custom_employer_pages.sql', '0091_browser_debug_preference.sql', '0092_reusable_application_answers.sql', '0093_browser_session_leases.sql', '0094_application_pause_reason_codes.sql', '0095_submission_email_evidence.sql', '0096_mailbox_confirmation_scan_state.sql', '0097_application_form_checkpoints.sql', '0098_diagnostic_events.sql', '0099_application_submission_duplicate_override.sql', '0100_application_submission_snapshots.sql', '0101_expand_browser_assistance_adapter_registry.sql', '0102_application_resume_prewarms.sql', '0103_employer_application_mapping_config.sql', '0104_local_ai_retrieval_intelligence.sql', '0105_discovery_intelligence.sql', '0106_resume_preparation_intelligence.sql', '0107_application_workflow_ux.sql', '0108_application_outcome_snapshot.sql', '0109_architecture_query_indexes.sql', '0110_local_ai_runtime_sha256.sql', '0111_vault_kdf_metadata.sql', '0112_local_ai_custom_model_sha256.sql', '0113_federated_job_tombstones.sql'];
  const pending = migrations.filter((name) =>
    !client.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(name)
  );
  preflightMigrations(client, pending);
  applyMigrations(client, pending);
  assertDatabaseIntegrity(client, 'after migration');
  const backupDirectory = join(getDataDirectory(), 'migration-backups');
  if (existsSync(backupDirectory)) pruneMigrationBackups(backupDirectory);
}

function seedApplicationPlatforms(client: Database.Database): void {
  const upsert = client.prepare(
    'INSERT INTO application_platforms (id, display_name, category, platform_group) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET display_name = excluded.display_name, category = excluded.category, platform_group = excluded.platform_group'
  );
  client.transaction(() => {
    for (const platform of APPLICATION_PLATFORM_CATALOG) {
      upsert.run(platform.id, platform.label, platform.category, platform.group);
    }
  })();
}

export function getDatabase(): { sqlite: Database.Database; orm: MaxerDatabase } {
  if (sqlite && orm) return { sqlite, orm };
  process.umask(0o077);
  const directory = getDataDirectory();
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  try { chmodSync(directory, 0o700); } catch { /* POSIX permissions are unavailable on Windows. */ }
  const filePath = resolve(directory, 'maxer.sqlite');
  sqlite = new Database(filePath);
  try { chmodSync(filePath, 0o600); } catch { /* POSIX permissions are unavailable on Windows. */ }
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  sqlite.pragma('synchronous = NORMAL');
  runMigrations(sqlite);
  seedApplicationPlatforms(sqlite);
  sqlite.pragma('optimize');
  orm = drizzle(sqlite, { schema });
  return { sqlite, orm };
}
export function removeMigrationBackups(): void {
  const directory = join(getDataDirectory(), 'migration-backups');
  if (!existsSync(directory)) return;
  const info = lstatSync(directory);
  if (info.isSymbolicLink() || !info.isDirectory()) {
    throw new Error('Refusing to remove an unexpected migration backup path.');
  }
  rmSync(directory, { recursive: true, force: true });
}
