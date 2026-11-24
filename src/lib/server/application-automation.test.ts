import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import type { ApplicationCapability } from './application-automation.js';
import {
  APPLICATION_CAPABILITIES,
  DEFAULT_APPLICATION_PERMISSION_DEFAULTS,
  getApplicationCapabilityStatus,
  getApplicationPermissionDefaults,
  createApplicationSession,
  claimNextApplicationSessionItem,
  pauseApplicationSessionItemForInput,
  setApplicationSessionState,
  listApplicationAdapters,
  saveApplicationAdapter,
  saveApplicationPermissionDefaults,
  stableApplicationAnswerQuestionKey,
  saveApplicationAnswerDraft,
  listApplicationAnswerDrafts
} from './application-automation.js';
import { createVault, lockVault } from './vault.js';
import { APPLICATION_ADAPTER_IDS, DEFAULT_APPLICATION_ADAPTER_CAPABILITIES, resolveEmployerApplicationLandingUrl } from '../application-adapters.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-application-adapters-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterEach(() => {
  const client = getDatabase().sqlite;
  client.exec('DELETE FROM applications; DELETE FROM job_postings; DELETE FROM application_adapters; DELETE FROM connected_accounts; DELETE FROM audit_events;');
  const timestamp = new Date().toISOString();
  client.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(timestamp, timestamp);
  client.prepare('UPDATE preferences SET application_permission_defaults_json = ? WHERE id = 1')
    .run(JSON.stringify(DEFAULT_APPLICATION_PERMISSION_DEFAULTS));
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('resumable application queue attempts', () => {
  it('stores reviewed employer answers encrypted for reuse across applications', async () => {
    const timestamp = new Date().toISOString();
    const client = getDatabase().sqlite;
    client.prepare('INSERT INTO job_postings (id, canonical_key, title, employer_name, manual_url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('answer-library-job', 'answer-library-job', 'Software Engineer', 'Answer Employer', 'https://boards.greenhouse.io/example/jobs/123', 'active', timestamp, timestamp);
    client.prepare('INSERT INTO applications (id, job_posting_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('answer-library-application', 'answer-library-job', 'saved', timestamp, timestamp);

    const reusableKey = 'question-1234567890abcdefabcd';
    expect(stableApplicationAnswerQuestionKey(reusableKey + '-1')).toBe(reusableKey);
    const recoveryKey = await createVault('test-vault-password-123');
    expect(recoveryKey).toBeTruthy();
    try {
      saveApplicationAnswerDraft('answer-library-application', reusableKey + '-1', 'Yes', true);
      saveApplicationAnswerDraft('answer-library-application', reusableKey + '-2', 'Unreviewed change', false);
      const profileKey = 'question-aaaaaaaaaaaaaaaaaaaa';
      saveApplicationAnswerDraft(
        'answer-library-application',
        'question-bbbbbbbbbbbbbbbbbbbb-1',
        'Authorized to work in the United States',
        true,
        true,
        profileKey
      );

      const otherApplicationDrafts = listApplicationAnswerDrafts('another-application-id');
      expect(otherApplicationDrafts.find((draft) => draft.questionKey === reusableKey)).toMatchObject({
        answer: 'Yes', reusable: true, scope: 'shared'
      });
      expect(otherApplicationDrafts.find((draft) => draft.questionKey === profileKey)).toMatchObject({
        answer: 'Authorized to work in the United States', reusable: true, scope: 'shared'
      });
      expect(listApplicationAnswerDrafts('answer-library-application').find((draft) => draft.questionKey === reusableKey + '-1'))
        .toMatchObject({ answer: 'Yes', reusable: true });
    } finally {
      await lockVault();
      client.exec('DELETE FROM application_answer_library; DELETE FROM application_answer_drafts; DELETE FROM vault_config; DELETE FROM vault_unlock_attempts;');
    }
  });

  it('keeps employer-specific reviewed answers inside the current application', async () => {
    const timestamp = new Date().toISOString();
    const client = getDatabase().sqlite;
    client.prepare('INSERT INTO job_postings (id, canonical_key, title, employer_name, manual_url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('scoped-answer-job', 'scoped-answer-job', 'Engineer', 'Example Corp', 'https://example.com/jobs/1', 'active', timestamp, timestamp);
    client.prepare('INSERT INTO applications (id, job_posting_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('scoped-answer-application', 'scoped-answer-job', 'saved', timestamp, timestamp);
    const questionKey = 'question-fedcba0987654321fedc';

    const recoveryKey = await createVault('test-vault-password-123');
    expect(recoveryKey).toBeTruthy();
    try {
      saveApplicationAnswerDraft('scoped-answer-application', questionKey, 'Yes', true, false);

      expect(listApplicationAnswerDrafts('scoped-answer-application')).toMatchObject([
        { questionKey, answer: 'Yes', reusable: false, scope: 'application' }
      ]);
      expect(listApplicationAnswerDrafts('another-application-id')).toEqual([]);
    } finally {
      await lockVault();
      client.exec('DELETE FROM application_answer_library; DELETE FROM application_answer_drafts; DELETE FROM vault_config; DELETE FROM vault_unlock_attempts;');
    }
  });

  it('resolves Stripe career listings to the same Greenhouse host used by browser assistance', () => {
    const url = resolveEmployerApplicationLandingUrl('https://stripe.com/careers/listing/writer-content-marketing/8265686');
    expect(url).toBe('https://job-boards.greenhouse.io/embed/job_app?for=stripe&token=8265686');
  });

  it('uses the Greenhouse employer host for Stripe applications and queued permissions', () => {
    const timestamp = new Date().toISOString();
    const client = getDatabase().sqlite;
    client.prepare('INSERT INTO job_postings (id, canonical_key, title, employer_name, manual_url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('stripe-host-job', 'stripe-host-job', 'Writer, Content Marketing', 'Stripe', 'https://stripe.com/careers/listing/writer-content-marketing/8265686', 'active', timestamp, timestamp);
    client.prepare('INSERT INTO applications (id, job_posting_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('stripe-host-application', 'stripe-host-job', 'saved', timestamp, timestamp);

    expect(getApplicationCapabilityStatus('stripe-host-application', 'open')).toMatchObject({
      host: 'job-boards.greenhouse.io',
      platformId: 'greenhouse',
      permissionStatus: 'declared'
    });
    expect(listApplicationAdapters()).toHaveLength(0);
    const session = createApplicationSession({ applicationIds: ['stripe-host-application'], mode: 'prepare' });
    const adapter = listApplicationAdapters().find((item) => item.employerName === 'Stripe');
    expect(adapter).toMatchObject({ platformId: 'greenhouse', host: 'job-boards.greenhouse.io' });
    const item = claimNextApplicationSessionItem(session.id);
    expect(item).toMatchObject({ host: 'job-boards.greenhouse.io', adapterId: adapter?.id });
  });

  it('does not count input pauses and resumptions as retry attempts', () => {
    const timestamp = new Date().toISOString();
    const client = getDatabase().sqlite;
    client.prepare('INSERT INTO job_postings (id, canonical_key, title, employer_name, manual_url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('resumable-attempt-job', 'resumable-attempt-job', 'Software Engineer', 'Resumable Employer', 'https://boards.greenhouse.io/resumable/jobs/123', 'active', timestamp, timestamp);
    client.prepare('INSERT INTO applications (id, job_posting_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('resumable-attempt-application', 'resumable-attempt-job', 'saved', timestamp, timestamp);

    client.prepare('INSERT INTO connected_accounts (id, platform_id, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('resumable-recovery-account', 'greenhouse', 'Recovery account', timestamp, timestamp);
    const session = createApplicationSession({
      applicationIds: ['resumable-attempt-application'],
      mode: 'prepare',
      accountByApplication: { 'resumable-attempt-application': 'resumable-recovery-account' }
    });
    let item = claimNextApplicationSessionItem(session.id);
    expect(item?.attempts).toBe(1);
    if (!item) throw new Error('Expected the application queue item to be claimed.');

    for (let batch = 0; batch < 12; batch += 1) {
      pauseApplicationSessionItemForInput(item.id, 'Continue the next supported batch.');
      expect(client.prepare('SELECT pause_reason_code AS code FROM application_sessions WHERE id = ?').get(session.id))
        .toEqual({ code: 'user_input_required' });
      setApplicationSessionState(session.id, 'resume');
      expect(client.prepare('SELECT pause_reason_code AS code FROM application_sessions WHERE id = ?').get(session.id))
        .toEqual({ code: null });
      item = claimNextApplicationSessionItem(session.id, false);
      expect(item?.attempts).toBe(1);
      if (!item) throw new Error('Expected the paused application queue item to resume.');
    }

    expect(client.prepare('SELECT attempts FROM application_session_items WHERE id = ?').get(item.id))
      .toMatchObject({ attempts: 1 });

    client.prepare("UPDATE application_session_items SET status = 'paused', last_error = 'Browser interrupted: previous browser stopped' WHERE id = ?").run(item.id);
    client.prepare("UPDATE application_sessions SET status = 'paused', pause_reason = 'Browser interrupted: previous browser stopped', pause_reason_code = 'browser_interrupted' WHERE id = ?").run(session.id);
    client.prepare('INSERT INTO browser_assistance_sessions (id, application_id, account_id, provider, state, headless, started_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('01234567-89ab-cdef-0123-456789abcdef', 'resumable-attempt-application', null, 'greenhouse', 'running', 0, timestamp, timestamp);
    expect(() => setApplicationSessionState(session.id, 'resume')).not.toThrow();

    client.prepare('UPDATE application_session_items SET attempts = 10, status = \'paused\' WHERE id = ?').run(item.id);
    client.prepare('UPDATE application_sessions SET status = \'paused\' WHERE id = ?').run(session.id);
    setApplicationSessionState(session.id, 'resume');
    expect(() => claimNextApplicationSessionItem(session.id)).toThrow('The retry limit has been reached.');
  });
});

describe('employer application permission registry', () => {
  it('keeps unreviewed capabilities non-approved by default', () => {
    const adapter = saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'boards.greenhouse.io',
      capabilities: ['open', 'autofill'],
      inheritPermissionDefaults: false,
      permissionConfirmed: false
    });
    expect(adapter.permissionStatus).toBe('declared');
    expect(adapter.inheritsPermissionDefaults).toBe(false);
    expect(adapter.allowedCapabilities).toEqual(['open', 'autofill']);
    expect(adapter.allowedCapabilities).not.toContain('submit');
    expect(listApplicationAdapters()).toHaveLength(1);
  });

  it('accepts employer-specific hosts across all six ATS adapters', () => {
    const hosts = [
      ['greenhouse', 'job-boards.eu.greenhouse.io'],
      ['lever', 'jobs.eu.lever.co'],
      ['ashby', 'jobs.ashbyhq.com'],
      ['workday', 'nvidia.wd5.myworkdayjobs.com'],
      ['icims', 'careers-example.icims.com'],
      ['smartrecruiters', 'jobs.smartrecruiters.com']
    ] as const;
    expect(APPLICATION_ADAPTER_IDS).toContain('custom');
    for (const [platformId, host] of hosts) {
      expect(saveApplicationAdapter({
        platformId, employerName: 'Example Employer', host,
        capabilities: ['open'], permissionConfirmed: false
      }).platformId).toBe(platformId);
    }
    expect(saveApplicationAdapter({
      platformId: 'custom', employerName: 'Custom Employer', host: 'careers.acme.com',
      capabilities: ['open'], permissionConfirmed: false
    }).platformId).toBe('custom');
  });

  it('rejects a host outside the selected platform', () => {
    expect(() => saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'jobs.lever.co',
      capabilities: ['open'],
      permissionConfirmed: false
    })).toThrow('host does not match');
  });

  it('approves submission only with explicit permission evidence for the exact employer host', () => {
    const adapter = saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'boards.greenhouse.io',
      capabilities: ['open', 'submit'],
      inheritPermissionDefaults: false,
      permissionConfirmed: true,
      evidenceUrl: 'https://example.com/terms',
      permissionNotes: 'Employer documentation permits application form submission.'
    });
    expect(adapter.permissionStatus).toBe('approved');
    expect(adapter.host).toBe('boards.greenhouse.io');
    expect(adapter.allowedCapabilities).toContain('submit');
  });

  it('updates an existing permission record without changing its identity', () => {
    const created = saveApplicationAdapter({
      platformId: 'greenhouse', employerName: 'Editable Employer', host: 'boards.greenhouse.io',
      capabilities: ['open'], permissionConfirmed: false
    });
    expect(created.inheritsPermissionDefaults).toBe(true);
    const updated = saveApplicationAdapter({
      id: created.id, platformId: 'greenhouse', employerName: 'Editable Employer', host: 'boards.greenhouse.io',
      evidenceUrl: 'https://example.com/terms', permissionNotes: 'Written employer authorization.',
      capabilities: ['open', 'autofill'], inheritPermissionDefaults: false, permissionConfirmed: true, maxDailySubmissions: 8, maxConcurrency: 2
    });
    expect(updated).toMatchObject({ id: created.id, permissionStatus: 'approved', allowedCapabilities: ['open', 'autofill'], inheritsPermissionDefaults: false, maxDailySubmissions: 8, maxConcurrency: 2 });
    expect(listApplicationAdapters()).toHaveLength(1);
    expect(() => saveApplicationAdapter({
      id: created.id, platformId: 'greenhouse', employerName: 'Other Employer', host: 'boards.greenhouse.io',
      evidenceUrl: 'https://example.com/terms', permissionNotes: 'Written employer authorization.',
      capabilities: ['open'], permissionConfirmed: true
    })).toThrow('cannot be moved');
  });

  it('updates inherited boards and preserves board-specific overrides when defaults change', () => {
    const inherited = saveApplicationAdapter({
      platformId: 'greenhouse', employerName: 'Inherited Board', host: 'boards.greenhouse.io',
      capabilities: ['open'], permissionConfirmed: false
    });
    const overridden = saveApplicationAdapter({
      platformId: 'lever', employerName: 'Overridden Board', host: 'jobs.lever.co',
      capabilities: ['screening'], inheritPermissionDefaults: false, permissionConfirmed: false
    });
    expect(inherited.inheritsPermissionDefaults).toBe(true);
    expect(getApplicationPermissionDefaults()).toEqual(DEFAULT_APPLICATION_PERMISSION_DEFAULTS);
    const saved = saveApplicationPermissionDefaults(['open', 'attach_documents', 'submit']);
    expect(saved).toEqual(['open', 'attach_documents', 'submit']);
    expect(getApplicationPermissionDefaults()).toEqual(['open', 'attach_documents', 'submit']);
    expect(listApplicationAdapters().find((item) => item.id === inherited.id)).toMatchObject({
      permissionStatus: 'declared', inheritsPermissionDefaults: true,
      allowedCapabilities: ['open', 'attach_documents', 'submit']
    });
    expect(listApplicationAdapters().find((item) => item.id === overridden.id)).toMatchObject({
      permissionStatus: 'declared', inheritsPermissionDefaults: false,
      allowedCapabilities: ['screening']
    });
    expect(() => saveApplicationPermissionDefaults(['open', 'open'] as ApplicationCapability[])).toThrow(/unique/i);
    expect(() => saveApplicationPermissionDefaults(['unsupported'] as unknown as ApplicationCapability[])).toThrow(/supported/i);
  });

  it('uses workspace grants for an exact employer record without fabricating employer approval', () => {
    const timestamp = new Date().toISOString();
    const client = getDatabase().sqlite;
    client.prepare('INSERT INTO job_postings (id, canonical_key, title, employer_name, manual_url, status, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run('global-grant-job', 'global-grant-job', 'Software Engineer', 'Global Grant Employer', 'https://boards.greenhouse.io/example/jobs/123', 'active', timestamp, timestamp);
    client.prepare('INSERT INTO applications (id, job_posting_id, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('global-grant-application', 'global-grant-job', 'saved', timestamp, timestamp);
    expect(listApplicationAdapters()).toHaveLength(0);
    expect(getApplicationCapabilityStatus('global-grant-application', 'open')).toMatchObject({
      allowed: true,
      permissionStatus: 'declared',
      allowedCapabilities: ['open', 'autofill', 'screening'],
      host: 'boards.greenhouse.io'
    });
    expect(listApplicationAdapters()).toHaveLength(0);
    const session = createApplicationSession({ applicationIds: ['global-grant-application'], mode: 'prepare' });
    expect(session.items).toHaveLength(1);
    const autoCreated = listApplicationAdapters()[0];
    if (!autoCreated) throw new Error('Expected session creation to initialize the employer board.');
    expect(autoCreated).toMatchObject({
      platformId: 'greenhouse', employerName: 'Global Grant Employer', host: 'boards.greenhouse.io',
      permissionStatus: 'declared', inheritsPermissionDefaults: true,
      allowedCapabilities: ['open', 'autofill', 'screening']
    });
    expect(getApplicationCapabilityStatus('global-grant-application', 'submit').allowed).toBe(false);
    saveApplicationPermissionDefaults(['open', 'submit']);
    expect(getApplicationCapabilityStatus('global-grant-application', 'submit')).toMatchObject({
      allowed: true,
      permissionStatus: 'declared'
    });
    saveApplicationPermissionDefaults(['autofill']);
    expect(getApplicationCapabilityStatus('global-grant-application', 'open').allowed).toBe(false);
    const overridden = saveApplicationAdapter({
      id: autoCreated.id, platformId: 'greenhouse', employerName: 'Global Grant Employer', host: 'boards.greenhouse.io',
      capabilities: ['open', 'submit'], inheritPermissionDefaults: false, permissionConfirmed: false
    });
    expect(overridden.allowedCapabilities).toEqual(['open', 'submit']);
    expect(getApplicationCapabilityStatus('global-grant-application', 'submit').allowed).toBe(true);
    saveApplicationPermissionDefaults(['screening']);
    expect(getApplicationCapabilityStatus('global-grant-application', 'submit').allowed).toBe(true);
    expect(getApplicationCapabilityStatus('global-grant-application', 'open').allowed).toBe(true);
  });

  it('keeps automatic submission disabled in the default capability set', () => {
    expect(DEFAULT_APPLICATION_ADAPTER_CAPABILITIES).toEqual(['open', 'autofill', 'screening']);
    expect(DEFAULT_APPLICATION_ADAPTER_CAPABILITIES).not.toContain('submit');
  });

  it('exposes submission only as a separately permissioned capability', () => {
    expect(APPLICATION_CAPABILITIES).toEqual(['open', 'autofill', 'attach_documents', 'screening', 'submit']);
    expect(() => saveApplicationAdapter({
      platformId: 'greenhouse',
      employerName: 'Example Employer',
      host: 'boards.greenhouse.io',
      capabilities: ['upload'] as never,
      permissionConfirmed: true,
      evidenceUrl: 'https://example.com/terms',
      permissionNotes: 'Not allowed'
    })).toThrow('Unsupported application capability');
  });
});
