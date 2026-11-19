import { getDatabase } from './db/index.js';

export const IDLE_TIMEOUT_OPTIONS = [0, 5, 10, 15, 30, 60, 120] as const;

function readTimeouts(): { session: number; vault: number } {
  const row = getDatabase().sqlite.prepare(
    'SELECT session_idle_timeout_minutes, vault_idle_timeout_minutes FROM preferences WHERE id = 1'
  ).get() as { session_idle_timeout_minutes: number; vault_idle_timeout_minutes: number } | undefined;
  const session = Number(row?.session_idle_timeout_minutes ?? 30);
  const vault = Number(row?.vault_idle_timeout_minutes ?? 5);
  return {
    session: IDLE_TIMEOUT_OPTIONS.includes(session as (typeof IDLE_TIMEOUT_OPTIONS)[number]) ? session : 30,
    vault: IDLE_TIMEOUT_OPTIONS.includes(vault as (typeof IDLE_TIMEOUT_OPTIONS)[number]) ? vault : 5
  };
}

export function getSessionIdleTimeoutMs(): number {
  return readTimeouts().session * 60_000;
}

export function getVaultIdleTimeoutMs(): number {
  return readTimeouts().vault * 60_000;
}
