import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  CAREER_QUESTION_GROUPS,
  CAREER_WORK_VALUES
} from '#lib/career-assessment.js';
import { getDatabase } from '#lib/server/db/index.js';
import { addConnectedAccount, listSupportedAccountPlatforms } from '#lib/server/connected-accounts.js';
import { CUSTOM_FEED_CAPABILITIES } from '#lib/server/custom-feeds.js';
import { makeClusterAuthHeaders, clusterSourceKey } from '#lib/server/cluster.js';

import { GET as getAnalytics, POST as postAnalytics } from './analytics/+server.js';
import { GET as getAiConsentEvents } from './ai/consent-events/+server.js';
import { POST as postAiImprove } from './ai/improve/+server.js';
import { GET as listJobs, POST as createJob } from './jobs/+server.js';
import { DELETE as deleteJob } from './jobs/[id]/+server.js';
import { POST as postJobEvidenceSuggestions } from './jobs/[id]/evidence-suggestions/+server.js';
import { POST as postJobRequirementExtraction } from './jobs/[id]/requirement-extraction/+server.js';
import { POST as decideJob } from './jobs/[id]/decision/+server.js';
import { PATCH as patchJobDisposition } from './jobs/[id]/disposition/+server.js';
import { GET as getJobCategories, PUT as putJobCategories } from './jobs/[id]/categories/+server.js';
import { GET as getCategories, POST as postCategory } from './categories/+server.js';
import { DELETE as deleteCategory, PATCH as patchCategory } from './categories/[id]/+server.js';
import { GET as getCareerAssessments, POST as postCareerAssessment } from './career-assessments/+server.js';
import { DELETE as deleteCareerAssessment, PUT as putCareerAssessment } from './career-assessments/[id]/+server.js';
import { POST as postCareerSearch } from './career-search/+server.js';
import { GET as getCareerWorkspace, POST as postCareerWorkspace, PUT as putCareerWorkspace } from './career-workspace/+server.js';
import { DELETE as deleteCareerWorkspace } from './career-workspace/[code]/+server.js';
import { GET as getComingUp, POST as postComingUp } from './coming-up/+server.js';
import { DELETE as deleteComingUpItem, PATCH as patchComingUpItem } from './coming-up/[id]/+server.js';
import { GET as getComingUpCalendar } from './coming-up/calendar/+server.js';
import { GET as getDesktopPreferences, PUT as putDesktopPreferences } from './desktop/preferences/+server.js';
import { POST as postClientDiagnostic } from './diagnostics/client/+server.js';
import { POST as purgeSourceSnapshots } from './document-privacy/purge-source-snapshots/+server.js';
import { GET as getEmployerBoards } from './employer-boards/+server.js';
import { POST as postEmployerDiscoveries } from './employer-boards/discoveries/+server.js';
import { PATCH as patchEmployerBoard } from './employer-boards/[id]/+server.js';
import { POST as postExternalJobImport } from './external/jobs/import/+server.js';
import { POST as postExternalBulkJobImport } from './external/jobs/import/bulk/+server.js';
import { POST as postExternalEmployerDiscoveryImport } from './external/employer-discoveries/import/+server.js';
import { POST as postClusterJobs } from './cluster/jobs/+server.js';
import { POST as postClusterHeartbeat } from './cluster/heartbeat/+server.js';
import { POST as postClusterLease } from './cluster/leases/+server.js';
import { POST as postInboundJobAlert } from './inbound/job-alert/+server.js';
import { POST as postSearches } from './searches/+server.js';
import { POST as postExchangeRates, GET as getExchangeRates } from './exchange-rates/+server.js';
import { GET as getPreferences, PUT as putPreferences } from './preferences/+server.js';
import { POST as completeOnboarding } from './onboarding/+server.js';
import { GET as getSkillConfirmations, POST as postSkillConfirmation } from './profile/skill-confirmations/+server.js';
import { GET as getProfileSkillEvidence, PUT as putProfileSkillEvidence } from './profile/skill-evidence/+server.js';

import { GET as getClusterStatus } from './cluster/status/+server.js';
import { GET as getNotificationsSettings, PUT as putNotificationsSettings } from './notification-settings/+server.js';
import { POST as skipOnboarding } from './onboarding/skip/+server.js';
import { GET as getApplicationPreparationPreferences, PUT as putApplicationPreparationPreferences } from './preferences/application-preparation/+server.js';
import { PUT as putLocalAiRetrievalPreferences } from './preferences/local-ai-retrieval/+server.js';
import { PUT as putMatchSignals } from './preferences/match-signals/+server.js';
import { PUT as putProfile } from './profile/+server.js';
import { GET as getBrowserProfiles } from './browser-profiles/+server.js';
import { DELETE as deleteBrowserProfile, POST as disconnectBrowserProfile } from './browser-profiles/[accountId]/+server.js';
import { GET as getCredentialProviders } from './credential-providers/+server.js';
import { GET as searchCredentialItems } from './credential-providers/items/+server.js';
import { POST as handoffCredential } from './credential-providers/handoff/+server.js';
import { POST as createCredentialLink } from './credential-providers/links/+server.js';
import { DELETE as deleteCredentialLink } from './credential-providers/links/[accountId]/+server.js';
import { GET as getSearchPresets, POST as createSearchPreset } from './search-presets/+server.js';
import { DELETE as deleteSearchPreset, POST as loadSearchPreset } from './search-presets/[id]/+server.js';
import { GET as getSchedule, PUT as putSchedule } from './schedule/+server.js';
import { GET as exportData } from './data/export/+server.js';
import { POST as deleteWorkspaceDataRoute } from './data/delete/+server.js';
import { GET as getApplicationReplies } from './application-replies/+server.js';
import { PATCH as resolveApplicationReply } from './application-replies/[id]/+server.js';
import { GET as getResumeSnippets, POST as createResumeSnippet } from './resume-snippets/+server.js';
import { PATCH as refreshResumeSnippet } from './resume-snippets/[id]/+server.js';
import { POST as reuseResumeSnippet } from './resume-snippets/[id]/reuse/+server.js';
import { GET as getCustomFeeds, POST as createCustomFeed } from './custom-feeds/+server.js';
import { PATCH as patchCustomFeed, DELETE as deleteCustomFeed } from './custom-feeds/[id]/+server.js';
import { PUT as putCustomFeedPermissions } from './custom-feeds/[id]/permissions/+server.js';
import { GET as previewCustomFeedRoute } from './custom-feeds/[id]/preview/+server.js';
import { POST as testCustomFeed } from './custom-feeds/test/+server.js';
import { GET as exportBrowserDebug, DELETE as clearBrowserDebug } from './debug/browser/+server.js';
import { GET as getDebugEvents, DELETE as clearDebugEvents } from './debug/events/+server.js';

