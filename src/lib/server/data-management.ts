import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { getDataDirectory, getDatabase, removeMigrationBackups } from './db/index.js';
import { lockVault } from './vault.js';
import { exportResumeFiles } from './resumes.js';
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

const WORKSPACE_DELETION_PREFIX = '.maxer-workspace-delete-';
const WORKSPACE_DIRECTORY_NAMES = ['plugins', 'resumes'] as const;

type WorkspaceDirectoryName = typeof WORKSPACE_DIRECTORY_NAMES[number];

interface StagedWorkspaceDirectories {
  id: string;
  root: string;
  dataDirectory: string;
}

function pathExists(path: string): boolean {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

function isWorkspaceDirectoryName(name: unknown): name is WorkspaceDirectoryName {
  return typeof name === 'string' && WORKSPACE_DIRECTORY_NAMES.some((allowed) => allowed === name);
}

function readDeletionIntent(root: string, id: string): WorkspaceDirectoryName[] {
  const intentPath = join(root, 'intent.json');
  const info = lstatSync(intentPath);
  if (!info.isFile() || info.isSymbolicLink()) {
    throw new Error('A workspace deletion journal is invalid; its contents were preserved at ' + root + '.');
  }
  const intent = JSON.parse(readFileSync(intentPath, 'utf8')) as {
    version?: unknown;
    id?: unknown;
    directories?: unknown;
  };
  if (intent.version !== 1 || intent.id !== id || !Array.isArray(intent.directories)) {
    throw new Error('A workspace deletion journal is invalid; its contents were preserved at ' + root + '.');
  }

  const directories = intent.directories.filter(isWorkspaceDirectoryName);
  if (
    directories.length !== WORKSPACE_DIRECTORY_NAMES.length ||
    directories.length !== intent.directories.length ||
    !WORKSPACE_DIRECTORY_NAMES.every((name) => directories.includes(name)) ||
    new Set(directories).size !== directories.length
  ) {
    throw new Error('A workspace deletion journal is invalid; its contents were preserved at ' + root + '.');
  }
  return directories;
}

function restoreStagedWorkspaceDirectories(staged: StagedWorkspaceDirectories): void {
  const directoryNames = readDeletionIntent(staged.root, staged.id);
  for (const name of directoryNames.toReversed()) {
    const stagedPath = join(staged.root, name);
    if (!pathExists(stagedPath)) continue;
    const stagedInfo = lstatSync(stagedPath);
    if (!stagedInfo.isDirectory() || stagedInfo.isSymbolicLink()) {
      throw new Error('Refusing to restore an unexpected staged workspace directory: ' + name + '.');
    }
    const originalPath = join(staged.dataDirectory, name);
    if (pathExists(originalPath)) {
      throw new Error('Refusing to overwrite existing workspace storage while recovering ' + name + '.');
    }
    renameSync(stagedPath, originalPath);
  }
  rmSync(staged.root, { recursive: true, force: true });
}

function stageWorkspaceDirectories(): StagedWorkspaceDirectories {
  const id = randomUUID();
  const dataDirectory = getDataDirectory();
  const root = join(dataDirectory, WORKSPACE_DELETION_PREFIX + id);
  mkdirSync(root, { mode: 0o700 });
  const staged = { id, root, dataDirectory };

  try {
    writeFileSync(
      join(root, 'intent.json'),
      JSON.stringify({ version: 1, id, directories: WORKSPACE_DIRECTORY_NAMES }),
      { flag: 'wx', mode: 0o600 }
    );
    for (const name of WORKSPACE_DIRECTORY_NAMES) {
      const originalPath = join(dataDirectory, name);
      if (!pathExists(originalPath)) continue;
      const info = lstatSync(originalPath);
      if (!info.isDirectory() || info.isSymbolicLink()) {
        throw new Error('Refusing to stage an unexpected workspace storage path: ' + name + '.');
      }
      renameSync(originalPath, join(root, name));
    }
    return staged;
  } catch (error) {
    try {
      restoreStagedWorkspaceDirectories(staged);
    } catch (recoveryError) {
      // AggregateError takes ErrorOptions as its third argument; this rule assumes Error's second argument.
      // oxlint-disable-next-line eslint(preserve-caught-error)
      throw new AggregateError(
        [error, recoveryError],
        'Workspace storage could not be staged or restored. The staged files were preserved at ' + root + '.',
        { cause: error }
      );
    }
    throw error;
  }
}

/**
 * Reconcile filesystem staging with the durable SQLite commit marker. Stages
 * without a committed database intent are restored; committed stages are
 * deleted. A stage missing after cleanup is safe to forget.
 */
export function recoverPendingWorkspaceDeletion(): void {
  const { sqlite } = getDatabase();
  const pending = new Set(
    (sqlite.prepare('SELECT id FROM workspace_deletion_intents').all() as Array<{ id: string }>)
      .map((row) => row.id)
  );
  const dataDirectory = getDataDirectory();
  let entries;
  try {
    entries = readdirSync(dataDirectory, { withFileTypes: true });
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return;
    throw error;
  }

  const recovered = new Set<string>();
  for (const entry of entries) {
    if (!entry.name.startsWith(WORKSPACE_DELETION_PREFIX)) continue;
    const id = entry.name.slice(WORKSPACE_DELETION_PREFIX.length);
    if (!/^[0-9a-f-]{36}$/i.test(id)) {
      throw new Error('Refusing to inspect an invalid workspace deletion journal name.');
    }
    const root = join(dataDirectory, entry.name);
    const rootInfo = lstatSync(root);
    if (!entry.isDirectory() || !rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
      throw new Error('Refusing to inspect an unexpected workspace deletion journal path.');
    }

    if (!pathExists(join(root, 'intent.json'))) {
      if (pending.has(id)) {
        // The transaction committed. The journal file may already have been
        // removed by an interrupted recursive cleanup, so the DB marker wins.
        rmSync(root, { recursive: true, force: true });
        sqlite.prepare('DELETE FROM workspace_deletion_intents WHERE id = ?').run(id);
        recovered.add(id);
        continue;
      }
      if (readdirSync(root).length !== 0) {
        throw new Error('A workspace deletion journal is incomplete; its contents were preserved at ' + root + '.');
      }
      rmSync(root, { recursive: true, force: true });
      continue;
    }
    readDeletionIntent(root, id);
    if (pending.has(id)) {
      rmSync(root, { recursive: true, force: true });
      sqlite.prepare('DELETE FROM workspace_deletion_intents WHERE id = ?').run(id);
    } else {
      restoreStagedWorkspaceDirectories({ id, root, dataDirectory });
    }
    recovered.add(id);
  }

  // A crash after staged files were removed but before the journal row was
  // cleared leaves only this harmless database record.
  for (const id of pending) {
    if (!recovered.has(id)) {
      sqlite.prepare('DELETE FROM workspace_deletion_intents WHERE id = ?').run(id);
    }
  }
}

export function exportWorkspaceData(): MaxerDataExport {
  const { sqlite } = getDatabase();
  const snapshot = sqlite.transaction(() => {
    const data: Record<string, unknown[]> = {};
    for (const table of EXPORT_TABLES) {
      data[table] = table === 'resume_documents'
        ? sqlite.prepare('SELECT id, original_filename, media_type, size_bytes, sha256, created_at FROM resume_documents ORDER BY rowid').all()
        : sqlite.prepare('SELECT * FROM "' + table + '" ORDER BY rowid').all();
    }
    return {
      data,
      // exportResumeFiles uses the same SQLite connection, so document rows
      // and bytes are collected while this read snapshot remains active.
      resumeFiles: exportResumeFiles()
    };
  })();

  return {
    format: 'maxer-data-export',
    version: 38,
    generatedAt: new Date().toISOString(),
    excludedTables: ['owners', 'sessions', 'login_attempts', 'vault_config', 'vault_credentials', 'vault_unlock_attempts', 'application_answer_library', 'calendar_feed_tokens', 'schema_migrations', 'workspace_deletion_intents'],
    ...snapshot
  };
}

export async function deleteWorkspaceData(): Promise<{
  deletedCounts: Record<string, number>;
  storageCompacted: boolean;
  cleanupPending: boolean;
}> {
  await lockVault();
  const { sqlite } = getDatabase();
  recoverPendingWorkspaceDeletion();
  const staged = stageWorkspaceDirectories();

  let deletedCounts: Record<string, number>;
  sqlite.pragma('secure_delete = ON');
  try {
    deletedCounts = sqlite.transaction(() => {
      const counts: Record<string, number> = {};
      recordLocalSourceDeletionTombstones();
      recordLocalJobDeletionTombstones();
      for (const table of DELETE_TABLES) {
        counts[table] = sqlite.prepare('DELETE FROM "' + table + '"').run().changes;
      }
      resetSourceAccessDefaults();
      sqlite.prepare(
        'INSERT INTO workspace_deletion_intents (id, created_at) VALUES (?, ?)'
      ).run(staged.id, new Date().toISOString());
      return counts;
    }).immediate();
  } catch (error) {
    try {
      restoreStagedWorkspaceDirectories(staged);
    } catch (recoveryError) {
      // AggregateError takes ErrorOptions as its third argument; this rule assumes Error's second argument.
      // oxlint-disable-next-line eslint(preserve-caught-error)
      throw new AggregateError(
        [error, recoveryError],
        'Workspace deletion failed. Original files remain staged at ' + staged.root + ' for startup recovery.',
        { cause: error }
      );
    }
    throw error;
  } finally {
    sqlite.pragma('secure_delete = OFF');
  }

  let cleanupPending = false;
  try {
    rmSync(staged.root, { recursive: true, force: true });
    sqlite.prepare('DELETE FROM workspace_deletion_intents WHERE id = ?').run(staged.id);
  } catch {
    // The committed SQLite intent lets the next server start finish cleanup.
    cleanupPending = true;
  }

  let storageCompacted = false;
  try {
    const checkpoint = sqlite.pragma('wal_checkpoint(TRUNCATE)') as Array<{ busy: number }>;
    if (!checkpoint.some((result) => result.busy !== 0)) {
      sqlite.exec('VACUUM');
      storageCompacted = true;
    }
  } catch {
    storageCompacted = false;
  }
  removeMigrationBackups();

  return { deletedCounts, storageCompacted, cleanupPending };
}
