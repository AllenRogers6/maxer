import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { getDatabase } from './db/index.js';
import { deleteWorkspaceData } from './data-management.js';
import { purgeDocumentSourceSnapshots } from './document-retention.js';

const previousDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-document-retention-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => deleteWorkspaceData());

afterAll(() => {
  getDatabase().sqlite.close();
  if (previousDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = previousDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('document source-profile retention', () => {
  it('purges only snapshots older than the selected cutoff and preserves document revisions', () => {
    const client = getDatabase().sqlite;
    const now = new Date().toISOString();
    const old = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000).toISOString();
    const jobId = randomUUID();
    client.prepare(
      "INSERT INTO job_postings (id, canonical_key, title, employer_name, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, 'active', ?, ?)"
    ).run(jobId, 'retention-' + jobId, 'Support Associate', 'Example Co', now, now);
    client.prepare(
      "INSERT INTO resume_tailorings (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, '{}', '{}', '{}', 'draft', ?, ?)"
    ).run('old-resume', jobId, '{"fullName":"Candidate"}', old, old);
    client.prepare(
      "INSERT INTO resume_tailorings (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, '{}', '{}', '{}', 'draft', ?, ?)"
    ).run('recent-resume', jobId, '{"fullName":"Candidate"}', now, now);
    client.prepare(
      "INSERT INTO cover_letters (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, '{}', '{}', '{}', 'draft', ?, ?)"
    ).run('old-cover', jobId, '{"fullName":"Candidate"}', old, old);

    client.prepare(
      'INSERT INTO resume_tailoring_revisions (id, resume_tailoring_id, version, status, content_json, created_at) VALUES (?, ?, 1, ?, ?, ?)'
    ).run('old-resume-v1', 'old-resume', 'draft', '{}', old);

    const result = purgeDocumentSourceSnapshots(90);
    expect(result.resumeSnapshotsPurged).toBe(1);
    expect(result.coverLetterSnapshotsPurged).toBe(1);
    expect((client.prepare('SELECT source_profile_json FROM resume_tailorings WHERE id = ?').get('old-resume') as { source_profile_json: string }).source_profile_json).toBe('{}');
    expect((client.prepare('SELECT source_profile_json FROM resume_tailorings WHERE id = ?').get('recent-resume') as { source_profile_json: string }).source_profile_json).toBe('{"fullName":"Candidate"}');
    expect((client.prepare('SELECT COUNT(*) AS count FROM resume_tailoring_revisions WHERE resume_tailoring_id = ?').get('old-resume') as { count: number }).count).toBe(1);
  });
});