const routeBoundaries = vi.hoisted(() => ({
  feedPreview: vi.fn<(...args: unknown[]) => unknown>(),
  runSearch: vi.fn<(...args: unknown[]) => unknown>(),
  importJobPostingFromUrl: vi.fn<(...args: unknown[]) => unknown>(),
  fetchPinnedPublic: vi.fn<(...args: unknown[]) => unknown>(),
  searchCredentialProviderItems: vi.fn<(...args: unknown[]) => unknown>(),
  getPossibleRequirementEvidence: vi.fn<(...args: unknown[]) => unknown>(),
  extractJobRequirementsWithLocalAi: vi.fn<(...args: unknown[]) => unknown>()
}));
const feedPreview = routeBoundaries.feedPreview;
vi.mock('#lib/server/custom-feeds.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/custom-feeds.js')>();
  return { ...actual, previewCustomFeed: routeBoundaries.feedPreview };
});
vi.mock('#lib/server/jobs.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/jobs.js')>();
  return { ...actual, runSearch: routeBoundaries.runSearch };
});
vi.mock('#lib/server/public-pages.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/public-pages.js')>();
  return { ...actual, importJobPostingFromUrl: routeBoundaries.importJobPostingFromUrl };
});
vi.mock('#lib/server/secure-public-fetch.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/secure-public-fetch.js')>();
  return { ...actual, fetchPinnedPublic: routeBoundaries.fetchPinnedPublic };
});
vi.mock('#lib/server/credential-providers.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/credential-providers.js')>();
  return { ...actual, searchCredentialProviderItems: routeBoundaries.searchCredentialProviderItems };
});
vi.mock('#lib/server/recommendation-embeddings.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/recommendation-embeddings.js')>();
  return { ...actual, getPossibleRequirementEvidence: routeBoundaries.getPossibleRequirementEvidence };
});
vi.mock('#lib/server/job-requirement-extraction.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('#lib/server/job-requirement-extraction.js')>();
  return { ...actual, extractJobRequirementsWithLocalAi: routeBoundaries.extractJobRequirementsWithLocalAi };
});

const originalDataDirectory = process.env.MAXER_DATA_DIR;
const originalExternalToken = process.env.MAXER_EXTERNAL_JOB_IMPORT_TOKEN;
const originalWdcToken = process.env.MAXER_WDC_IMPORT_TOKEN;
const originalEmailToken = process.env.MAXER_EMAIL_IMPORT_TOKEN;
const originalEmailAllowlist = process.env.MAXER_EMAIL_IMPORT_ALLOWED_SENDERS;
const originalClusterRole = process.env.MAXER_CLUSTER_ROLE;
const originalClusterCoordinator = process.env.MAXER_CLUSTER_COORDINATOR_URL;

const originalClusterNodeId = process.env.MAXER_CLUSTER_NODE_ID;
const originalClusterNodeUrl = process.env.MAXER_CLUSTER_NODE_URL;
const originalClusterSecret = process.env.MAXER_CLUSTER_SHARED_SECRET;
const originalClusterCapacity = process.env.MAXER_CLUSTER_NODE_CAPACITY;
let testDirectory: string | undefined;

function event(
  method: string,
  path: string,
  body?: unknown,
  params: Record<string, string> = {},
  headers: Record<string, string> = {}
): never {
  const url = new URL(path, 'http://127.0.0.1');
  const hasBody = body !== undefined;
  const request = new Request(url, {
    method,
    headers: {
      ...(hasBody ? { 'content-type': 'application/json' } : {}),
      ...headers
    },
    ...(hasBody ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {})
  });
  return {
    locals: { ownerId: 1, requestId: 'api-positive-contract-test' },
    params,
    url,
    request
  } as never;
}

function assertSuccessful(response: Response, description: string): void {
  if (!response.ok) throw new Error(description + ' returned HTTP ' + response.status + '.');
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-api-positive-contracts-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  const database = getDatabase().sqlite;
  const now = new Date().toISOString();
  database.prepare('INSERT OR IGNORE INTO owners (id, password_hash, created_at) VALUES (1, ?, ?)').run('test-owner-hash', now);
  database.prepare('INSERT OR IGNORE INTO preferences (id, created_at, updated_at) VALUES (1, ?, ?)').run(now, now);
  database.prepare('INSERT OR IGNORE INTO onet_occupations (code, title, description) VALUES (?, ?, ?)')
    .run('15-1252.00', 'Software Developers', 'Develop, test, and maintain software applications and systems.');
  const addCareerInterest = database.prepare(
    'INSERT OR IGNORE INTO onet_career_interests (occupation_code, interest_code, interest_score) VALUES (?, ?, ?)'
  );
  for (const group of CAREER_QUESTION_GROUPS) addCareerInterest.run('15-1252.00', group.code, 50);
  database.prepare('INSERT OR IGNORE INTO onet_occupation_tasks (occupation_code, task_id, task_type, task_text) VALUES (?, ?, ?, ?)')
    .run('15-1252.00', 'TASK-API-1', 'Core', 'Develop and test software applications.');
  process.env.MAXER_EXTERNAL_JOB_IMPORT_TOKEN = 'api-positive-contract-external-token';
  process.env.MAXER_WDC_IMPORT_TOKEN = 'api-positive-contract-wdc-import-token';
  process.env.MAXER_EMAIL_IMPORT_TOKEN = 'api-positive-contract-email-import-token';
  process.env.MAXER_EMAIL_IMPORT_ALLOWED_SENDERS = 'alerts@example.org';
  process.env.MAXER_CLUSTER_NODE_ID = 'api-contract-node';
  process.env.MAXER_CLUSTER_NODE_URL = 'https://api-contract-node.example.org';
  process.env.MAXER_CLUSTER_NODE_CAPACITY = '2';
  process.env.MAXER_CLUSTER_ROLE = 'coordinator';
  delete process.env.MAXER_CLUSTER_COORDINATOR_URL;
  process.env.MAXER_CLUSTER_SHARED_SECRET = 'api-positive-contract-cluster-secret-with-enough-entropy';
});

