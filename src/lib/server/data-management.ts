import { getDatabase, removeMigrationBackups } from './db/index.js';
import { lockVault } from './vault.js';
import { exportResumeFiles, removeAllResumeFiles } from './resumes.js';
import { removeAllInstalledPluginPackages } from './plugin-packages.js';
import { resetSourceAccessDefaults } from './source-access.js';
import { recordLocalJobDeletionTombstones, recordLocalSourceDeletionTombstones } from './federated-job-tombstones.js';

const EXPORT_TABLES = [
  'preferences',
  'career_assessments',
  'career_workspaces',
  'achievement_library',
  'coming_up_items',
  'networking_contacts',
  'networking_interactions',
  'career_learning_resources',
  'career_learning_recommendation_preferences',
  'workspace_personalization_profiles',
  'workspace_sync_imports',
  'workspace_sync_profile_deletions',

  'user_plugins',
  'user_plugin_storage',
  'search_presets',
  'search_activity',
  'notifications',
  'progress_events',
  'progress_achievements',
  'progress_goals',
  'progress_goal_completions',
  'source_configurations',
  'source_access_policies',
  'source_access_capabilities',
  'source_access_defaults',
  'custom_boards',
  'connected_accounts',
  'credential_provider_links',
  'browser_profiles',
  'application_adapters',
  'application_sessions',
  'notifications',
  'search_presets',
  'search_activity',
  'application_submission_runs',
  'application_submission_documents',
  'application_submission_email_evidence',
  'application_reply_proposals',
  'application_session_items',
  'application_answer_drafts',
  'custom_feeds',
  'custom_feed_health_events',
  'job_postings',
  'federated_job_sources',
  'federated_job_records',
  'job_source_records',
  'custom_feed_job_records',
  'job_matches',
  'job_dispositions',
  'job_decision_events',
  'applications',
  'application_document_exports',
  'application_status_events',
  'search_runs',
  'source_health_events',
  'audit_events',
  'scheduled_tasks',
  'worker_heartbeats',
  'resume_documents',
  'resume_builder_documents',
  'resume_builder_designs',
  'resume_profiles',
  'resume_profile_entries',
  'resume_tailoring_cache',
  'resume_evidence_snippets',
  'resume_tailorings',
  'cover_letters',
  'resume_tailoring_revisions',
  'cover_letter_revisions',
  'ai_consent_events'
] as const;

const DELETE_TABLES = [
  'application_reply_proposals',
  'networking_interactions',
  'networking_contacts',
  'calendar_feed_tokens',
  'progress_goal_completions',
  'progress_goals',
  'user_plugin_storage',
  'user_plugins',
  'progress_achievements',
  'progress_events',
  'notifications',
  'search_presets',
  'workspace_personalization_profiles',
  'workspace_sync_imports',
  'workspace_sync_profile_deletions',
  'search_activity',
  'application_submission_email_evidence',
  'application_submission_documents',
  'application_submission_runs',
  'application_session_items',
  'application_sessions',
  'application_answer_drafts',
  'application_answer_library',
  'application_adapters',
  'browser_profiles',
  'source_access_capabilities',
  'source_access_policies',
  'source_access_defaults',
  'credential_provider_links',
  'vault_credentials',
  'vault_config',
  'vault_unlock_attempts',
  'ai_consent_events',
  'career_assessments',
  'career_learning_recommendation_preferences',
  'career_learning_resources',
  'coming_up_items',
  'career_workspaces',
  'achievement_library',
  'worker_heartbeats',
  'scheduled_tasks',
  'application_document_exports',
  'application_status_events',
  'applications',
  'source_health_events',
  'job_decision_events',
  'job_dispositions',
  'job_matches',
  'federated_job_sources',
  'federated_job_records',
  'job_source_records',
  'custom_feed_health_events',
  'custom_feed_job_records',
  'custom_feeds',
  'source_configurations',
  'connected_accounts',
  'custom_boards',
  'cover_letter_revisions',
  'resume_evidence_snippets',
  'resume_tailoring_cache',
  'resume_tailoring_revisions',
  'resume_builder_documents',
  'resume_builder_designs',
  'cover_letters',
  'resume_tailorings',
  'job_postings',
  'search_runs',
  'audit_events',
  'sessions',
  'resume_profile_entries',
  'resume_profiles',
  'resume_documents',
  'preferences',
  'login_attempts',
  'owners'
] as const;

export interface MaxerDataExport {
  format: 'maxer-data-export';
  version: 38;
  generatedAt: string;
  excludedTables: string[];
  data: Record<string, unknown[]>;
  resumeFiles: ReturnType<typeof exportResumeFiles>;
}

export function exportWorkspaceData(): MaxerDataExport {
  const { sqlite } = getDatabase();
  const data: Record<string, unknown[]> = {};
  for (const table of EXPORT_TABLES) {
    data[table] = table === 'resume_documents'
      ? sqlite.prepare('SELECT id, original_filename, media_type, size_bytes, sha256, created_at FROM resume_documents ORDER BY rowid').all()
      : sqlite.prepare('SELECT * FROM "' + table + '" ORDER BY rowid').all();
  }
  return {
    format: 'maxer-data-export',
    version: 38,
    generatedAt: new Date().toISOString(),
    excludedTables: ['owners', 'sessions', 'login_attempts', 'vault_config', 'vault_credentials', 'vault_unlock_attempts', 'application_answer_library', 'calendar_feed_tokens', 'schema_migrations'],
    data,
    resumeFiles: exportResumeFiles()
  };
}

export async function deleteWorkspaceData(): Promise<{ deletedCounts: Record<string, number>; storageCompacted: boolean }> {
  await lockVault();
  const { sqlite } = getDatabase();
  removeAllInstalledPluginPackages();
  removeAllResumeFiles();
  sqlite.pragma('secure_delete = ON');
  const deletedCounts = sqlite.transaction(() => {
    const counts: Record<string, number> = {};
    recordLocalSourceDeletionTombstones();
    recordLocalJobDeletionTombstones();
    for (const table of DELETE_TABLES) {
      counts[table] = sqlite.prepare('DELETE FROM "' + table + '"').run().changes;
    }
    return counts;
  }).immediate();
  resetSourceAccessDefaults();

  let storageCompacted = false;
  try {
    const checkpoint = sqlite.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>;
    if (!checkpoint.some((result) => result.busy !== 0)) {
      sqlite.exec('VACUUM');
      storageCompacted = true;
    }
  } catch {
    storageCompacted = false;
  } finally {
    sqlite.pragma('secure_delete = OFF');
  }
  removeMigrationBackups();

  return { deletedCounts, storageCompacted };
}
