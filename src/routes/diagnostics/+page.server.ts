import { existsSync, statfsSync } from 'node:fs';
import { redirect } from '@sveltejs/kit';
import { getDataDirectory, getDatabase } from '#lib/server/db/index.js';
import { getLocalAiRuntimePath } from '#lib/server/local-ai.js';
import { getDiagnosticSummary, listDiagnosticEvents } from '#lib/server/diagnostics.js';
import { getSearchSchedule } from '#lib/server/scheduler.js';
import type { PageServerLoad } from './$types.js';

type HealthState = 'healthy' | 'warning' | 'inactive' | 'unknown';

function loadHealth() {
  const health = {
    database: { state: 'unknown' as HealthState, detail: 'Integrity check has not completed.' },
    worker: { state: 'unknown' as HealthState, detail: 'Worker heartbeat is unavailable.' },
    sources: { state: 'unknown' as HealthState, detail: 'Source health is unavailable.', enabled: 0, total: 0, failing: 0, lastSuccessAt: null as string | null },
    localAi: { state: 'unknown' as HealthState, detail: 'Local AI runtime status is unavailable.' },
    browser: { state: 'inactive' as HealthState, detail: 'Browser runtime starts on demand; readiness is verified when a session opens.', activeSessions: 0, profiles: 0 },
    backups: { state: 'inactive' as HealthState, detail: 'Backups are user-triggered and saved to an external destination. Maxer does not inventory those files.' },
    disk: { state: 'unknown' as HealthState, detail: 'Free disk space is unavailable.', availableBytes: null as number | null }
  };

  let sqlite: ReturnType<typeof getDatabase>['sqlite'] | null = null;
  try {
    sqlite = getDatabase().sqlite;
    const integrity = sqlite.pragma('quick_check(1)', { simple: true });
    health.database = integrity === 'ok'
      ? { state: 'healthy', detail: 'SQLite quick_check passed.' }
      : { state: 'warning', detail: 'SQLite quick_check reported a problem. Preserve a backup before attempting recovery.' };
  } catch {
    health.database = { state: 'warning', detail: 'The database could not be checked. Review the latest database diagnostics.' };
  }

  if (sqlite) {
    try {
      const schedule = getSearchSchedule();
      health.worker = schedule.workerActive
        ? { state: 'healthy', detail: schedule.enabled ? 'Heartbeat received; scheduled search is enabled.' : 'Heartbeat received; scheduled search is disabled.' }
        : schedule.enabled
          ? { state: 'warning', detail: 'Scheduled search is enabled, but no worker heartbeat has arrived in the last 90 seconds.' }
          : { state: 'inactive', detail: 'No recent worker heartbeat. Scheduled search is currently disabled.' };
    } catch {
      health.worker = { state: 'unknown', detail: 'The background worker heartbeat could not be read.' };
    }

    try {
      const row = sqlite.prepare(`
        SELECT COUNT(*) AS total,
          SUM(CASE WHEN enabled = 1 THEN 1 ELSE 0 END) AS enabled,
          SUM(CASE WHEN last_error_at IS NOT NULL AND (last_success_at IS NULL OR last_error_at > last_success_at) THEN 1 ELSE 0 END) AS failing,
          MAX(last_success_at) AS lastSuccessAt
        FROM source_configurations
      `).get() as { total: number; enabled: number | null; failing: number | null; lastSuccessAt: string | null };
      health.sources = {
        state: (row.failing ?? 0) > 0
          ? 'warning'
          : (row.enabled ?? 0) === 0
            ? 'inactive'
            : row.lastSuccessAt
              ? 'healthy'
              : 'unknown',
        detail: row.total === 0
          ? 'No job sources are configured.'
          : (row.enabled ?? 0) === 0
            ? 'No configured job sources are enabled.'
            : (row.failing ?? 0) > 0
              ? 'One or more sources have a failure newer than their last successful retrieval.'
              : row.lastSuccessAt
                ? 'No unresolved source failures are recorded. This is historical status, not a live connectivity probe.'
                : 'No successful source retrieval has been recorded yet.',
        enabled: row.enabled ?? 0,
        total: row.total,
        failing: row.failing ?? 0,
        lastSuccessAt: row.lastSuccessAt
      };
    } catch {
      health.sources = { ...health.sources, state: 'unknown', detail: 'Source configuration health could not be read.' };
    }

    try {
      const sessions = sqlite.prepare(
        "SELECT COUNT(*) AS active FROM application_sessions WHERE status = 'running'"
      ).get() as { active: number };
      const profiles = sqlite.prepare('SELECT COUNT(*) AS total FROM browser_profiles').get() as { total: number };
      health.browser = {
        state: sessions.active > 0 ? 'healthy' : 'inactive',
        detail: sessions.active > 0
          ? 'An application session is currently running. Browser process health is confirmed per session.'
          : 'No application session is running. Browser processes are created on demand and are not kept alive.',
        activeSessions: sessions.active,
        profiles: profiles.total
      };
    } catch {
      health.browser = { ...health.browser, state: 'unknown', detail: 'Browser session activity could not be read.' };
    }
  }

  try {
    const runtimePath = getLocalAiRuntimePath();
    health.localAi = runtimePath
      ? existsSync(runtimePath)
        ? { state: 'healthy', detail: 'Configured Local AI runtime file is present. This does not run an inference health check.' }
        : { state: 'warning', detail: 'A Local AI runtime path is configured, but the file is missing.' }
      : { state: 'inactive', detail: 'No Local AI runtime is configured for this environment.' };
  } catch {
    health.localAi = { state: 'unknown', detail: 'Local AI runtime availability could not be checked.' };
  }

  try {
    const disk = statfsSync(getDataDirectory());
    const availableBytes = disk.bavail * disk.bsize;
    health.disk = {
      state: availableBytes < 256 * 1024 * 1024 ? 'warning' : 'healthy',
      detail: availableBytes < 256 * 1024 * 1024
        ? 'Less than 256 MB is free on the Maxer data volume.'
        : 'Free space is measured on the volume containing the Maxer data directory.',
      availableBytes
    };
  } catch {
    health.disk = { state: 'unknown', detail: 'Free space for the Maxer data volume could not be measured.', availableBytes: null };
  }

  return health;
}

export const load: PageServerLoad = ({ locals }) => {
  if (!locals.ownerId) throw redirect(303, '/');
  return {
    events: listDiagnosticEvents({ limit: 200 }),
    summary: getDiagnosticSummary(),
    health: loadHealth()
  };
};
