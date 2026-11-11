import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { chmodSync, mkdirSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { schema } from './schema.js';

export type MaxerDatabase = BetterSQLite3Database<typeof schema>;

let sqlite: Database.Database | undefined;
let orm: MaxerDatabase | undefined;

export function getDataDirectory(): string {
  const configured = process.env.MAXER_DATA_DIR?.trim();
  return configured ? resolve(configured) : resolve(homedir(), '.local', 'share', 'maxer');
}

function runMigrations(client: Database.Database): void {
  client.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)');
  const migrations = ['0001_initial.sql', '0002_manual_job_url.sql', '0003_match_exclusions.sql', '0004_scheduled_worker.sql', '0005_source_health_history.sql', '0006_resume_documents.sql', '0007_resume_profile.sql', '0008_resume_tailorings.sql', '0009_cover_letters.sql', '0010_document_revisions.sql', '0011_ai_consent.sql', '0012_application_preparation.sql', '0013_application_browser_url.sql', '0014_custom_boards.sql'];
  for (const name of migrations) {
    const applied = client.prepare('SELECT 1 FROM schema_migrations WHERE name = ?').get(name);
    if (applied) continue;
    const migration = readFileSync(resolve(process.cwd(), 'drizzle', name), 'utf8');
    client.transaction(() => {
      client.exec(migration);
      client.prepare('INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)').run(name, new Date().toISOString());
    })();
  }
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
  orm = drizzle(sqlite, { schema });
  return { sqlite, orm };
}
