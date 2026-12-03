import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOwner, ownerExists } from './auth.js';
import { getDatabase } from './db/index.js';
import { clusterSourceKey } from './cluster.js';
import { addManualJob, addSource, createApplication, updateApplication } from './jobs.js';
import { deleteWorkspaceData, exportWorkspaceData, recoverPendingWorkspaceDeletion } from './data-management.js';
import { saveResumeDocument } from './resumes.js';
import { addCustomBoard } from './custom-boards.js';
import { addCustomFeed, recordCustomFeedCheck } from './custom-feeds.js';
import { addConnectedAccount } from './connected-accounts.js';
import { createVault, encryptVaultArtifact, saveVaultCredential } from './vault.js';
import { saveCredentialProviderLink } from './credential-providers.js';
import { createApplicationSession } from './application-automation.js';
import { syncStructuredResumeProfile } from './structured-resume.js';
import { createWorkspacePersonalizationProfile, deleteWorkspacePersonalizationProfile } from './workspace-personalization.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalClusterNodeId = process.env.MAXER_CLUSTER_NODE_ID;
let testDirectory: string | undefined;

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-data-management-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  process.env.MAXER_CLUSTER_NODE_ID = 'data-management-test-node';
  getDatabase();
});

afterEach(async () => await deleteWorkspaceData());

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalClusterNodeId === undefined) delete process.env.MAXER_CLUSTER_NODE_ID;
  else process.env.MAXER_CLUSTER_NODE_ID = originalClusterNodeId;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

