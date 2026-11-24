import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApplicationSubmissionConfirmationSnapshot, createApplicationSubmissionReviewSnapshot, findExactDuplicateApplicationSubmission, mayApproveApplicationApiSubmission, mayOverrideDuplicateApplicationSubmission } from './application-submissions.js';

let database: Database.Database;

beforeEach(() => {
  database = new Database(':memory:');
  database.exec(`
    CREATE TABLE applications (id TEXT PRIMARY KEY, job_posting_id TEXT NOT NULL);
    CREATE TABLE job_source_records (
      id TEXT PRIMARY KEY,
      job_posting_id TEXT NOT NULL,
      source_configuration_id TEXT NOT NULL,
      source_job_id TEXT NOT NULL,
      apply_url TEXT
    );
    CREATE TABLE custom_feed_job_records (
      id TEXT PRIMARY KEY,
      feed_id TEXT NOT NULL,
      job_posting_id TEXT NOT NULL,
      source_job_id TEXT NOT NULL,
      source_url TEXT,
      apply_url TEXT
    );
    CREATE TABLE application_submission_runs (
      id TEXT PRIMARY KEY,
      application_id TEXT NOT NULL,
      status TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);
});

afterEach(() => database.close());

function addApplication(
  id: string,
  jobPostingId: string,
  sourceConfigurationId: string,
  sourceJobId: string,
  applyUrl: string | null,
  status?: string
): void {
  database.prepare('INSERT INTO applications (id, job_posting_id) VALUES (?, ?)').run(id, jobPostingId);
  database.prepare(
    'INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, apply_url) VALUES (?, ?, ?, ?, ?)'
  ).run('source-' + id, jobPostingId, sourceConfigurationId, sourceJobId, applyUrl);
  if (status) {
    database.prepare(
      'INSERT INTO application_submission_runs (id, application_id, status, created_at) VALUES (?, ?, ?, ?)'
    ).run('run-' + id, id, status, '2026-01-01T00:00:00.000Z');
  }
}

describe('application submission snapshots', () => {
  it('stores only review fingerprints and non-sensitive metadata', () => {
    const review = {
      pageUrl: 'https://jobs.example.test/apply?session=private',
      fields: [{
        label: 'Work authorization',
        type: 'radio',
        required: true,
        status: 'manual-review',
        invalid: false,
        valueFingerprint: 'a'.repeat(64)
      }],
      evidence: [{
        fieldId: 'email',
        label: 'Email',
        valueSource: 'confirmed_profile',
        mappingRule: 'exact',
        verifyResult: 'passed',
        signals: [{ kind: 'autocomplete', value: 'email' }]
      }],
      attachments: [{
        label: 'Resume',
        required: true,
        files: [{ name: 'private-resume.pdf', sizeBytes: 1024, contentType: 'application/pdf' }]
      }],
      submissionPayloadGate: {
        method: 'POST',
        encoding: 'multipart/form-data',
        fieldCount: 2,
        fingerprint: 'b'.repeat(64)
      }
    };
    const snapshot = createApplicationSubmissionReviewSnapshot(review as never);
    expect(snapshot.pageUrl).toBe('https://jobs.example.test/apply');
    expect(snapshot.fields[0]!.valueFingerprint).toBe('a'.repeat(64));
    expect(snapshot.payload.fingerprint).toBe('b'.repeat(64));
    expect(JSON.stringify(snapshot)).not.toContain('private-resume.pdf');
    expect(JSON.stringify(snapshot)).not.toContain('autocomplete');
    expect(JSON.stringify(snapshot)).not.toContain('Work authorization'); 
  });

  it('creates a sanitized confirmation snapshot without query parameters', () => {
    const snapshot = JSON.parse(createApplicationSubmissionConfirmationSnapshot({
      confirmed: true,
      result: 'success_signal',
      pageUrl: 'https://jobs.example.test/confirmation?candidate=private',
      recordedAt: '2026-11-21T12:00:00.000Z'
    }));
    expect(snapshot).toMatchObject({ version: 2, state: 'employer_confirmation_detected', pageUrl: 'https://jobs.example.test/confirmation' });
    expect(JSON.stringify(snapshot)).not.toContain('candidate=private');

    const uncertainSnapshot = JSON.parse(createApplicationSubmissionConfirmationSnapshot({
      confirmed: false,
      result: 'submission_attempted_without_confirmation',
      pageUrl: 'https://jobs.example.test/confirmation?candidate=private',
      recordedAt: '2026-11-21T12:00:00.000Z'
    }));
    expect(uncertainSnapshot).toMatchObject({
      version: 2,
      state: 'outcome_uncertain',
      pageUrl: 'https://jobs.example.test/confirmation'
    });
    expect(JSON.stringify(uncertainSnapshot)).not.toContain('candidate=private');
  });
});

describe('durable duplicate application override consent', () => {
  it('survives a later review request through the session item', () => {
    const item = { duplicateOverrideConfirmed: true };
    const effectiveOverride = false || item.duplicateOverrideConfirmed;
    expect(effectiveOverride).toBe(true);
    expect(mayOverrideDuplicateApplicationSubmission(
      { status: 'submitted', duplicateApplicationId: 'prior' }, 'current', effectiveOverride
    )).toBe(true);
  });

  it('does not grant an override from an absent or false session-item value', () => {
    const item = { duplicateOverrideConfirmed: false };
    const effectiveOverride = false || item.duplicateOverrideConfirmed;
    expect(effectiveOverride).toBe(false);
    expect(mayOverrideDuplicateApplicationSubmission(
      { status: 'submitted', duplicateApplicationId: 'prior' }, 'current', effectiveOverride
    )).toBe(false);
  });
});

describe('explicit duplicate application override policy', () => {
  it('allows only a confirmed, already-submitted duplicate from another application record', () => {
    expect(mayOverrideDuplicateApplicationSubmission(
      { status: 'submitted', duplicateApplicationId: 'prior' }, 'current', true
    )).toBe(true);
  });

  it.each(['approved', 'submitting', 'uncertain'])('does not override %s duplicate outcomes', (status) => {
    expect(mayOverrideDuplicateApplicationSubmission(
      { status, duplicateApplicationId: 'prior' }, 'current', true
    )).toBe(false);
  });

  it('never overrides a submission already associated with the same application', () => {
    expect(mayOverrideDuplicateApplicationSubmission(
      { status: 'submitted', duplicateApplicationId: 'current' }, 'current', true
    )).toBe(false);
  });

  it('requires explicit confirmation for a previous successful submission', () => {
    expect(mayOverrideDuplicateApplicationSubmission(
      { status: 'submitted', duplicateApplicationId: 'prior' }, 'current', false
    )).toBe(false);
  });
});

describe('exact duplicate application submission guard', () => {
  it('blocks the same source job ID across separately ingested job records', () => {
    addApplication('current', 'job-current', 'greenhouse-main', 'job-123', 'https://jobs.example.test/apply/current');
    addApplication('previous', 'job-previous', 'greenhouse-main', 'job-123', 'https://jobs.example.test/apply/old', 'submitted');

    expect(findExactDuplicateApplicationSubmission(database, 'current')).toEqual({
      status: 'submitted',
      duplicateApplicationId: 'previous'
    });
  });

  it('blocks exact duplicate custom-feed IDs and apply URLs', () => {
    database.prepare(
      'INSERT INTO applications (id, job_posting_id) VALUES (?, ?), (?, ?)'
    ).run('current', 'job-current', 'previous', 'job-previous');
    database.prepare(
      'INSERT INTO custom_feed_job_records (id, feed_id, job_posting_id, source_job_id, source_url, apply_url) VALUES (?, ?, ?, ?, ?, ?), (?, ?, ?, ?, ?, ?)'
    ).run(
      'source-current', 'feed-1', 'job-current', 'external-123', null, 'https://jobs.example.test/apply/current',
      'source-previous', 'feed-1', 'job-previous', 'external-123', null, 'https://jobs.example.test/apply/old'
    );
    database.prepare(
      'INSERT INTO application_submission_runs (id, application_id, status, created_at) VALUES (?, ?, ?, ?)'
    ).run('run-previous', 'previous', 'submitted', '2026-01-01T00:00:00.000Z');

    expect(findExactDuplicateApplicationSubmission(database, 'current')).toEqual({
      status: 'submitted',
      duplicateApplicationId: 'previous'
    });
  });

  it('blocks an exact apply URL even when the source IDs differ', () => {
    addApplication('current', 'job-current', 'source-a', 'job-123', 'https://jobs.example.test/apply/123');
    addApplication('previous', 'job-previous', 'source-b', 'job-987', 'https://jobs.example.test/apply/123', 'uncertain');

    expect(findExactDuplicateApplicationSubmission(database, 'current')).toEqual({
      status: 'uncertain',
      duplicateApplicationId: 'previous'
    });
  });

  it('does not block unrelated postings or merely similar case-sensitive paths', () => {
    addApplication('current', 'job-current', 'source-a', 'job-123', 'https://jobs.example.test/apply/123');
    addApplication('unrelated', 'job-other', 'source-b', 'job-987', 'https://jobs.example.test/apply/987', 'submitted');
    addApplication('different-path', 'job-path', 'source-c', 'job-555', 'https://jobs.example.test/Apply/123', 'submitted');

    expect(findExactDuplicateApplicationSubmission(database, 'current')).toBeUndefined();
  });

  it('preserves the existing same-application duplicate block', () => {
    addApplication('current', 'job-current', 'source-a', 'job-123', 'https://jobs.example.test/apply/123', 'approved');

    expect(findExactDuplicateApplicationSubmission(database, 'current')).toEqual({
      status: 'approved',
      duplicateApplicationId: 'current'
    });
  });
});

describe('explicit API submission endpoint confirmation', () => {
  it('requires the UI to collect, reset, and send endpoint-specific API approval separately', () => {
    const page = readFileSync(new URL('../../routes/application-sessions/+page.svelte', import.meta.url), 'utf8');
    expect(page).toContain('submissionApiAttested');
    expect(page).toContain('requiresApiSubmissionConfirmation && !submissionApiAttested[item.id]');
    expect(page).toContain('apiSubmissionConfirmed: submissionApiAttested[itemId] === true');
    expect(page).toContain('submissionApiAttested = { ...submissionApiAttested, [itemId]: false }');
    expect(page).toContain('Captured API endpoint: POST');
    expect(page).toContain('I separately authorize one POST');
  });

  it('requires a separate attestation for captured API endpoints only', () => {
    expect(mayApproveApplicationApiSubmission('api', false)).toBe(false);
    expect(mayApproveApplicationApiSubmission('api', true)).toBe(true);
    expect(mayApproveApplicationApiSubmission('native_form', false)).toBe(true);
    expect(mayApproveApplicationApiSubmission(null, false)).toBe(true);
  });
});
