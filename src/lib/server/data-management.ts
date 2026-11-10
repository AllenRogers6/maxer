import { getDatabase } from './db/index.js';

const EXPORT_TABLES = [
  'preferences',
  'source_configurations',
  'job_postings',
  'job_source_records',
  'job_matches',
  'job_dispositions',
  'applications',
  'application_status_events',
  'search_runs',
  'source_health_events',
  'audit_events',
  'scheduled_tasks',
  'worker_heartbeats'
] as const;

const DELETE_TABLES = [
  'worker_heartbeats',
  'scheduled_tasks',
  'application_status_events',
  'applications',
  'source_health_events',
  'job_dispositions',
  'job_matches',
  'job_source_records',
  'source_configurations',
  'job_postings',
  'search_runs',
  'audit_events',
  'sessions',
  'preferences',
  'login_attempts',
  'owners'
] as const;

export interface MaxerDataExport {
  format: 'maxer-data-export';
  version: 1;
  generatedAt: string;
  excludedTables: string[];
  data: Record<string, unknown[]>;
}

export function exportWorkspaceData(): MaxerDataExport {
  const { sqlite } = getDatabase();
  const data: Record<string, unknown[]> = {};
  for (const table of EXPORT_TABLES) {
    data[table] = sqlite.prepare('SELECT * FROM "' + table + '" ORDER BY rowid').all();
  }
  return {
    format: 'maxer-data-export',
    version: 1,
    generatedAt: new Date().toISOString(),
    excludedTables: ['owners', 'sessions', 'login_attempts', 'schema_migrations'],
    data
  };
}

export function deleteWorkspaceData(): { deletedCounts: Record<string, number>; storageCompacted: boolean } {
  const { sqlite } = getDatabase();
  sqlite.pragma('secure_delete = ON');
  const deletedCounts = sqlite.transaction(() => {
    const counts: Record<string, number> = {};
    for (const table of DELETE_TABLES) {
      counts[table] = sqlite.prepare('DELETE FROM "' + table + '"').run().changes;
    }
    return counts;
  }).immediate();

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

  return { deletedCounts, storageCompacted };
}