function seedWorkspace(): void {
  const client = getDatabase().sqlite;
  const now = new Date().toISOString();
  client.prepare('INSERT INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run('not-exported', now);
  client.prepare(
    'INSERT INTO achievement_library (id, owner_id, title, category, context, action, result, status, created_at, updated_at) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'export-achievement-record', 'Reduced order-processing delays', 'work',
    'During a busy seasonal period.', 'Reviewed the handoff process and updated the team checklist.',
    'Reduced avoidable handoff mistakes.', 'reviewed', now, now
  );
  client.prepare('INSERT INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
  client.prepare('INSERT INTO career_assessments (id, answers_json, interest_profile_json, matches_json, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('export-career-assessment', JSON.stringify({ ratings: { r1: 5, i1: 4 } }), JSON.stringify({ R: 5, I: 4, A: 2, S: 2, E: 2, C: 3 }), JSON.stringify([{ soc: '15-1252', title: 'Software Developers', matchScore: 82 }]), now);
  client.prepare('INSERT INTO career_workspaces (owner_id, occupation_code, completed_task_ids_json, task_ratings_json, notes, saved_at, updated_at) VALUES (1, ?, ?, ?, ?, ?, ?)')
    .run('15-1252.00', JSON.stringify(['requirements']), JSON.stringify({ 'Design software solutions': 'appealing' }), 'Compare apprenticeship routes.', now, now);
  client.prepare('INSERT INTO coming_up_items (id, owner_id, kind, title, description, scheduled_at, created_at, updated_at) VALUES (?, 1, ?, ?, ?, ?, ?, ?)')
    .run('export-coming-up-item', 'personal_event', 'Call career counselor', 'Prepare questions about local training options.', new Date(Date.now() + 86400000).toISOString(), now, now);
  client.prepare(`INSERT INTO networking_contacts
    (id, owner_id, full_name, company, role, relationship_type, status, notes, created_at, updated_at)
    VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run('export-networking-contact', 'Taylor Jordan', 'Example Systems', 'Recruiter', 'recruiter', 'connected', 'Met at a career event.', now, now);
  client.prepare(`INSERT INTO networking_interactions
    (id, owner_id, contact_id, kind, summary, occurred_at, created_at)
    VALUES (?, 1, ?, ?, ?, ?, ?)`)
    .run('export-networking-interaction', 'export-networking-contact', 'meeting', 'Discussed support openings.', now, now);
  client.prepare('INSERT INTO calendar_feed_tokens (id, owner_id, token_hash, created_at) VALUES (?, 1, ?, ?)')
    .run('export-calendar-token', 'a'.repeat(64), now);
  client.prepare('INSERT INTO career_learning_resources (id, owner_id, occupation_code, title, url, category, notes, created_at, updated_at, access) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('export-learning-resource', '15-1252.00', 'TypeScript Handbook', 'https://www.typescriptlang.org/docs/', 'reference', 'Saved for portfolio learning.', now, now, 'free');
  client.prepare('INSERT INTO career_learning_recommendation_preferences (owner_id, occupation_code, resource_url, hidden_at) VALUES (1, ?, ?, ?)')
    .run('15-1252.00', 'https://learn.example.test/hidden-course', now);
  const source = addSource({ kind: 'greenhouse', displayName: 'Export Test Board', identifier: 'export-test-board' });
  addCustomBoard({ displayName: 'Custom export board', url: 'https://careers.custom-export.com/jobs' });
  const account = addConnectedAccount({ platformId: 'greenhouse', displayName: 'Primary Greenhouse', loginIdentifier: 'candidate@example.com', status: 'connected' });
  saveCredentialProviderLink({
    accountId: account.id,
    provider: 'bitwarden',
    itemRef: 'provider-login-reference',
    itemTitle: 'Primary employer login',
    itemUrl: 'https://boards.greenhouse.io'
  });
  const feed = addCustomFeed({
    displayName: 'Custom export feed',
    feedUrl: 'https://feeds.custom-export.com/jobs.json',
    feedFormat: 'json',
    permissionBasis: 'terms_of_service',
    termsUrl: 'https://feeds.custom-export.com/terms',
    accessConfirmed: true
  });
  recordCustomFeedCheck(feed.id, {
    checkedAt: now,
    durationMs: 85,
    jobCount: 4,
    detectedFormat: 'json',
    error: null
  });
  saveResumeDocument('export-resume.pdf', 'application/pdf', Buffer.from('%PDF-1.7\\n1 0 obj\\n<<>>\\nendobj\\n%%EOF\\n'));
  const confirmedProfile = {
    fullName: 'Jordan Taylor', email: 'jordan@example.com', phone: '612-555-0100', location: 'Minneapolis, MN',
    summary: 'Customer support professional.',
    skills: 'Customer service\nMicrosoft Excel',
    experience: 'Retail Associate - Northstar Market\n2023 - Present\n• Assisted customers and processed transactions.',
    education: 'High School Diploma - Northstar High School',
    certifications: 'CPR and First Aid',
    projects: '', volunteerExperience: '', awards: '', languages: ''
  };
  client.prepare('INSERT INTO resume_profiles (id, source_resume_id, profile_json, confirmed_at) VALUES (1, NULL, ?, ?)')
    .run(JSON.stringify(confirmedProfile), now);
  syncStructuredResumeProfile(client, confirmedProfile, null);
  client.prepare(
    'INSERT INTO resume_builder_documents (id, title, content_json, sections_json, template, design_json, source_kind, source_id, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'export-resume-builder-document', 'Jordan Taylor — General Resume',
    JSON.stringify({ fullName: 'Jordan Taylor', summary: 'Customer support professional.' }),
    JSON.stringify([{ id: 'summary', title: 'Professional Summary', visible: true }]),
    'modern', JSON.stringify({ accentColor: '#0A6164' }), 'profile', null, 1, now, now
  );
  client.prepare(
    'INSERT INTO resume_builder_designs (id, name, description, template, design_json, version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(
    'export-resume-builder-design', 'Saved export design', 'Icon demo', 'modern',
    JSON.stringify({ accentColor: '#0A6164', sectionIcons: { experience: 'work' } }), 1, now, now
  );
  const job = addManualJob({
    title: 'Export Test Associate',
    employerName: 'Export Test Employer',
    locationText: 'Minneapolis, MN',
    url: 'https://example.com/jobs/export-test'
  });
  client.prepare('INSERT INTO job_decision_events (id, job_posting_id, decision, reason, created_at) VALUES (?, ?, ?, ?, ?)')
    .run('export-job-decision', job.id, 'interested', 'Strong fit for the role.', now);
  client.prepare('INSERT INTO job_source_records (id, job_posting_id, source_configuration_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('export-source-record', job.id, source.id, 'export-source-job', 'https://example.com/jobs/export-test', 'https://example.com/apply', now);
  client.prepare('INSERT INTO custom_feed_job_records (id, feed_id, job_posting_id, source_job_id, source_url, apply_url, retrieved_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('export-custom-feed-record', feed.id, job.id, 'feed-export-job', 'https://example.com/feed-job', 'https://example.com/feed-apply', now);
  const application = createApplication(job.id);
  updateApplication(application.id, { notes: 'Private application note.' });
  const applicationSession = createApplicationSession({ applicationIds: [application.id], mode: 'prepare' });
  const applicationItem = applicationSession.items[0]!;
  client.prepare('INSERT INTO application_submission_runs (id, application_id, session_id, session_item_id, approval_hash, status, manual_review_confirmed_at, approved_at, completed_at, result_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('export-submission-run', application.id, applicationSession.id, applicationItem.id, 'a'.repeat(64), 'submitted', now, now, now, JSON.stringify({ method: 'manual', result: 'User-confirmed submission' }), now, now);
  client.prepare('INSERT INTO resume_tailorings (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('export-resume-tailoring', job.id, '{}', JSON.stringify({ title: 'Export Test Associate', employerName: 'Export Test Employer' }), '{}', '{}', 'confirmed', now, now);
  client.prepare('INSERT INTO resume_tailoring_revisions (id, resume_tailoring_id, version, status, content_json, change_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)')
    .run('export-resume-tailoring-v1', 'export-resume-tailoring', 'confirmed', '{}', 'Initial export version', now);
  client.prepare('INSERT INTO cover_letters (id, job_posting_id, source_profile_json, job_snapshot_json, content_json, analysis_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('export-cover-letter', job.id, '{}', JSON.stringify({ title: 'Export Test Associate', employerName: 'Export Test Employer' }), '{}', '{}', 'confirmed', now, now);
  client.prepare('INSERT INTO cover_letter_revisions (id, cover_letter_id, version, status, content_json, change_note, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)')
    .run('export-cover-letter-v1', 'export-cover-letter', 'confirmed', '{}', 'Initial export version', now);
  client.prepare('INSERT INTO resume_tailoring_cache (profile_hash, posting_hash, template, content_json, analysis_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run('a'.repeat(64), 'b'.repeat(64), 'ats:standard', '{}', '{}', now);
  client.prepare('INSERT INTO resume_evidence_snippets (id, source_entry_id, source_entry_locator, source_entry_hash, source_text_snapshot, snippet_text, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('export-evidence-snippet', 'c'.repeat(64), 'experience|experience_bullet|group|1', 'c'.repeat(64), '• Assisted customers.', 'Assisted customers', now, now, now);
  client.prepare('INSERT INTO application_document_exports (id, application_id, document_type, document_id, document_version, format, file_sha256, byte_length, exported_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('export-application-document', application.id, 'resume_tailoring', 'export-resume-tailoring', 1, 'pdf', 'b'.repeat(64), 2048, now);
  client.prepare('INSERT INTO application_submission_documents (id, submission_run_id, application_id, document_export_id, document_type, document_id, document_version, format, filename, field_label, content_type, byte_length, file_sha256, required, evidence_source, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('export-submission-document', 'export-submission-run', application.id, 'export-application-document', 'resume_tailoring', 'export-resume-tailoring', 1, 'pdf', 'resume.pdf', 'Resume', 'application/pdf', 2048, 'b'.repeat(64), 1, 'maxer_upload_verified', now);
  client.prepare('INSERT INTO sessions (token_hash, owner_id, created_at, expires_at, last_seen_at) VALUES (?, 1, ?, ?, ?)')
    .run('private-session-hash', now, new Date(Date.now() + 3600000).toISOString(), now);
  client.prepare('INSERT INTO search_runs (id, status, started_at, completed_at, source_count, result_count, error_count) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run('export-search-run', 'completed', now, now, 1, 1, 0);
  client.prepare("INSERT INTO audit_events (id, event_type, entity_type, entity_id, created_at) VALUES (?, ?, ?, ?, ?)")
    .run('export-audit-event', 'job_added', 'job', job.id, now);
  client.prepare("INSERT INTO scheduled_tasks (id, task_type, enabled, interval_minutes, created_at, updated_at) VALUES (?, 'search', 1, 1440, ?, ?)")
    .run('scheduled-search', now, now);
  client.prepare('INSERT INTO worker_heartbeats (worker_id, started_at, heartbeat_at) VALUES (?, ?, ?)')
    .run('export-worker', now, now);
  client.prepare(`INSERT INTO source_health_events (source_configuration_id, search_run_id, status, started_at, completed_at, duration_ms, jobs_returned) VALUES (?, ?, 'success', ?, ?, ?, ?)`)
    .run(source.id, 'export-search-run', now, now, 125, 1);
}

describe('workspace data management', () => {
  it('exports workspace records without authentication or vault secrets', async () => {
    seedWorkspace();
    const client = getDatabase().sqlite;
    const applicationRow = getDatabase().sqlite.prepare('SELECT id FROM applications LIMIT 1').get() as { id: string };
    getDatabase().sqlite.prepare('UPDATE applications SET interview_preparation_json = ?, offer_evaluation_json = ? WHERE id = ?')
      .run(
        JSON.stringify({ rounds: [{ name: 'Hiring manager', scheduledAt: '2026-12-01T16:00:00.000Z' }], notes: 'Private interview notes.' }),
        JSON.stringify({ basePayAmount: 52000, basePayCurrency: 'USD', basePayPeriod: 'year', decision: 'negotiating' }),
        applicationRow.id
      );
    await createVault('data export test master password');
    const account = getDatabase().sqlite.prepare('SELECT id FROM connected_accounts LIMIT 1').get() as { id: string };
    saveVaultCredential(account.id, 'Do-not-export-this-password');
    const reusableQuestionKey = 'question-' + 'd'.repeat(20);
    const reusableAnswer = 'Do-not-export-this-reusable-answer-as-plaintext';
    const reusableAnswerBytes = Buffer.from(reusableAnswer, 'utf8');
    let reusableAnswerCiphertext: string;
    try {
      reusableAnswerCiphertext = encryptVaultArtifact('reusable-application-answer-v1:' + reusableQuestionKey, reusableAnswerBytes);
    } finally { reusableAnswerBytes.fill(0); }
    const timestamp = new Date().toISOString();
    getDatabase().sqlite.prepare(
      'INSERT INTO application_answer_library (question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(reusableQuestionKey, reusableAnswerCiphertext, timestamp, timestamp, timestamp);
    createWorkspacePersonalizationProfile({ name: 'Local support roles', description: 'Saved search strategy.' });
    const deletedProfile = createWorkspacePersonalizationProfile({ name: 'Deleted sync profile' });
    expect(deleteWorkspacePersonalizationProfile(deletedProfile.id)).toBe(true);

    const skillEntry = client.prepare(
      "SELECT id FROM resume_profile_entries WHERE section = 'skills' AND entry_type = 'skill' AND value = ?"
    ).get('Microsoft Excel') as { id: string };
    const evidenceEntry = client.prepare(
      "SELECT id FROM resume_profile_entries WHERE entry_type = 'experience_bullet' LIMIT 1"
    ).get() as { id: string };
    client.prepare(
      'INSERT INTO resume_profile_skill_assessments (skill_entry_id, proficiency_level, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(skillEntry.id, 'proficient', timestamp, timestamp, timestamp);
    client.prepare(
      'INSERT INTO resume_profile_skill_evidence (id, skill_entry_id, evidence_entry_id, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('export-skill-evidence-link', skillEntry.id, evidenceEntry.id, timestamp, timestamp, timestamp);

    const result = exportWorkspaceData();

    expect(result).toMatchObject({ format: 'maxer-data-export', version: 39 });
    expect(Number.isNaN(Date.parse(result.generatedAt))).toBe(false);
    expect(result.data.preferences).toHaveLength(1);
    expect(result.data.career_assessments).toHaveLength(1);
    expect(JSON.stringify(result.data.career_assessments)).toContain('export-career-assessment');
    expect(result.data.career_workspaces).toHaveLength(1);
    expect(result.data.achievement_library).toHaveLength(1);
    expect(result.data.achievement_library![0]).toMatchObject({
      id: 'export-achievement-record',
      title: 'Reduced order-processing delays',
      status: 'reviewed'
    });
    expect(result.data.networking_contacts).toHaveLength(1);
    expect(result.data.networking_contacts![0]).toMatchObject({
      id: 'export-networking-contact',
      full_name: 'Taylor Jordan',
      relationship_type: 'recruiter'
    });
    expect(result.data.networking_interactions).toHaveLength(1);
    expect(result.data.networking_interactions![0]).toMatchObject({
      id: 'export-networking-interaction',
      contact_id: 'export-networking-contact',
      kind: 'meeting'
    });
    expect(result.data.calendar_feed_tokens).toBeUndefined();
    expect(result.data.coming_up_items).toHaveLength(1);
    expect(result.data.coming_up_items![0]).toMatchObject({ id: 'export-coming-up-item', kind: 'personal_event', title: 'Call career counselor' });
    expect(result.data.job_decision_events).toHaveLength(1);
    expect(result.data.job_decision_events![0]).toMatchObject({ id: 'export-job-decision', decision: 'interested', reason: 'Strong fit for the role.' });
    expect((result.data.career_workspaces as Array<{ task_ratings_json: string }>)[0]!.task_ratings_json).toContain('appealing');
    expect(result.data.career_learning_resources).toHaveLength(1);
    expect(result.data.career_learning_resources![0]).toMatchObject({
      id: 'export-learning-resource', occupation_code: '15-1252.00', access: 'free',
      notes: 'Saved for portfolio learning.'
    });
    expect(result.data.career_learning_recommendation_preferences).toHaveLength(1);
    expect(result.data.career_learning_recommendation_preferences![0]).toMatchObject({
      occupation_code: '15-1252.00', resource_url: 'https://learn.example.test/hidden-course'
    });
    expect(result.data.user_plugins).toHaveLength(0);
    expect(result.data.user_plugin_storage).toHaveLength(0);
    expect(result.data.search_presets).toHaveLength(0);
    expect(result.data.workspace_personalization_profiles).toHaveLength(1);
    expect(result.data.workspace_sync_imports).toHaveLength(0);
    expect(result.data.workspace_sync_profile_deletions).toHaveLength(1);
    expect(result.data.workspace_sync_profile_deletions![0]).toMatchObject({ profile_id: deletedProfile.id });
    expect(result.data.search_activity).toHaveLength(0);
    expect(result.data.notifications).toHaveLength(2);
    expect(result.data.progress_events).toHaveLength(4);
    expect(result.data.progress_achievements).toHaveLength(2);
    expect(result.data.progress_goals).toHaveLength(9);
    expect(result.data.progress_goal_completions).toHaveLength(0);
    expect((result.data.notifications as Array<{ title: string }>).map(item => item.title)).toEqual(expect.arrayContaining([
      'Achievement unlocked: First Find',
      'Achievement unlocked: Getting Serious'
    ]));
    expect(result.data.custom_boards).toHaveLength(1);
    expect(result.data.connected_accounts).toHaveLength(1);
    expect(result.data.credential_provider_links).toHaveLength(1);
    expect(JSON.stringify(result.data.credential_provider_links)).not.toContain('password');
    expect(result.data.custom_feeds).toHaveLength(1);
    expect(result.data.custom_feed_health_events).toHaveLength(1);
    expect(result.data.custom_feed_health_events![0]).toMatchObject({ status: 'success', duration_ms: 85, job_count: 4, detected_format: 'json' });
    expect(result.data.custom_feed_job_records).toHaveLength(1);
    expect(result.data.source_configurations).toHaveLength(3);
    expect(result.data.source_access_policies).toHaveLength(3);
    expect(result.data.source_access_capabilities).toHaveLength(12);
    expect(result.data.source_access_defaults).toHaveLength(4);
    expect(result.data.job_postings).toHaveLength(1);
    expect(result.data.applications).toHaveLength(1);
    expect((result.data.applications as Array<{ interview_preparation_json: string }>)[0]!.interview_preparation_json).toContain('Private interview notes.');
    expect((result.data.applications as Array<{ offer_evaluation_json: string }>)[0]!.offer_evaluation_json).toContain('"basePayAmount":52000');
    expect(result.data.application_status_events).toHaveLength(1);
    const documentExports = result.data.application_document_exports ?? [];
    expect(documentExports).toHaveLength(1);
    expect(documentExports[0]).toMatchObject({ document_type: 'resume_tailoring', document_id: 'export-resume-tailoring', document_version: 1, format: 'pdf', file_sha256: 'b'.repeat(64), byte_length: 2048 });
    expect(result.data.application_submission_runs).toHaveLength(1);
    expect(result.data.application_submission_documents).toHaveLength(1);
    expect(result.data.application_submission_documents![0]).toMatchObject({
      submission_run_id: 'export-submission-run', document_export_id: 'export-application-document',
      document_type: 'resume_tailoring', file_sha256: 'b'.repeat(64), evidence_source: 'maxer_upload_verified'
    });
    expect(result.data.application_submission_email_evidence).toHaveLength(0);
    expect(result.data.application_reply_proposals).toHaveLength(0);
    expect(result.data.job_source_records).toHaveLength(1);
    expect(result.data.source_health_events).toHaveLength(1);
    expect(result.data.resume_documents).toHaveLength(1);
    const savedBuilderDocuments = result.data.resume_builder_documents ?? [];
    expect(savedBuilderDocuments).toHaveLength(1);
    expect(savedBuilderDocuments[0]).toMatchObject({ id: 'export-resume-builder-document', title: 'Jordan Taylor — General Resume', version: 1 });
    const savedResumeDesigns = result.data.resume_builder_designs ?? [];
    expect(savedResumeDesigns).toHaveLength(1);
    expect(savedResumeDesigns[0]).toMatchObject({ id: 'export-resume-builder-design', name: 'Saved export design', version: 1 });
    expect(result.data.resume_profile_skill_assessments).toMatchObject([{
      skill_entry_id: skillEntry.id,
      proficiency_level: 'proficient',
      confirmed_at: timestamp
    }]);
    expect(result.data.resume_profile_skill_evidence).toMatchObject([{
      id: 'export-skill-evidence-link',
      skill_entry_id: skillEntry.id,
      evidence_entry_id: evidenceEntry.id,
      confirmed_at: timestamp
    }]);
    const resumeProfileEntries = result.data.resume_profile_entries ?? [];
    expect(resumeProfileEntries.length).toBeGreaterThan(0);
    expect(resumeProfileEntries.some((entry) => (entry as { entry_type?: string }).entry_type === 'experience_bullet')).toBe(true);
    expect(result.data.cover_letters).toHaveLength(1);
    expect(result.data.resume_tailorings).toHaveLength(1);
    expect(result.data.resume_tailoring_revisions).toHaveLength(1);
    expect(result.data.cover_letter_revisions).toHaveLength(1);
    expect(result.data.resume_tailoring_cache).toHaveLength(1);
    expect(result.data.resume_evidence_snippets).toHaveLength(1);
    expect(result.resumeFiles).toHaveLength(1);
    expect(Buffer.from(result.resumeFiles[0]!.contentBase64, 'base64').toString()).toContain('%PDF-1.7');
    expect(JSON.stringify(result.data.resume_documents)).not.toContain('storage_key');
    expect(result.excludedTables).toEqual(expect.arrayContaining([
      'owners', 'sessions', 'login_attempts', 'vault_config', 'vault_credentials', 'application_answer_library'
    ]));
    expect(result.data).not.toHaveProperty('vault_credentials');
    expect(result.data).not.toHaveProperty('application_answer_library');
    expect(JSON.stringify(result)).not.toContain(reusableAnswer);
    expect(JSON.stringify(result)).not.toContain('Do-not-export-this-password');
    expect(JSON.stringify(result)).not.toContain('not-exported');
    expect(JSON.stringify(result)).not.toContain('private-session-hash');
  });

  it('publishes job and source tombstones and erases imported mirrors while preserving the tombstone ledger', async () => {
    seedWorkspace();
    const client = getDatabase().sqlite;
    const job = client.prepare('SELECT id FROM job_postings LIMIT 1').get() as { id: string };
    const source = client.prepare('SELECT id, kind, identifier FROM source_configurations LIMIT 1')
      .get() as { id: string; kind: string; identifier: string };
    const feed = client.prepare('SELECT id, feed_url AS feedUrl FROM custom_feeds LIMIT 1')
      .get() as { id: string; feedUrl: string };
    client.prepare(
      'INSERT INTO federated_job_records (origin_node_id, remote_job_id, job_posting_id, source_url, apply_url, source_names, last_synced_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    ).run('peer-node', 'peer-mirror-id', job.id, 'https://peer.example.test/job', null, 'Peer source', new Date().toISOString());
    client.prepare(
      'INSERT INTO federated_job_sources (origin_node_id, remote_job_id, source_key) VALUES (?, ?, ?)'
    ).run('peer-node', 'peer-mirror-id', 'a'.repeat(64));
    const sourceKey = clusterSourceKey(source.kind, source.identifier);
    const feedKey = clusterSourceKey('custom_feed', feed.feedUrl);
    const result = await deleteWorkspaceData();
    expect(result.deletedCounts.job_postings).toBe(1);
    expect(getDatabase().sqlite.prepare(
      'SELECT origin_node_id AS originNodeId, remote_job_id AS remoteJobId, expires_at AS expiresAt FROM federated_job_tombstones WHERE origin_node_id = ? AND remote_job_id = ?'
    ).get('data-management-test-node', job.id)).toMatchObject({
      originNodeId: 'data-management-test-node',
      remoteJobId: job.id
    });
    const tombstone = getDatabase().sqlite.prepare(
      'SELECT removed_at AS removedAt, expires_at AS expiresAt FROM federated_job_tombstones WHERE origin_node_id = ? AND remote_job_id = ?'
    ).get('data-management-test-node', job.id) as { removedAt: string; expiresAt: string };
    expect(Date.parse(tombstone.expiresAt) - Date.parse(tombstone.removedAt)).toBe(30 * 24 * 60 * 60 * 1000);
    expect(result.deletedCounts.federated_job_sources).toBe(1);
    expect(result.deletedCounts.federated_job_records).toBe(1);
    expect(client.prepare('SELECT COUNT(*) AS count FROM federated_job_sources').get())
      .toMatchObject({ count: 0 });
    expect(client.prepare('SELECT COUNT(*) AS count FROM federated_job_records').get())
      .toMatchObject({ count: 0 });
    const sourceTombstones = client.prepare(
      'SELECT source_key AS sourceKey FROM federated_source_tombstones WHERE origin_node_id = ?'
    ).all('data-management-test-node') as Array<{ sourceKey: string }>;
    expect(sourceTombstones.map((item) => item.sourceKey)).toEqual(
      expect.arrayContaining([sourceKey, feedKey])
    );
  });

  it('restores resume and plugin files when the workspace deletion transaction rolls back', async () => {
    seedWorkspace();
    const pluginDirectory = join(testDirectory!, 'plugins', '123e4567-e89b-12d3-a456-426614174010');
    mkdirSync(pluginDirectory, { recursive: true });
    const pluginFile = join(pluginDirectory, 'plugin.js');
    writeFileSync(pluginFile, 'Maxer.on("jobs.decorate", () => ({}));');

    const client = getDatabase().sqlite;
    const resume = client.prepare('SELECT storage_key AS storageKey FROM resume_documents LIMIT 1').get() as { storageKey: string };
    const resumeFile = join(testDirectory!, 'resumes', resume.storageKey);
    expect(existsSync(resumeFile)).toBe(true);

    client.exec(`
      CREATE TRIGGER reject_workspace_resume_delete
      BEFORE DELETE ON resume_documents
      BEGIN
        SELECT RAISE(ABORT, 'simulated workspace deletion failure');
      END;
    `);
    try {
      await expect(deleteWorkspaceData()).rejects.toThrow(/simulated workspace deletion failure/i);
    } finally {
      client.exec('DROP TRIGGER IF EXISTS reject_workspace_resume_delete');
    }

    expect(existsSync(pluginFile)).toBe(true);
    expect(existsSync(resumeFile)).toBe(true);
    expect(client.prepare('SELECT COUNT(*) AS count FROM resume_documents').get()).toMatchObject({ count: 1 });
    expect(client.prepare('SELECT COUNT(*) AS count FROM owners').get()).toMatchObject({ count: 1 });
    expect(client.prepare('SELECT COUNT(*) AS count FROM workspace_deletion_intents').get()).toMatchObject({ count: 0 });
  });

  it('restores an uncommitted workspace deletion stage on startup recovery', () => {
    const id = '123e4567-e89b-12d3-a456-426614174011';
    const stage = join(testDirectory!, '.maxer-workspace-delete-' + id);
    const stagedPlugins = join(stage, 'plugins');
    mkdirSync(stagedPlugins, { recursive: true });
    writeFileSync(join(stage, 'intent.json'), JSON.stringify({
      version: 1,
      id,
      directories: ['plugins', 'resumes']
    }));
    writeFileSync(join(stagedPlugins, 'plugin.js'), 'restore this package');

    recoverPendingWorkspaceDeletion();

    expect(existsSync(join(testDirectory!, 'plugins', 'plugin.js'))).toBe(true);
    expect(existsSync(stage)).toBe(false);
  });

  it('finishes cleanup for a committed workspace deletion stage on startup recovery', () => {
    const id = '123e4567-e89b-12d3-a456-426614174012';
    const stage = join(testDirectory!, '.maxer-workspace-delete-' + id);
    const stagedPlugins = join(stage, 'plugins');
    mkdirSync(stagedPlugins, { recursive: true });
    writeFileSync(join(stage, 'intent.json'), JSON.stringify({
      version: 1,
      id,
      directories: ['plugins', 'resumes']
    }));
    writeFileSync(join(stagedPlugins, 'plugin.js'), 'delete this package');
    getDatabase().sqlite.prepare(
      'INSERT INTO workspace_deletion_intents (id, created_at) VALUES (?, ?)'
    ).run(id, new Date().toISOString());

    recoverPendingWorkspaceDeletion();

    expect(existsSync(stage)).toBe(false);
    expect(existsSync(join(testDirectory!, 'plugins'))).toBe(false);
    expect(getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM workspace_deletion_intents WHERE id = ?'
    ).get(id)).toMatchObject({ count: 0 });
  });

  it('finishes committed cleanup when the journal file was already removed', () => {
    const id = '123e4567-e89b-12d3-a456-426614174013';
    const stage = join(testDirectory!, '.maxer-workspace-delete-' + id);
    const stagedPlugins = join(stage, 'plugins');
    mkdirSync(stagedPlugins, { recursive: true });
    writeFileSync(join(stagedPlugins, 'plugin.js'), 'committed cleanup without journal file');
    getDatabase().sqlite.prepare(
      'INSERT INTO workspace_deletion_intents (id, created_at) VALUES (?, ?)'
    ).run(id, new Date().toISOString());

    recoverPendingWorkspaceDeletion();

    expect(existsSync(stage)).toBe(false);
    expect(existsSync(join(testDirectory!, 'plugins'))).toBe(false);
    expect(getDatabase().sqlite.prepare(
      'SELECT COUNT(*) AS count FROM workspace_deletion_intents WHERE id = ?'
    ).get(id)).toMatchObject({ count: 0 });
  });

  it('permanently removes workspace and vault data and permits a fresh owner setup', async () => {
    seedWorkspace();
    const client = getDatabase().sqlite;
    const skillEntry = client.prepare(
      "SELECT id FROM resume_profile_entries WHERE section = 'skills' AND entry_type = 'skill' AND value = ?"
    ).get('Microsoft Excel') as { id: string };
    const evidenceEntry = client.prepare(
      "SELECT id FROM resume_profile_entries WHERE entry_type = 'experience_bullet' LIMIT 1"
    ).get() as { id: string };
    const nowForSkillEvidence = new Date().toISOString();
    client.prepare(
      'INSERT INTO resume_profile_skill_assessments (skill_entry_id, proficiency_level, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(skillEntry.id, 'working', nowForSkillEvidence, nowForSkillEvidence, nowForSkillEvidence);
    client.prepare(
      'INSERT INTO resume_profile_skill_evidence (id, skill_entry_id, evidence_entry_id, confirmed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).run('delete-skill-evidence-link', skillEntry.id, evidenceEntry.id, nowForSkillEvidence, nowForSkillEvidence, nowForSkillEvidence);
    createWorkspacePersonalizationProfile({ name: 'Delete this personalization profile' });
    const installedPluginPath = join(testDirectory!, 'plugins', '123e4567-e89b-12d3-a456-426614174010');
    mkdirSync(installedPluginPath, { recursive: true });
    writeFileSync(join(installedPluginPath, 'plugin.js'), 'Maxer.on("jobs.decorate", () => ({}));');
    await createVault('data deletion test master password');
    const account = getDatabase().sqlite.prepare('SELECT id FROM connected_accounts LIMIT 1').get() as { id: string };
    saveVaultCredential(account.id, 'Delete-this-vault-password');
    const reusableQuestionKey = 'question-' + 'f'.repeat(20);
    const reusableAnswerBytes = Buffer.from('Delete-this-reusable-answer');
    let reusableAnswerCiphertext: string;
    try {
      reusableAnswerCiphertext = encryptVaultArtifact('reusable-application-answer-v1:' + reusableQuestionKey, reusableAnswerBytes);
    } finally { reusableAnswerBytes.fill(0); }
    const now = new Date().toISOString();
    client.prepare(
      'INSERT INTO application_answer_library (question_key, ciphertext, reviewed_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
    ).run(reusableQuestionKey, reusableAnswerCiphertext, now, now, now);
    const expectedNotificationCount = (client.prepare('SELECT COUNT(*) AS count FROM notifications').get() as { count: number }).count;
    const expectedProgressEventCount = (client.prepare('SELECT COUNT(*) AS count FROM progress_events').get() as { count: number }).count;
    const migrationsBefore = client.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as { count: number };
    const result = await deleteWorkspaceData();

    expect(result.cleanupPending).toBe(false);
    expect(result.deletedCounts.owners).toBe(1);
    expect(result.deletedCounts.career_assessments).toBe(1);
    expect(result.deletedCounts.coming_up_items).toBe(1);
    expect(result.deletedCounts.career_workspaces).toBe(1);
    expect(result.deletedCounts.achievement_library).toBe(1);
    expect(result.deletedCounts.networking_interactions).toBe(1);
    expect(result.deletedCounts.networking_contacts).toBe(1);
    expect(result.deletedCounts.calendar_feed_tokens).toBe(1);
    expect(result.deletedCounts.workspace_personalization_profiles).toBe(1);
    expect(result.deletedCounts.workspace_sync_imports).toBe(0);
    expect(result.deletedCounts.workspace_sync_profile_deletions).toBe(0);
    expect(result.deletedCounts.career_learning_resources).toBe(1);
    expect(result.deletedCounts.career_learning_recommendation_preferences).toBe(1);
    expect(result.deletedCounts.custom_boards).toBe(1);
    expect(result.deletedCounts.connected_accounts).toBe(1);
    expect(result.deletedCounts.credential_provider_links).toBe(1);
    expect(result.deletedCounts.vault_credentials).toBe(1);
    expect(result.deletedCounts.application_answer_library).toBe(1);
    expect(result.deletedCounts.vault_config).toBe(1);
    expect(result.deletedCounts.custom_feeds).toBe(1);
    expect(result.deletedCounts.custom_feed_health_events).toBe(1);
    expect(result.deletedCounts.custom_feed_job_records).toBe(1);
    expect(result.deletedCounts.resume_documents).toBe(1);
    expect(result.deletedCounts.resume_builder_documents).toBe(1);
    expect(result.deletedCounts.resume_builder_designs).toBe(1);
    expect(result.deletedCounts.resume_profile_entries).toBeGreaterThan(0);
    expect(result.deletedCounts.resume_profile_skill_assessments).toBe(1);
    expect(result.deletedCounts.resume_profile_skill_evidence).toBe(1);
    expect(result.deletedCounts.cover_letters).toBe(1);
    expect(result.deletedCounts.resume_tailoring_revisions).toBe(1);
    expect(result.deletedCounts.cover_letter_revisions).toBe(1);
    expect(result.deletedCounts.resume_tailoring_cache).toBe(1);
    expect(result.deletedCounts.resume_evidence_snippets).toBe(1);
    expect(result.deletedCounts.application_submission_documents).toBe(1);
    expect(result.deletedCounts.application_submission_runs).toBe(1);
    expect(result.deletedCounts.notifications).toBe(expectedNotificationCount);
    expect(expectedNotificationCount).toBe(2);
    expect(result.deletedCounts.progress_events).toBe(expectedProgressEventCount);
    expect(result.deletedCounts.progress_events).toBeGreaterThan(0);
    expect(result.deletedCounts.progress_achievements).toBe(2);
    expect(result.deletedCounts.progress_goals).toBe(9);
    expect(result.deletedCounts.source_access_defaults).toBe(4);
    expect(result.deletedCounts.progress_goal_completions).toBe(0);
    expect(result.deletedCounts.user_plugins).toBe(0);
    expect(existsSync(join(testDirectory!, 'plugins'))).toBe(false);
    expect(result.deletedCounts.user_plugin_storage).toBe(0);
    expect(result.deletedCounts.search_presets).toBe(0);
    expect(result.deletedCounts.search_activity).toBe(0);
    expect(result.deletedCounts.applications).toBe(1);
    expect(result.deletedCounts.job_postings).toBe(1);
    expect(ownerExists()).toBe(false);

    for (const table of [
      'owners', 'sessions', 'preferences', 'workspace_personalization_profiles', 'workspace_sync_imports', 'workspace_sync_profile_deletions', 'workspace_deletion_intents', 'career_assessments', 'coming_up_items', 'networking_interactions', 'networking_contacts', 'calendar_feed_tokens', 'career_workspaces', 'achievement_library', 'career_learning_resources', 'career_learning_recommendation_preferences', 'user_plugins', 'user_plugin_storage', 'progress_events', 'progress_achievements', 'progress_goals', 'progress_goal_completions', 'vault_config', 'vault_credentials', 'vault_unlock_attempts', 'application_answer_library', 'source_configurations', 'source_access_policies', 'source_access_capabilities', 'custom_boards', 'connected_accounts', 'credential_provider_links', 'custom_feed_health_events', 'custom_feeds', 'custom_feed_job_records', 'job_postings',
      'job_source_records', 'job_matches', 'job_decision_events', 'job_dispositions', 'applications', 'source_health_events',
      'application_status_events', 'application_submission_documents', 'application_submission_runs', 'application_submission_email_evidence', 'application_reply_proposals', 'notifications', 'search_presets', 'search_activity', 'search_runs', 'audit_events', 'login_attempts',
      'scheduled_tasks', 'worker_heartbeats', 'resume_profile_entries', 'resume_documents', 'resume_builder_documents', 'resume_builder_designs', 'resume_tailoring_cache', 'resume_evidence_snippets', 'resume_tailorings', 'resume_tailoring_revisions', 'cover_letters', 'cover_letter_revisions'
    ]) {
      const row = client.prepare('SELECT COUNT(*) AS count FROM "' + table + '"').get() as { count: number };
      expect(row.count).toBe(0);
    }

    const permissionDefaults = client.prepare('SELECT capability, allowed FROM source_access_defaults ORDER BY capability').all() as Array<{ capability: string; allowed: number }>;
    expect(permissionDefaults).toHaveLength(4);
    expect(permissionDefaults.every((item) => item.capability.startsWith('jobs.') && item.allowed === 1)).toBe(true);

    const migrationsAfter = client.prepare('SELECT COUNT(*) AS count FROM schema_migrations').get() as { count: number };
    expect(migrationsAfter.count).toBe(migrationsBefore.count);
    await createOwner('new-local-owner-password');
    expect(ownerExists()).toBe(true);
    expect(client.prepare('SELECT COUNT(*) AS count FROM preferences').get()).toEqual({ count: 1 });
  });
});