beforeEach(() => {
  feedPreview.mockReset();
  feedPreview.mockResolvedValue({
    detectedFormat: 'json',
    jobs: [{
      title: 'Synthetic feed engineer',
      employerName: 'Synthetic Feed',
      locationText: 'Remote',
      postedAt: null,
      sourceUrl: 'https://jobs.example.test/engineer'
    }]
  });

  routeBoundaries.runSearch.mockReset();
  routeBoundaries.runSearch.mockResolvedValue({
    added: 1,
    updated: 0,
    skipped: 0,
    errors: [],
    jobs: [{ id: 'synthetic-search-result', title: 'Synthetic search result' }]
  });
  routeBoundaries.importJobPostingFromUrl.mockReset();
  routeBoundaries.importJobPostingFromUrl.mockImplementation(async (url) => ({
    title: 'Synthetic inbound job alert',
    employerName: 'Synthetic Job Alert Employer',
    locationText: 'Remote · US',
    descriptionText: 'Synthetic application route fixture.',
    sourceUrl: String(url)
  }));
  routeBoundaries.searchCredentialProviderItems.mockReset();
  routeBoundaries.searchCredentialProviderItems.mockResolvedValue([{
    id: 'synthetic-vault-item',
    title: 'Synthetic Lever account',
    username: 'synthetic-login@example.test',
    url: 'https://jobs.lever.co/api-contract-employer',
    vaultName: null
  }]);
  routeBoundaries.getPossibleRequirementEvidence.mockReset();
  routeBoundaries.getPossibleRequirementEvidence.mockResolvedValue({
    suggestions: [{ requirement: 'Troubleshoot software systems', evidence: [], confidence: 0.91 }]
  });
  routeBoundaries.extractJobRequirementsWithLocalAi.mockReset();
  routeBoundaries.extractJobRequirementsWithLocalAi.mockResolvedValue({
    requirements: [{ text: 'Troubleshoot software systems', importance: 'required' }],
    provider: 'synthetic-local-ai-fixture'
  });
  routeBoundaries.fetchPinnedPublic.mockReset();
  routeBoundaries.fetchPinnedPublic.mockResolvedValue(new Response(JSON.stringify([
    ['EUR',1.1],['JPY',150],['GBP',0.8],['CAD',1.35],['AUD',1.52],
    ['CHF',0.9],['CNY',7.2],['SEK',10.5],['NOK',10.7],['DKK',6.9],
    ['NZD',1.65],['SGD',1.34],['HKD',7.8],['INR',83],['KRW',1350],
    ['MXN',17],['BRL',5],['ZAR',18],['PLN',4],['CZK',23],
    ['HUF',360],['ILS',3.7],['THB',36],['MYR',4.7],['IDR',15500]
  ].map(([quote, rate]) => ({ quote, rate, date: '2026-11-29' }))), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  }));
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (originalExternalToken === undefined) delete process.env.MAXER_EXTERNAL_JOB_IMPORT_TOKEN;
  else process.env.MAXER_EXTERNAL_JOB_IMPORT_TOKEN = originalExternalToken;
  if (originalWdcToken === undefined) delete process.env.MAXER_WDC_IMPORT_TOKEN;
  else process.env.MAXER_WDC_IMPORT_TOKEN = originalWdcToken;
  if (originalEmailToken === undefined) delete process.env.MAXER_EMAIL_IMPORT_TOKEN;
  else process.env.MAXER_EMAIL_IMPORT_TOKEN = originalEmailToken;
  if (originalEmailAllowlist === undefined) delete process.env.MAXER_EMAIL_IMPORT_ALLOWED_SENDERS;
  else process.env.MAXER_EMAIL_IMPORT_ALLOWED_SENDERS = originalEmailAllowlist;
  if (originalClusterRole === undefined) delete process.env.MAXER_CLUSTER_ROLE;
  else process.env.MAXER_CLUSTER_ROLE = originalClusterRole;
  if (originalClusterCoordinator === undefined) delete process.env.MAXER_CLUSTER_COORDINATOR_URL;
  else process.env.MAXER_CLUSTER_COORDINATOR_URL = originalClusterCoordinator;

  if (originalClusterNodeId === undefined) delete process.env.MAXER_CLUSTER_NODE_ID;
  else process.env.MAXER_CLUSTER_NODE_ID = originalClusterNodeId;
  if (originalClusterNodeUrl === undefined) delete process.env.MAXER_CLUSTER_NODE_URL;
  else process.env.MAXER_CLUSTER_NODE_URL = originalClusterNodeUrl;
  if (originalClusterSecret === undefined) delete process.env.MAXER_CLUSTER_SHARED_SECRET;
  else process.env.MAXER_CLUSTER_SHARED_SECRET = originalClusterSecret;
  if (originalClusterCapacity === undefined) delete process.env.MAXER_CLUSTER_NODE_CAPACITY;
  else process.env.MAXER_CLUSTER_NODE_CAPACITY = originalClusterCapacity;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('positive owner API contracts', () => {
  it('creates, lists, disposes, decides, categorizes, and deletes a job through its route handlers', async () => {
    const created = await createJob(event('POST', '/api/jobs', {
      title: 'API contract route-created software support role',
      employerName: 'Synthetic Job Route Employer',
      locationText: 'Remote · US',
      url: 'https://jobs.lever.co/api-route-contract/support-role',
      descriptionText: 'Troubleshoot software issues, test fixes, and document verified resolutions.'
    }));
    expect(created.status).toBe(201);
    const job = await created.json() as { id: string };
    expect(job.id).toEqual(expect.any(String));
    const listedJobs = await listJobs(event('GET', '/api/jobs'));
    assertSuccessful(listedJobs, 'jobs GET');
    expect((await listedJobs.json() as { jobs: Array<{ id: string; title: string }> }).jobs)
      .toEqual(expect.arrayContaining([expect.objectContaining({
        id: job.id,
        title: 'API contract route-created software support role'
      })]));

    assertSuccessful(await patchJobDisposition(event(
      'PATCH',
      '/api/jobs/' + job.id + '/disposition',
      { state: 'saved' },
      { id: job.id }
    )), 'job disposition PATCH');
    const decision = await decideJob(event(
      'POST',
      '/api/jobs/' + job.id + '/decision',
      { decision: 'interested', reason: 'The synthetic role matches the support profile.' },
      { id: job.id }
    ));
    assertSuccessful(decision, 'job decision POST');

    const category = await postCategory(event('POST', '/api/categories', {
      name: 'Job route contract category',
      color: '#456789'
    }));
    expect(category.status).toBe(201);
    const categoryPayload = await category.json() as { category?: { id: string }; id?: string };
    const categoryId = categoryPayload.category?.id ?? categoryPayload.id;
    expect(categoryId).toEqual(expect.any(String));
    const categoryAssignment = await putJobCategories(event(
      'PUT',
      '/api/jobs/' + job.id + '/categories',
      { categoryIds: [categoryId] },
      { id: job.id }
    ));
    assertSuccessful(categoryAssignment, 'job categories PUT');
    const assignedCategories = await getJobCategories(event(
      'GET',
      '/api/jobs/' + job.id + '/categories',
      undefined,
      { id: job.id }
    ));
    assertSuccessful(assignedCategories, 'job categories GET');
    expect((await assignedCategories.json()).categoryIds).toContain(categoryId);
    const extracted = await postJobRequirementExtraction(event(
      'POST',
      '/api/jobs/' + job.id + '/requirement-extraction',
      undefined,
      { id: job.id }
    ));
    assertSuccessful(extracted, 'job requirement extraction POST');
    expect((await extracted.json()).extraction.provider).toBe('synthetic-local-ai-fixture');
    expect(routeBoundaries.extractJobRequirementsWithLocalAi).toHaveBeenCalledWith(job.id);

    const suggestions = await postJobEvidenceSuggestions(event(
      'POST',
      '/api/jobs/' + job.id + '/evidence-suggestions',
      { unknownRequirements: ['Troubleshoot software systems'] },
      { id: job.id }
    ));
    assertSuccessful(suggestions, 'job requirement evidence suggestions POST');
    expect((await suggestions.json()).suggestions[0].confidence).toBe(0.91);
    expect(routeBoundaries.getPossibleRequirementEvidence).toHaveBeenCalledWith(
      job.id,
      ['Troubleshoot software systems']
    );
    const protectedDelete = await deleteJob(event('DELETE', '/api/jobs/' + job.id, undefined, { id: job.id }));
    expect(protectedDelete.status).toBe(409);
    expect((await protectedDelete.json()).error).toMatch(/application history/i);
    assertSuccessful(await patchJobDisposition(event('PATCH', '/api/jobs/' + job.id + '/disposition', {
      state: 'hidden'
    }, { id: job.id })), 'synthetic job hidden disposition PATCH');
    assertSuccessful(await deleteJob(event('DELETE', '/api/jobs/' + job.id, undefined, { id: job.id })), 'synthetic job DELETE');
    assertSuccessful(await deleteCategory(event('DELETE', '/api/categories/' + categoryId, undefined, { id: categoryId! })), 'job route custom category DELETE');
  });

  it('reads AI consent events and validates a consented improvement request without invoking a provider for a missing draft', async () => {
    assertSuccessful(await getAiConsentEvents(event('GET', '/api/ai/consent-events')), 'AI consent events GET');
    const response = await postAiImprove(event('POST', '/api/ai/improve', {
      documentType: 'resume',
      documentId: randomUUID(),
      consent: true
    }));
    expect([403, 404, 409, 503]).toContain(response.status);
    expect(response.status).not.toBe(400);
  });

  it('records analytics events and returns an authenticated snapshot', async () => {
    assertSuccessful(await getAnalytics(event('GET', '/api/analytics')), 'analytics GET');
    const tracked = await postAnalytics(event('POST', '/api/analytics', {
      type: 'job_view',
      jobId: null,
      origin: 'api-contract-test'
    }));
    expect(tracked.status).toBe(202);
    assertSuccessful(await getAnalytics(event('GET', '/api/analytics')), 'analytics after event');
  });

  it('creates, updates, lists, and deletes a user category', async () => {
    const created = await postCategory(event('POST', '/api/categories', { name: 'API Contract Category', color: '#13579B' }));
    expect(created.status).toBe(201);
    const payload = await created.json() as { id?: string; category?: { id?: string } };
    const id = payload.category?.id ?? payload.id;
    expect(id).toEqual(expect.any(String));
    assertSuccessful(await getCategories(event('GET', '/api/categories')), 'categories GET');
    assertSuccessful(await patchCategory(event('PATCH', '/api/categories/' + id, { name: 'Updated API Contract Category', color: '#2468AC' }, { id: id! })), 'category PATCH');
    assertSuccessful(await deleteCategory(event('DELETE', '/api/categories/' + id, undefined, { id: id! })), 'category DELETE');
  });

  it('validates and persists a career workspace plan', async () => {
    const created = await postCareerWorkspace(event('POST', '/api/career-workspace', {
      occupationCode: '15-1252.00'
    }));
    assertSuccessful(created, 'career workspace POST');
    expect((await created.json()).workspace.occupationCode).toBe('15-1252.00');
    assertSuccessful(await getCareerWorkspace(event('GET', '/api/career-workspace')), 'career workspace GET');
    const updated = await putCareerWorkspace(event('PUT', '/api/career-workspace', {
      occupationCode: '15-1252.00',
      completedTaskIds: ['requirements'],
      notes: 'Verify the education and entry requirements.'
    }));
    assertSuccessful(updated, 'career workspace PUT');
    expect((await updated.json()).workspace.completedTaskIds).toContain('requirements');
    assertSuccessful(await deleteCareerWorkspace(event('DELETE', '/api/career-workspace/15-1252.00', undefined, { code: '15-1252.00' })), 'career workspace DELETE');
  });

  it('accepts a valid career assessment request and reports data readiness explicitly', async () => {
    const ratings = Object.fromEntries(
      CAREER_QUESTION_GROUPS.flatMap((group) => group.questions.map((question) => [question.id, 3]))
    );
    const workValues = Object.fromEntries(CAREER_WORK_VALUES.map((value) => [value.code, 3]));
    const answers = {
      instrumentVersion: 2,
      ratings,
      workValues,
      educationLevel: 'high-school',
      trainingCommitment: 'open',
      minimumAnnualPay: 0,
      priority: 'interest'
    };
    const response = await postCareerAssessment(event('POST', '/api/career-assessments', answers));
    expect([200, 503]).toContain(response.status);
    const unavailableMessage = response.status === 503
      ? (await response.json() as { error?: string }).error
      : 'prepared';
    expect(unavailableMessage).toMatch(/career interest data|prepared|sync/i);
    if (response.status === 200) {
      const saved = await response.json() as { assessment: { id: string } };
      assertSuccessful(await putCareerAssessment(event('PUT', '/api/career-assessments/' + saved.assessment.id, answers, { id: saved.assessment.id })), 'career assessment PUT');
      assertSuccessful(await deleteCareerAssessment(event('DELETE', '/api/career-assessments/' + saved.assessment.id, undefined, { id: saved.assessment.id })), 'career assessment DELETE');
    }
    assertSuccessful(await getCareerAssessments(event('GET', '/api/career-assessments')), 'career assessments GET');
  });

  it('matches a career description using the local O*NET occupation fixture', async () => {
    const response = await postCareerSearch(event('POST', '/api/career-search', {
      description: 'I want to develop software applications, test systems, and maintain useful tools.'
    }));
    assertSuccessful(response, 'career search POST');
    const result = await response.json() as { matches: Array<{ soc: string }>; method: string };
    expect(['local-keyword-and-task-matching', 'local-ai-reranking']).toContain(result.method);
    expect(result.matches.some((match) => match.soc === '15-1252')).toBe(true);
  });

  it('creates, lists, applies, and deletes a saved search preset', async () => {
    const created = await createSearchPreset(event('POST', '/api/search-presets', {
      name: 'API contract software search',
      filters: { query: 'software engineer', pageSize: 20, sort: 'relevance' }
    }));
    expect(created.status).toBe(201);
    const preset = (await created.json() as { preset: { id: string } }).preset;
    assertSuccessful(await getSearchPresets(event('GET', '/api/search-presets')), 'search presets GET');
    const loaded = await loadSearchPreset(event('POST', '/api/search-presets/' + preset.id, undefined, { id: preset.id }));
    assertSuccessful(loaded, 'search preset apply POST');
    assertSuccessful(await deleteSearchPreset(event('DELETE', '/api/search-presets/' + preset.id, undefined, { id: preset.id })), 'search preset DELETE');
  });

  it('creates, updates, lists, exports, and deletes planner items', async () => {
    const scheduledAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const created = await postComingUp(event('POST', '/api/coming-up', {
      type: 'custom',
      kind: 'personal_event',
      title: 'API contract planning event',
      description: 'Synthetic planner API test.',
      scheduledAt
    }));
    assertSuccessful(created, 'coming-up POST');
    const item = (await created.json() as { item: { id: string } }).item;
    assertSuccessful(await getComingUp(event('GET', '/api/coming-up')), 'coming-up GET');
    assertSuccessful(await patchComingUpItem(event('PATCH', '/api/coming-up/' + item.id, { completed: true }, { id: item.id })), 'coming-up PATCH');
    const calendar = await getComingUpCalendar(event('GET', '/api/coming-up/calendar'));
    assertSuccessful(calendar, 'coming-up calendar GET');
    expect(calendar.headers.get('content-type')).toContain('text/calendar');
    assertSuccessful(await deleteComingUpItem(event('DELETE', '/api/coming-up/' + item.id, undefined, { id: item.id })), 'coming-up DELETE');
  });

  it('updates notifications, desktop settings, schedule, profile, and application-preparation preferences', async () => {
    assertSuccessful(await getNotificationsSettings(event('GET', '/api/notification-settings')), 'notification settings GET');
    assertSuccessful(await putNotificationsSettings(event('PUT', '/api/notification-settings', {
      browserEnabled: true,
      emailEnabled: false,
      emailAddress: '',
      notifyNewJobs: true,
      notifyActionRequired: true
    })), 'notification settings PUT');

    assertSuccessful(await getDesktopPreferences(event('GET', '/api/desktop/preferences')), 'desktop preferences GET');
    assertSuccessful(await putDesktopPreferences(event('PUT', '/api/desktop/preferences', { autoUpdatesEnabled: false })), 'desktop preferences PUT');

    assertSuccessful(await getSchedule(event('GET', '/api/schedule')), 'schedule GET');
    assertSuccessful(await putSchedule(event('PUT', '/api/schedule', { enabled: false, intervalMinutes: 1440 })), 'schedule PUT');

    const profile = await putProfile(event('PUT', '/api/profile', {
      reviewed: true,
      fullName: 'API Contract User',
      email: 'api-contract@example.test',
      phone: '',
      location: 'Remote, US',
      summary: 'Synthetic profile for route integration testing.',
      skills: 'Software testing, documentation, troubleshooting',
      experience: '',
      education: '',
      certifications: ''
    }));
    assertSuccessful(profile, 'profile PUT');
    expect((await profile.json()).confirmed).toBe(true);

    const preparation = await getApplicationPreparationPreferences(event('GET', '/api/preferences/application-preparation'));
    assertSuccessful(preparation, 'application preparation GET');
    const preferences = (await preparation.json() as { preferences: Record<string, unknown> }).preferences;
    assertSuccessful(await putApplicationPreparationPreferences(event('PUT', '/api/preferences/application-preparation', preferences)), 'application preparation PUT');
  });

  it('updates local retrieval and match-signal preferences through valid payloads', async () => {
    assertSuccessful(await getPreferences(event('GET', '/api/preferences')), 'preferences GET');
    const retrieval = await putLocalAiRetrievalPreferences(event('PUT', '/api/preferences/local-ai-retrieval', {
      embeddingDimensions: 768,
      rerankerEnabled: false
    }));
    assertSuccessful(retrieval, 'local AI retrieval PUT');

    const current = await getPreferences(event('GET', '/api/preferences'));
    const preferences = (await current.json() as {
      preferences: { matchScoringSignals?: Array<Record<string, unknown>> }
    }).preferences;
    const signals = (preferences.matchScoringSignals ?? []).map((signal, index) => ({
      ...signal,
      ...(index === 0 ? { enabled: true, weight: Math.max(1, Number(signal.weight ?? 0)) } : {})
    }));
    expect(signals.length).toBeGreaterThan(0);
    const updated = await putMatchSignals(event('PUT', '/api/preferences/match-signals', { signals }));
    assertSuccessful(updated, 'match signals PUT');
  });

  it('rejects schema-valid workspace deletion with an incorrect password and preserves data', async () => {
    const before = getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM preferences WHERE id = 1').get() as { count: number };
    expect(before.count).toBe(1);
    const response = await deleteWorkspaceDataRoute(event('POST', '/api/data/delete', {
      password: 'definitely-not-the-test-owner-password',
      confirmation: 'DELETE'
    }));
    expect([401, 429]).toContain(response.status);
    const after = getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM preferences WHERE id = 1').get() as { count: number };
    expect(after.count).toBe(1);
  });

  it('exercises category-independent profile, diagnostics, privacy, and debug read paths', async () => {
    assertSuccessful(await getSkillConfirmations(event('GET', '/api/profile/skill-confirmations')), 'skill confirmations GET');
    assertSuccessful(await getProfileSkillEvidence(event('GET', '/api/profile/skill-evidence')), 'profile skill evidence GET');
    assertSuccessful(await getResumeSnippets(event('GET', '/api/resume-snippets')), 'resume snippets GET');
    assertSuccessful(await getApplicationReplies(event('GET', '/api/application-replies')), 'application replies GET');
    assertSuccessful(await exportData(event('GET', '/api/data/export')), 'workspace export GET');
    assertSuccessful(await exportBrowserDebug(event('GET', '/api/debug/browser')), 'browser debug GET');
    assertSuccessful(await clearBrowserDebug(event('DELETE', '/api/debug/browser')), 'browser debug DELETE');
    const eventListing = await getDebugEvents(event('GET', '/api/debug/events?level=info&scope=browser&limit=20'));
    assertSuccessful(eventListing, 'filtered debug events GET');
    expect((await eventListing.json()).events).toEqual(expect.any(Array));
    assertSuccessful(await clearDebugEvents(event('DELETE', '/api/debug/events?scope=browser')), 'scoped debug events DELETE');

    const diagnostic = await postClientDiagnostic(event('POST', '/api/diagnostics/client', {
      event: 'window.error',
      name: 'ApiContractError',
      message: 'Synthetic client diagnostic from route contract test.',
      source: 'window'
    }));
    assertSuccessful(diagnostic, 'client diagnostics POST');
    expect((await diagnostic.json()).id).toEqual(expect.any(Number));

    assertSuccessful(await purgeSourceSnapshots(event('POST', '/api/document-privacy/purge-source-snapshots', {
      retentionDays: 90
    })), 'document privacy purge POST');
  });

  it('exercises browser profile and credential-provider linkage lifecycle without exposing secrets', async () => {
    assertSuccessful(await getBrowserProfiles(event('GET', '/api/browser-profiles')), 'browser profiles GET');
    const missingAccountId = 'api-contract-no-browser-profile';
    assertSuccessful(await disconnectBrowserProfile(event('POST', '/api/browser-profiles/' + missingAccountId, undefined, { accountId: missingAccountId })), 'browser profile disconnect POST');
    const protectedDelete = await deleteBrowserProfile(event('DELETE', '/api/browser-profiles/' + missingAccountId, undefined, { accountId: missingAccountId }));
    expect(protectedDelete.status).toBe(423);
    expect((await protectedDelete.json()).error).toMatch(/vault|authenticate|unlock/i);

    assertSuccessful(await getCredentialProviders(event('GET', '/api/credential-providers')), 'credential providers GET');
    const itemsUrl = new URL('http://127.0.0.1/api/credential-providers/items?provider=bitwarden&query=synthetic');
    const items = await searchCredentialItems({
      locals: { ownerId: 1 },
      params: {},
      url: itemsUrl,
      request: new Request(itemsUrl)
    } as never);
    assertSuccessful(items, 'credential provider item search GET');
    expect((await items.json()).items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'synthetic-vault-item', title: 'Synthetic Lever account' })
    ]));
    expect(routeBoundaries.searchCredentialProviderItems).toHaveBeenCalledWith('bitwarden', 'synthetic', undefined);

    const handoffAccountId = 'api-contract-unlinked-account';
    const handoff = await handoffCredential(event('POST', '/api/credential-providers/handoff', {
      accountId: handoffAccountId,
      confirmed: true
    }));
    expect(handoff.status).toBe(409);
    expect((await handoff.json()).error).toMatch(/linked|password.manager|login/i);

    const platform = listSupportedAccountPlatforms().find((item) => item.id === 'lever');
    if (!platform) throw new Error('The seeded Lever account platform is required for credential-provider API coverage.');
    const account = addConnectedAccount({
      platformId: platform.id,
      displayName: 'API Contract Lever Account',
      status: 'connected'
    });
    const linked = await createCredentialLink(event('POST', '/api/credential-providers/links', {
      accountId: account.id,
      provider: 'bitwarden',
      itemRef: 'api-contract-item-reference',
      itemTitle: 'Synthetic Lever login',
      itemUrl: 'https://jobs.lever.co/api-contract-employer'
    }));
    expect(linked.status).toBe(201);
    expect((await linked.json()).link).not.toHaveProperty('password');
    assertSuccessful(await deleteCredentialLink(event('DELETE', '/api/credential-providers/links/' + account.id, undefined, { accountId: account.id })), 'credential link DELETE');
  });

  it('tests employer directory reads, configuration, and local discovery ingestion', async () => {
    const listed = await getEmployerBoards(event('GET', '/api/employer-boards'));
    assertSuccessful(listed, 'employer boards GET');
    const directory = (await listed.json()) as { boards: Array<{ id: string }> };
    expect(directory.boards.length).toBeGreaterThan(0);
    const boardId = directory.boards[0]!.id;
    assertSuccessful(await patchEmployerBoard(event('PATCH', '/api/employer-boards/' + boardId, { enabled: false }, { id: boardId })), 'employer board PATCH');

    const discovery = await postEmployerDiscoveries(event('POST', '/api/employer-boards/discoveries', {
      candidates: [{
        domain: 'boards.greenhouse.io',
        jobPostingRecords: 17,
        samples: ['https://boards.greenhouse.io/api-contract-employer/jobs/17'],
        files: ['jobs/17']
      }],
      sourceRelease: 'api-positive-contract-fixture'
    }));
    assertSuccessful(discovery, 'employer discoveries POST');
    expect((await discovery.json()).imported).toBe(1);
  });

  it('imports individual and bulk synthetic jobs with valid bearer-token contracts', async () => {
    const headers = { authorization: 'Bearer ' + process.env.MAXER_EXTERNAL_JOB_IMPORT_TOKEN };
    const single = await postExternalJobImport(event('POST', '/api/external/jobs/import', {
      url: 'https://jobs.lever.co/api-contract-employer/single',
      title: 'Synthetic single import',
      employerName: 'Synthetic API Import'
    }, {}, headers));
    expect(single.status).toBe(201);

    const bulk = await postExternalBulkJobImport(event('POST', '/api/external/jobs/import/bulk', {
      jobs: [
        {
          url: 'https://jobs.lever.co/api-contract-employer/bulk-one',
          title: 'Synthetic bulk import one',
          employerName: 'Synthetic API Import'
        },
        {
          url: 'https://jobs.lever.co/api-contract-employer/bulk-two',
          title: 'Synthetic bulk import two',
          employerName: 'Synthetic API Import'
        }
      ]
    }, {}, headers));
    expect(bulk.status).toBe(201);
    expect((await bulk.json()).imported).toBe(2);

    const body = JSON.stringify({
      candidates: [{
        domain: 'boards.greenhouse.io',
        jobPostingRecords: 23,
        samples: ['https://boards.greenhouse.io/api-contract-import/jobs/23'],
        files: []
      }],
      sourceRelease: 'api-contract-wdc-fixture'
    });
    const wdc = await postExternalEmployerDiscoveryImport(event(
      'POST',
      '/api/external/employer-discoveries/import',
      body,
      {},
      { authorization: 'Bearer ' + process.env.MAXER_WDC_IMPORT_TOKEN, 'content-type': 'application/json' }
    ));
    assertSuccessful(wdc, 'external employer discovery import POST');
  });

  it('accepts an authenticated cluster job request and exposes cluster state', async () => {
    const target = 'http://127.0.0.1/api/cluster/jobs';
    const body = JSON.stringify({ limit: 10, filters: { query: 'software' } });
    const headers = makeClusterAuthHeaders(body, target);
    const request = new Request(target, { method: 'POST', headers, body });
    const jobs = await postClusterJobs({
      locals: {},
      params: {},
      url: new URL(target),
      request
    } as never);
    expect(jobs.status).toBe(200);
    const result = await jobs.json() as { jobs: unknown[]; tombstones: unknown[]; sourceTombstones: unknown[] };
    expect(result).toEqual(expect.objectContaining({
      jobs: expect.any(Array),
      tombstones: expect.any(Array),
      sourceTombstones: expect.any(Array)
    }));
    const clusterStatus = await getClusterStatus(event('GET', '/api/cluster/status'));
    expect(clusterStatus.status).toBe(200);
    expect(await clusterStatus.json()).toEqual(expect.objectContaining({ enabled: expect.any(Boolean) }));
  });

  it('accepts signed cluster heartbeats and performs the complete lease lifecycle', async () => {
    const sourceKey = clusterSourceKey('greenhouse', 'https://boards.greenhouse.io/api-contract-employer');
    const heartbeatBody = {
      nodeId: 'api-contract-peer',
      nodeUrl: 'https://api-contract-peer.example.org',
      capacity: 2,
      sources: [{ sourceKey, sourceKind: 'greenhouse' }]
    };
    const heartbeatUrl = 'http://127.0.0.1/api/cluster/heartbeat';
    const heartbeatRaw = JSON.stringify(heartbeatBody);
    const heartbeatRequest = new Request(heartbeatUrl, {
      method: 'POST',
      headers: makeClusterAuthHeaders(heartbeatRaw, heartbeatUrl),
      body: heartbeatRaw
    });
    const heartbeat = await postClusterHeartbeat({
      locals: {}, params: {}, url: new URL(heartbeatUrl), request: heartbeatRequest
    } as never);
    assertSuccessful(heartbeat, 'signed cluster heartbeat POST');
    expect((await heartbeat.json() as { nodes: Array<{ nodeId: string }> }).nodes)
      .toEqual(expect.arrayContaining([expect.objectContaining({ nodeId: 'api-contract-peer' })]));

    const baseLease = { nodeId: 'api-contract-peer', workerId: 'api-contract-worker', sourceKey };
    const postLease = async (payload: Record<string, unknown>) => {
      const target = 'http://127.0.0.1/api/cluster/leases';
      const raw = JSON.stringify(payload);
      const request = new Request(target, {
        method: 'POST',
        headers: makeClusterAuthHeaders(raw, target),
        body: raw
      });
      return postClusterLease({ locals: {}, params: {}, url: new URL(target), request } as never);
    };
    const claim = await postLease({ ...baseLease, action: 'claim' });
    assertSuccessful(claim, 'signed cluster lease claim POST');
    const claimed = await claim.json() as { acquired: boolean; lease: { token: string; generation: number } | null };
    expect(claimed.acquired).toBe(true);
    expect(claimed.lease?.token).toEqual(expect.any(String));
    const fencing = { ...baseLease, token: claimed.lease!.token, generation: claimed.lease!.generation };
    const renewed = await postLease({ ...fencing, action: 'heartbeat' });
    assertSuccessful(renewed, 'signed cluster lease heartbeat POST');
    expect(await renewed.json()).toMatchObject({ acquired: true });
    const released = await postLease({ ...fencing, action: 'release' });
    assertSuccessful(released, 'signed cluster lease release POST');
    expect(await released.json()).toMatchObject({ acquired: true });
  });

  it('exercises the one-time application reply contract and valid missing-resource responses', async () => {
    const id = randomUUID();
    const response = await resolveApplicationReply(event('PATCH', '/api/application-replies/' + id, { action: 'dismiss' }, { id }));
    expect([200, 404, 409]).toContain(response.status);
  });

  it('returns domain-level missing-source responses for schema-valid reusable snippet operations', async () => {
    const id = randomUUID();
    const created = await createResumeSnippet(event('POST', '/api/resume-snippets', {
      sourceEntryId: 'missing-source-entry',
      snippetText: 'A valid reviewed source excerpt.',
      reviewed: true
    }));
    expect([400, 404, 409]).toContain(created.status);
    const refreshed = await refreshResumeSnippet(event('PATCH', '/api/resume-snippets/' + id, { reviewed: true }, { id }));
    expect([404, 409]).toContain(refreshed.status);
    const reused = await reuseResumeSnippet(event('POST', '/api/resume-snippets/' + id + '/reuse', undefined, { id }));
    expect([404, 409]).toContain(reused.status);
  });

  it('updates main search preferences from a valid minimal request', async () => {
    const updated = await putPreferences(event('PUT', '/api/preferences', {
      locationLabel: 'Minneapolis, MN',
      postalCode: '55401',
      radiusMiles: 25,
      employmentTypes: ['fulltime'],
      includeRemote: true,
      includeContract: false,
      minimumPayCents: 3000000
    }));
    assertSuccessful(updated, 'main preferences PUT');
    expect((await updated.json() as { preferences: { locationLabel: string } }).preferences.locationLabel)
      .toBe('Minneapolis, MN');
  });

  it('imports a bearer-authenticated job-alert message using a deterministic posting transport', async () => {
    const response = await postInboundJobAlert(event('POST', '/api/inbound/job-alert', {
      From: 'Maxer Alerts <alerts@example.org>',
      Subject: 'A new synthetic job',
      TextBody: 'Apply here: https://jobs.lever.co/api-contract-employer/job-alert-001'
    }, {}, { authorization: 'Bearer ' + process.env.MAXER_EMAIL_IMPORT_TOKEN }));
    expect(response.status).toBe(201);
    const result = await response.json() as { imported: number; urlCount: number; sender: string };
    expect(result).toMatchObject({ imported: 1, urlCount: 1, sender: 'alerts@example.org' });
    expect(routeBoundaries.importJobPostingFromUrl).toHaveBeenCalledWith(
      'https://jobs.lever.co/api-contract-employer/job-alert-001',
      'Job-alert employer'
    );
  });

  it('dispatches a valid search request to the search service and returns its result', async () => {
    const response = await postSearches(event('POST', '/api/searches', {
      searchQuery: 'software support engineer',
      locationLabel: 'Remote, US'
    }));
    assertSuccessful(response, 'searches POST');
    expect(routeBoundaries.runSearch).toHaveBeenCalledWith({
      searchQuery: 'software support engineer',
      locationLabel: 'Remote, US'
    });
    expect(await response.json()).toMatchObject({ added: 1, jobs: [{ id: 'synthetic-search-result' }] });
  });

  it('refreshes currency rates using a deterministic provider response', async () => {
    assertSuccessful(await getExchangeRates(event('GET', '/api/exchange-rates')), 'exchange rates GET');
    const refreshed = await postExchangeRates(event('POST', '/api/exchange-rates'));
    assertSuccessful(refreshed, 'exchange rates POST');
    const status = (await refreshed.json() as { status: { currencyCount: number; stale: boolean } }).status;
    expect(status.currencyCount).toBeGreaterThanOrEqual(20);
    expect(status.stale).toBe(false);
    expect(routeBoundaries.fetchPinnedPublic).toHaveBeenCalledTimes(1);
  });

  it('completes onboarding with a schema-valid confirmed profile and preferences', async () => {
    const response = await completeOnboarding(event('POST', '/api/onboarding', {
      profile: {
        fullName: 'API Contract Onboarding User',
        email: 'onboarding@example.test',
        phone: '',
        location: 'Minneapolis, MN',
        summary: 'Synthetic profile for onboarding route verification.',
        skills: 'Testing, troubleshooting, documentation',
        experience: '',
        education: '',
        certifications: '',
        city: 'Minneapolis',
        state: 'Minnesota',
        postalCode: '55401',
        country: 'United States',
        linkedinUrl: '',
        portfolioUrl: '',
        githubUrl: '',
        otherLinks: '',
        projects: '',
        volunteerExperience: '',
        awards: '',
        languages: '',
        applicationSource: 'api-contract-test'
      },
      preferences: {
        locationLabel: 'Minneapolis, MN',
        postalCode: '55401',
        radiusMiles: 25,
        employmentTypes: ['fulltime'],
        includeRemote: true,
        preferredWorkArrangement: 'any',
        includeContract: false,
        minimumPayCents: 3000000,
        targetTitles: ['Support Engineer'],
        requiredKeywords: ['support'],
        preferredKeywords: ['troubleshooting'],
        excludedKeywords: [],
        preferredIndustries: ['technology'],
        preferredShifts: ['day'],
        maxCommuteMinutes: 45
      },
      resumeId: null,
      reviewed: true
    }));
    assertSuccessful(response, 'onboarding POST');
    expect(await response.json()).toEqual({ ok: true, completed: true });
  });

  it('rejects a well-formed skill evidence update for an unknown profile skill', async () => {
    const response = await putProfileSkillEvidence(event('PUT', '/api/profile/skill-evidence', {
      skillEntryId: '0'.repeat(64),
      proficiencyLevel: 'working',
      evidenceEntryIds: [],
      reviewed: true
    }));
    expect(response.status).toBe(409);
  });

  it('handles a schema-valid skill confirmation when no repeated unknown skill is suggested', async () => {
    const response = await postSkillConfirmation(event('POST', '/api/profile/skill-confirmations', {
      skill: 'Kubernetes'
    }));
    expect([200, 404, 409]).toContain(response.status);
  });

  it('skips onboarding safely for an authenticated owner', async () => {
    const skipped = await skipOnboarding(event('POST', '/api/onboarding/skip'));
    expect(skipped.status).toBe(200);
    expect(await skipped.json()).toEqual({ ok: true });
  });
});

