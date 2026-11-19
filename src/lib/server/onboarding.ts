import { getDatabase } from './db/index.js';

export function isOnboardingComplete(): boolean {
  const row = getDatabase().sqlite.prepare(
    'SELECT onboarding_completed_at FROM preferences WHERE id = 1'
  ).get() as { onboarding_completed_at: string | null } | undefined;
  return Boolean(row?.onboarding_completed_at);
}

export function markOnboardingComplete(): void {
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  client.transaction(() => {
    client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
    client.prepare(
      'UPDATE preferences SET onboarding_completed_at = COALESCE(onboarding_completed_at, ?), updated_at = ? WHERE id = 1'
    ).run(now, now);
  })();
}