describe('custom feed API contracts with an intercepted transport', () => {
  it('creates, tests, previews, updates, persists permissions, and removes a feed without public network access', async () => {
    const feedUrl = 'https://feeds.example.org/jobs.json';
    const termsUrl = 'https://feeds.example.org/terms';
    const preview = await testCustomFeed(event('POST', '/api/custom-feeds/test', {
      displayName: 'Synthetic test feed',
      feedUrl,
      feedFormat: 'json'
    }));
    assertSuccessful(preview, 'custom feed test POST');
    expect(feedPreview).toHaveBeenCalledTimes(1);

    const created = await createCustomFeed(event('POST', '/api/custom-feeds', {
      displayName: 'Synthetic API Contract Feed',
      feedUrl,
      feedFormat: 'json',
      permissionBasis: 'terms_of_service',
      termsUrl,
      accessConfirmed: true
    }));
    expect(created.status).toBe(201);
    const feed = (await created.json() as { feed: { id: string } }).feed;
    assertSuccessful(await getCustomFeeds(event('GET', '/api/custom-feeds')), 'custom feeds GET');
    assertSuccessful(await previewCustomFeedRoute(event('GET', '/api/custom-feeds/' + feed.id + '/preview', undefined, { id: feed.id })), 'custom feed preview GET');

    const updated = await patchCustomFeed(event('PATCH', '/api/custom-feeds/' + feed.id, {
      displayName: 'Updated Synthetic Feed',
      enabled: false
    }, { id: feed.id }));
    assertSuccessful(updated, 'custom feed PATCH');
    const permissions = CUSTOM_FEED_CAPABILITIES.map((capability) => ({
      capability,
      usesDefault: false,
      allowed: false
    }));
    assertSuccessful(await putCustomFeedPermissions(event('PUT', '/api/custom-feeds/' + feed.id + '/permissions', {
      permissions
    }, { id: feed.id })), 'custom feed permission PUT');
    assertSuccessful(await deleteCustomFeed(event('DELETE', '/api/custom-feeds/' + feed.id, undefined, { id: feed.id })), 'custom feed DELETE');
  });
});
