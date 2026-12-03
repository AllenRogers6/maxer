import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getDatabase } from './db/index.js';
import { listSourcesPage } from './jobs.js';
import { confirmResumeProfile, saveResumeDocument } from './resumes.js';
import { ownerExists, getSessionOwner, createSession } from './auth.js';
import { GET as authStatus } from '../../routes/api/auth/status/+server.js';
import { POST as setupOwner } from '../../routes/api/auth/setup/+server.js';
import { POST as loginOwner } from '../../routes/api/auth/login/+server.js';
import { POST as logoutOwner } from '../../routes/api/auth/logout/+server.js';
import { GET as listSources, POST as createSource } from '../../routes/api/sources/+server.js';
import { POST as bulkUpdateSources } from '../../routes/api/sources/bulk/+server.js';
import { PATCH as updateSource } from '../../routes/api/sources/[id]/+server.js';
import { GET as sourceHistory } from '../../routes/api/sources/[id]/history/+server.js';
import { GET as getSourcePolicy, PUT as updateSourcePolicy } from '../../routes/api/sources/[id]/policy/+server.js';
import { GET as listJobs, POST as createJob } from '../../routes/api/jobs/+server.js';
import { PATCH as updateDisposition } from '../../routes/api/jobs/[id]/disposition/+server.js';
import { GET as listApplications, POST as createApplication } from '../../routes/api/applications/+server.js';
import { PATCH as updateApplication } from '../../routes/api/applications/[id]/+server.js';
import { POST as createApplicationAdapter } from '../../routes/api/application-adapters/+server.js';
import { PATCH as updateApplicationAdapter } from '../../routes/api/application-adapters/[id]/+server.js';
import { POST as runSearch } from '../../routes/api/searches/+server.js';
import { GET as getPreferences, PUT as savePreferences } from '../../routes/api/preferences/+server.js';
import { GET as getApplicationPreparationPreferences, PUT as saveApplicationPreparationPreferences } from '../../routes/api/preferences/application-preparation/+server.js';
import { GET as getSchedule, PUT as saveSchedule } from '../../routes/api/schedule/+server.js';
import { GET as exportData } from '../../routes/api/data/export/+server.js';
import { POST as deleteData } from '../../routes/api/data/delete/+server.js';
import { getApplicationPreparationReview } from './application-preparation.js';

const originalDataDirectory = process.env.MAXER_DATA_DIR;
let testDirectory: string | undefined;
const testPassword = 'maxer-api-integration-password';

function requestEvent(
  method: string,
  path: string,
  options: { ownerId?: number | null; body?: unknown; malformed?: boolean; params?: Record<string, string>; cookies?: Map<string, string> } = {}
): { event: never; cookies: Map<string, string> } {
  const cookies = options.cookies ?? new Map<string, string>();
  const requestInit: RequestInit = { method };
  if (options.body !== undefined || options.malformed) {
    requestInit.headers = { 'content-type': 'application/json' };
    requestInit.body = options.malformed ? '{' : JSON.stringify(options.body);
  }
  const url = new URL(path, 'http://127.0.0.1:4173');
  const event = {
    locals: { ownerId: options.ownerId === undefined ? 1 : options.ownerId },
    request: new Request(url, requestInit),
    params: options.params ?? {},
    url,
    cookies: {
      get: (name: string) => cookies.get(name),
      set: (name: string, value: string) => cookies.set(name, value),
      delete: (name: string) => cookies.delete(name)
    }
  };
  return { event: event as never, cookies };
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return await response.json() as Record<string, unknown>;
}

beforeAll(() => {
  testDirectory = mkdtempSync(join(tmpdir(), 'maxer-api-integration-'));
  process.env.MAXER_DATA_DIR = testDirectory;
  getDatabase();
});

afterAll(() => {
  getDatabase().sqlite.close();
  if (originalDataDirectory === undefined) delete process.env.MAXER_DATA_DIR;
  else process.env.MAXER_DATA_DIR = originalDataDirectory;
  if (testDirectory) rmSync(testDirectory, { recursive: true, force: true });
});

describe('authenticated API contracts and persistence', () => {
  it('validates first-run setup, creates a local owner, and reports authentication state', async () => {
    expect(ownerExists()).toBe(false);
    const before = await authStatus(requestEvent('GET', '/api/auth/status', { ownerId: null }).event);
    expect(await readJson(before)).toEqual({ initialized: false, authenticated: false });

    const invalid = await setupOwner(requestEvent('POST', '/api/auth/setup', { ownerId: null, body: { password: 'short' } }).event);
    expect(invalid.status).toBe(400);

    const cookieContext = requestEvent('POST', '/api/auth/setup', { ownerId: null, body: { password: testPassword, confirmPassword: testPassword } });
    const created = await setupOwner(cookieContext.event);
    expect(created.status).toBe(200);
    expect(cookieContext.cookies.get('maxer_session')).toBeTruthy();
    expect(ownerExists()).toBe(true);

    const authenticated = await authStatus(requestEvent('GET', '/api/auth/status', { ownerId: 1 }).event);
    expect(await readJson(authenticated)).toEqual({ initialized: true, authenticated: true });
    const repeatedSetup = await setupOwner(requestEvent('POST', '/api/auth/setup', { ownerId: null, body: { password: testPassword } }).event);
    expect(repeatedSetup.status).toBe(409);
  });

  it('enforces authorization and validates source, job, application, preference, schedule, search, and history APIs', async () => {
    const unauthorized = await listSources(requestEvent('GET', '/api/sources', { ownerId: null }).event);
    expect(unauthorized.status).toBe(401);
    const malformed = await createSource(requestEvent('POST', '/api/sources', { malformed: true }).event);
    expect(malformed.status).toBe(400);

    const loginFailure = await loginOwner(requestEvent('POST', '/api/auth/login', { ownerId: null, body: { password: 'wrong password' } }).event);
    expect(loginFailure.status).toBe(401);
    const previousSession = createSession();
    const loginCookies = new Map([['maxer_session', previousSession]]);
    const loginContext = requestEvent('POST', '/api/auth/login', {
      ownerId: null,
      body: { password: testPassword },
      cookies: loginCookies
    });
    const login = await loginOwner(loginContext.event);
    expect(login.status).toBe(200);
    const sessionToken = loginContext.cookies.get('maxer_session');
    expect(sessionToken).toBeTruthy();
    expect(sessionToken).not.toBe(previousSession);
    expect(getSessionOwner(previousSession)).toBeNull();
    expect(getSessionOwner(sessionToken)).toBe(1);
    const sessionHash = createHash('sha256').update(sessionToken!).digest('hex');
    getDatabase().sqlite.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(new Date(Date.now() - 31 * 60 * 1000).toISOString(), sessionHash);
    expect(getSessionOwner(sessionToken)).toBeNull();

    const sourceList = await listSources(requestEvent('GET', '/api/sources').event);
    const initialSources = (await readJson(sourceList)).sources as Array<{ id: string; kind: string }>;
    expect(initialSources.map((source) => source.kind).toSorted()).toEqual(['jobicy', 'remoteok']);

    const firstSourcePage = listSourcesPage({ page: 1, pageSize: 1 });
    const secondSourcePage = listSourcesPage({ page: 2, pageSize: 1 });
    expect(firstSourcePage).toMatchObject({ total: 2, configuredTotal: 2, page: 1, pageSize: 1, pageCount: 2 });
    expect(secondSourcePage).toMatchObject({ total: 2, configuredTotal: 2, page: 2, pageSize: 1, pageCount: 2 });
    expect(firstSourcePage.sources).toHaveLength(1);
    expect(secondSourcePage.sources).toHaveLength(1);
    expect(firstSourcePage.sources[0]?.id).not.toBe(secondSourcePage.sources[0]?.id);
    for (const source of initialSources) {
      expect((await updateSource(requestEvent('PATCH', '/api/sources/' + source.id, {
        body: { enabled: false }, params: { id: source.id }
      }).event)).status).toBe(200);
    }

    const disabledRemoteOk = listSourcesPage({ query: 'remoteok', status: 'disabled', page: 1, pageSize: 10 });
    expect(disabledRemoteOk.total).toBe(1);
    expect(disabledRemoteOk.sources[0]?.kind).toBe('remoteok');
    expect(disabledRemoteOk.enabledTotal).toBe(0);
    const invalidSource = await createSource(requestEvent('POST', '/api/sources', { body: { kind: 'unsupported', displayName: '', identifier: 'bad id' } }).event);
    expect(invalidSource.status).toBe(400);
    const sourceResponse = await createSource(requestEvent('POST', '/api/sources', { body: { kind: 'greenhouse', displayName: 'API Test Employer', identifier: 'api-test-employer' } }).event);
    expect(sourceResponse.status).toBe(201);
    const sourceId = String((await readJson(sourceResponse)).id);
    const policyResponse = await getSourcePolicy(requestEvent('GET', '/api/sources/' + sourceId + '/policy', { params: { id: sourceId } }).event);
    expect(policyResponse.status).toBe(200);
    const initialPolicy = (await readJson(policyResponse)).policy as {
      status: string;
      capabilities: Array<{ capability: string; allowed: boolean; usesDefault: boolean }>;
    };
    expect(initialPolicy.status).toBe('unreviewed');
    expect(initialPolicy.capabilities.every((item) => item.allowed && item.usesDefault)).toBe(true);
    const policyUpdate = await updateSourcePolicy(requestEvent('PUT', '/api/sources/' + sourceId + '/policy', {
      params: { id: sourceId },
      body: {
        status: 'approved',
        evidenceUrl: 'https://permissions.example.test/greenhouse',
        termsUrl: 'https://permissions.example.test/terms',
        attributionText: 'Employer listing attribution.',
        retentionDays: 90,
        requestsPerMinute: 8,
        maxPages: 1,
        reviewNotes: 'API integration policy fixture.',
        capabilities: initialPolicy.capabilities.map((item) => ({
          capability: item.capability,
          allowed: true,
          permissionBasis: 'written_authorization',
          evidenceUrl: 'https://permissions.example.test/greenhouse'
        }))
      }
    }).event);
    expect(policyUpdate.status).toBe(200);
    expect((await readJson(policyUpdate)).policy).toMatchObject({
      status: 'approved',
      capabilities: initialPolicy.capabilities.map((item) => expect.objectContaining({ capability: item.capability, allowed: true }))
    });

    const bulkEnabled = await bulkUpdateSources(requestEvent('POST', '/api/sources/bulk', { body: { enabled: true } }).event);
    expect(bulkEnabled.status).toBe(200);
    expect(await readJson(bulkEnabled)).toMatchObject({ enabled: true, total: 3 });
    const afterBulkEnable = (await readJson(await listSources(requestEvent('GET', '/api/sources').event))).sources as Array<{ id: string; enabled: boolean }>;
    expect(afterBulkEnable).toHaveLength(3);
    expect(afterBulkEnable.find((source) => source.id === sourceId)?.enabled).toBe(true);

    const bulkDisabled = await bulkUpdateSources(requestEvent('POST', '/api/sources/bulk', { body: { enabled: false } }).event);
    expect(bulkDisabled.status).toBe(200);
    expect(await readJson(bulkDisabled)).toMatchObject({ enabled: false, total: 3 });
    const afterBulkDisable = (await readJson(await listSources(requestEvent('GET', '/api/sources').event))).sources as Array<{ enabled: boolean }>;
    expect(afterBulkDisable.every((source) => !source.enabled)).toBe(true);
    const adapterCreated = await createApplicationAdapter(requestEvent('POST', '/api/application-adapters', { body: {
      platformId: 'greenhouse', employerName: 'API Permission Employer', host: 'job-boards.greenhouse.io',
      evidenceUrl: 'https://example.com/terms', permissionNotes: 'Written permission to test employer application assistance.',
      capabilities: ['open'], inheritPermissionDefaults: false, permissionConfirmed: true, maxDailySubmissions: 4, maxConcurrency: 1
    } }).event);
    expect(adapterCreated.status).toBe(201);
    const createdAdapterBody = await readJson(adapterCreated);
    const adapterId = String((createdAdapterBody.adapter as { id: string }).id);
    const adapterUpdated = await updateApplicationAdapter(requestEvent('PATCH', '/api/application-adapters/' + adapterId, {
      params: { id: adapterId }, body: {
        platformId: 'greenhouse', employerName: 'API Permission Employer', host: 'job-boards.greenhouse.io',
        evidenceUrl: 'https://example.com/terms', permissionNotes: 'Reconfirmed written permission for application assistance.',
        capabilities: ['open', 'autofill'], inheritPermissionDefaults: false, permissionConfirmed: true, maxDailySubmissions: 6, maxConcurrency: 2
      }
    }).event);
    expect(adapterUpdated.status).toBe(200);
    expect(await readJson(adapterUpdated)).toMatchObject({ adapter: { id: adapterId, employerName: 'API Permission Employer', permissionStatus: 'approved', allowedCapabilities: ['open', 'autofill'], maxDailySubmissions: 6, maxConcurrency: 2 } });
    const duplicateSource = await createSource(requestEvent('POST', '/api/sources', { body: { kind: 'greenhouse', displayName: 'Duplicate Employer', identifier: 'API-TEST-EMPLOYER' } }).event);
    expect(duplicateSource.status).toBe(409);
    expect((await updateSource(requestEvent('PATCH', '/api/sources/' + sourceId, { body: { enabled: false }, params: { id: sourceId } }).event)).status).toBe(200);
    expect((await updateSource(requestEvent('PATCH', '/api/sources/missing', { body: { enabled: true }, params: { id: 'missing' } }).event)).status).toBe(404);
    expect((await sourceHistory(requestEvent('GET', '/api/sources/' + sourceId + '/history?before=invalid', { params: { id: sourceId } }).event)).status).toBe(400);
    expect((await sourceHistory(requestEvent('GET', '/api/sources/missing/history', { params: { id: 'missing' } }).event)).status).toBe(404);

    const invalidJob = await createJob(requestEvent('POST', '/api/jobs', { body: { title: 'Invalid URL', employerName: 'Example', url: 'http://example.com/job' } }).event);
    expect(invalidJob.status).toBe(400);
    const jobResponse = await createJob(requestEvent('POST', '/api/jobs', { body: {
      title: 'API Integration Associate',
      employerName: 'API Test Employer',
      locationText: 'Bloomington, MN',
      url: 'https://example.com/jobs/api-integration'
    } }).event);
    expect(jobResponse.status).toBe(201);
    const jobId = String((await readJson(jobResponse)).id);
    expect((await readJson(await listJobs(requestEvent('GET', '/api/jobs').event))).jobs).toHaveLength(1);
    const defaultPreferences = (await readJson(await getPreferences(requestEvent('GET', '/api/preferences').event))).preferences as Record<string, unknown>;
    expect(defaultPreferences.autoTailorApplications).toBe(false);
    expect(defaultPreferences.browserHeadless).toBe(false);
    expect(defaultPreferences.browserChannel).toBe('chromium');
    expect(defaultPreferences.browserTorEnabled).toBe(false);
    expect(defaultPreferences.browserTorPort).toBe(9050);
    expect(defaultPreferences.autoUseReviewedApplicationAnswers).toBe(false);
    expect(defaultPreferences.sessionIdleTimeoutMinutes).toBe(30);
    expect(defaultPreferences.vaultIdleTimeoutMinutes).toBe(5);
    expect((await updateDisposition(requestEvent('PATCH', '/api/jobs/' + jobId + '/disposition', { params: { id: jobId }, body: { state: 'invalid' } }).event)).status).toBe(400);
    expect((await updateDisposition(requestEvent('PATCH', '/api/jobs/' + jobId + '/disposition', { params: { id: jobId }, body: { state: 'saved' } }).event)).status).toBe(200);
    expect((await updateDisposition(requestEvent('PATCH', '/api/jobs/missing/disposition', { params: { id: 'missing' }, body: { state: 'hidden' } }).event)).status).toBe(404);

    expect((await createApplication(requestEvent('POST', '/api/applications', { body: { jobId: 'not-a-uuid' } }).event)).status).toBe(400);
    const applicationResponse = await createApplication(requestEvent('POST', '/api/applications', { body: { jobId } }).event);
    expect(applicationResponse.status).toBe(201);
    const applicationBody = await readJson(applicationResponse);
    expect(applicationBody).not.toHaveProperty('autoTailoring');
    const applicationId = String(applicationBody.id);
    const duplicateApplicationResponse = await createApplication(requestEvent('POST', '/api/applications', { body: { jobId } }).event);
    expect(duplicateApplicationResponse.status).toBe(200);
    expect(await readJson(duplicateApplicationResponse)).toMatchObject({ id: applicationId, existing: true });
    const batchJobResponse = await createJob(requestEvent('POST', '/api/jobs', { body: {
      title: 'Batch Integration Analyst', employerName: 'Batch Test Employer', locationText: 'Remote', url: 'https://example.com/jobs/batch-integration'
    } }).event);
    expect(batchJobResponse.status).toBe(201);
    const batchJobId = String((await readJson(batchJobResponse)).id);
    const batchResponse = await createApplication(requestEvent('POST', '/api/applications', { body: { jobIds: [jobId, batchJobId] } }).event);
    expect(batchResponse.status).toBe(201);
    expect(await readJson(batchResponse)).toMatchObject({ createdCount: 1, existingCount: 1, applications: expect.arrayContaining([
      expect.objectContaining({ id: applicationId, jobId, existing: true }),
      expect.objectContaining({ jobId: batchJobId, existing: false })
    ]) });
    const resume = saveResumeDocument(
      'integration-resume.pdf',
      'application/pdf',
      Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\n%%EOF\n')
    );
    confirmResumeProfile(resume.id, {
      fullName: 'API Test Candidate', email: 'candidate@example.com', phone: '', location: '',
      summary: '', skills: '', experience: '', education: '', certifications: ''
    });
    const saveAutoTailoringPreference = await saveApplicationPreparationPreferences(requestEvent('PUT', '/api/preferences/application-preparation', {
      body: { autoTailorApplications: true, browserHeadless: true, browserChannel: 'chrome', browserTorEnabled: true, browserTorPort: 9150, autoUseReviewedApplicationAnswers: true }
    }).event);
    expect(saveAutoTailoringPreference.status).toBe(200);
    expect((await readJson(saveAutoTailoringPreference)).preferences).toMatchObject({
      autoTailorApplications: true,
      browserHeadless: true,
      browserChannel: 'chrome',
      browserTorEnabled: true,
      browserTorPort: 9150,
      autoUseReviewedApplicationAnswers: true,
      browserDebugEnabled: false
    });
    const enableBrowserDebugPreference = await saveApplicationPreparationPreferences(requestEvent('PUT', '/api/preferences/application-preparation', {
      body: { autoTailorApplications: true, browserHeadless: true, autoUseReviewedApplicationAnswers: true, browserDebugEnabled: true }
    }).event);
    expect(enableBrowserDebugPreference.status).toBe(200);
    expect(((await readJson(enableBrowserDebugPreference)).preferences as Record<string, unknown>).browserDebugEnabled).toBe(true);
    const legacyApplicationPreparationPreference = await saveApplicationPreparationPreferences(requestEvent('PUT', '/api/preferences/application-preparation', {
      body: { autoTailorApplications: true, browserHeadless: true, autoUseReviewedApplicationAnswers: true }
    }).event);
    expect(legacyApplicationPreparationPreference.status).toBe(200);
    const legacyPreferences = await readJson(legacyApplicationPreparationPreference);
    expect((legacyPreferences.preferences as Record<string, unknown>).browserDebugEnabled).toBe(true);
    expect((legacyPreferences.preferences as Record<string, unknown>).browserChannel).toBe('chrome');
    expect((legacyPreferences.preferences as Record<string, unknown>).browserTorEnabled).toBe(true);
    expect((legacyPreferences.preferences as Record<string, unknown>).browserTorPort).toBe(9150);
    const reloadedApplicationPreparationPreferences = await getApplicationPreparationPreferences(
      requestEvent('GET', '/api/preferences/application-preparation').event
    );
    expect(reloadedApplicationPreparationPreferences.status).toBe(200);
    expect((await readJson(reloadedApplicationPreparationPreferences)).preferences).toMatchObject({
      autoTailorApplications: true,
      browserHeadless: true,
      browserChannel: 'chrome',
      browserTorEnabled: true,
      browserTorPort: 9150,
      autoUseReviewedApplicationAnswers: true,
      browserDebugEnabled: true
    });
    const saveIdleTimeoutPreferences = await savePreferences(requestEvent('PUT', '/api/preferences', {
      body: { ...defaultPreferences, sessionIdleTimeoutMinutes: 0, vaultIdleTimeoutMinutes: 10 }
    }).event);
    expect(saveIdleTimeoutPreferences.status).toBe(200);
    expect((await readJson(saveIdleTimeoutPreferences)).preferences).toMatchObject({
      autoTailorApplications: true,
      browserHeadless: true,
      browserChannel: 'chrome',
      autoUseReviewedApplicationAnswers: true,
      sessionIdleTimeoutMinutes: 0,
      vaultIdleTimeoutMinutes: 10
    });
    const idleDisabledToken = createSession();
    const idleDisabledHash = createHash('sha256').update(idleDisabledToken).digest('hex');
    getDatabase().sqlite.prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?').run(new Date(Date.now() - 60 * 60 * 1000).toISOString(), idleDisabledHash);
    expect(getSessionOwner(idleDisabledToken)).toBe(1);
    const absoluteExpiryToken = createSession();
    const absoluteExpiryHash = createHash('sha256').update(absoluteExpiryToken).digest('hex');
    getDatabase().sqlite.prepare('UPDATE sessions SET expires_at = ? WHERE token_hash = ?').run(new Date(Date.now() - 1).toISOString(), absoluteExpiryHash);
    expect(getSessionOwner(absoluteExpiryToken)).toBeNull();
    const autoTailorJobResponse = await createJob(requestEvent('POST', '/api/jobs', { body: { title: 'Auto Tailoring Associate', employerName: 'Auto Tailoring Employer', locationText: 'Minneapolis, MN', url: 'https://example.com/jobs/auto-tailoring' } }).event);
    expect(autoTailorJobResponse.status).toBe(201);
    const autoTailorJobId = String((await readJson(autoTailorJobResponse)).id);
    const autoApplicationResponse = await createApplication(requestEvent('POST', '/api/applications', { body: { jobId: autoTailorJobId } }).event);
    expect(autoApplicationResponse.status).toBe(201);
    const autoApplicationBody = await readJson(autoApplicationResponse);
    const autoApplicationId = String(autoApplicationBody.id);
    const autoTailoring = autoApplicationBody.autoTailoring as { id: string; status: string; generated: boolean };
    expect(autoTailoring).toMatchObject({ status: 'confirmed', generated: true });
    const autoPreparation = getApplicationPreparationReview(autoApplicationId);
    expect(autoPreparation.selection.tailoringId).toBe(autoTailoring.id);
    expect(autoPreparation.missing).not.toContain('Confirm the selected tailored resume.');
    getDatabase().sqlite.prepare('UPDATE applications SET selected_resume_id = ? WHERE id = ?').run(resume.id, applicationId);
    const applicationsAfterAutoTailoring = (await readJson(await listApplications(requestEvent('GET', '/api/applications').event))).applications as Array<{ id: string }>;
    expect(applicationsAfterAutoTailoring).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: applicationId }),
      expect.objectContaining({ id: autoApplicationId })
    ]));
    expect((await updateApplication(requestEvent('PATCH', '/api/applications/' + applicationId, { params: { id: applicationId }, body: {} }).event)).status).toBe(400);
    const incompleteChecklist = {
      jobDetailsVerified: false,
      applicationUrlVerified: false,
      contactDetailsVerified: false,
      resumeAccuracyVerified: false,
      qualificationsVerified: false,
      tailoredResumeReviewed: false,
      coverLetterReviewedOrNotRequired: false,
      attachmentsPrepared: false,
      screeningAnswersVerified: false,
      employerInstructionsReviewed: false
    };
    const completeChecklist = Object.fromEntries(Object.keys(incompleteChecklist).map((key) => [key, true]));
    expect((await updateApplication(requestEvent('PATCH', '/api/applications/' + applicationId, {
      params: { id: applicationId }, body: { status: 'ready' }
    }).event)).status).toBe(409);
    expect((await updateApplication(requestEvent('PATCH', '/api/applications/' + applicationId, {
      params: { id: applicationId }, body: { preparationChecklist: incompleteChecklist, finalReview: true }
    }).event)).status).toBe(200);
    expect((await updateApplication(requestEvent('PATCH', '/api/applications/' + applicationId, {
      params: { id: applicationId }, body: { preparationChecklist: completeChecklist, finalReview: true }
    }).event)).status).toBe(200);
    let applicationList = await readJson(await listApplications(requestEvent('GET', '/api/applications').event));
    expect(applicationList.applications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: applicationId, status: 'ready', finalReviewedAt: expect.any(String), preparationChecklist: completeChecklist })
    ]));
    const revisedChecklist = { ...completeChecklist, resumeAccuracyVerified: false };
    expect((await updateApplication(requestEvent('PATCH', '/api/applications/' + applicationId, {
      params: { id: applicationId }, body: { preparationChecklist: revisedChecklist }
    }).event)).status).toBe(200);
    applicationList = await readJson(await listApplications(requestEvent('GET', '/api/applications').event));
    expect(applicationList.applications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: applicationId, status: 'ready', finalReviewedAt: expect.any(String), preparationChecklist: revisedChecklist })
    ]));
    expect((await updateApplication(requestEvent('PATCH', '/api/applications/' + applicationId, {
      params: { id: applicationId },
      body: { status: 'applied', followUpAt: '2026-11-12T15:00:00.000Z', notes: 'API integration note.' }
    }).event)).status).toBe(200);
    applicationList = await readJson(await listApplications(requestEvent('GET', '/api/applications').event));
    expect(applicationList.applications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: applicationId, status: 'applied', notes: 'API integration note.', finalReviewedAt: expect.any(String) })
    ]));

    expect((await getPreferences(requestEvent('GET', '/api/preferences').event)).status).toBe(200);
    const invalidPreferences = await savePreferences(requestEvent('PUT', '/api/preferences', { body: { radiusMiles: 0 } }).event);
    expect(invalidPreferences.status).toBe(400);
    const preferencesResponse = await savePreferences(requestEvent('PUT', '/api/preferences', { body: {
      locationLabel: 'Bloomington, MN', postalCode: '55420', radiusMiles: 25,
      employmentTypes: ['fulltime'], includeRemote: false, includeContract: false, minimumPayCents: 2000
    } }).event);
    expect(preferencesResponse.status).toBe(200);
    expect((await readJson(await getPreferences(requestEvent('GET', '/api/preferences').event))).preferences).toMatchObject({
      autoTailorApplications: true,
      browserHeadless: true,
      autoUseReviewedApplicationAnswers: true
    });
    expect((await readJson(preferencesResponse)).preferences).toMatchObject({ postalCode: '55420', minimumPayCents: 2000 });

    expect((await getSchedule(requestEvent('GET', '/api/schedule').event)).status).toBe(200);
    expect((await saveSchedule(requestEvent('PUT', '/api/schedule', { body: { enabled: true, intervalMinutes: 5 } }).event)).status).toBe(400);
    expect((await saveSchedule(requestEvent('PUT', '/api/schedule', { body: { enabled: true, intervalMinutes: 360 } }).event)).status).toBe(200);

    const search = await runSearch(requestEvent('POST', '/api/searches').event);
    expect(search.status).toBe(200);
    expect(await readJson(search)).toMatchObject({ status: 'completed', sourceCount: 1, errorCount: 0 });

    const now = new Date().toISOString();
    getDatabase().sqlite.prepare(`
      INSERT INTO source_health_events (source_configuration_id, status, started_at, completed_at, duration_ms, jobs_returned)
      VALUES (?, 'success', ?, ?, 45, 2)
    `).run(sourceId, now, now);
    const historyResponse = await sourceHistory(requestEvent('GET', '/api/sources/' + sourceId + '/history', { params: { id: sourceId } }).event);
    expect(await readJson(historyResponse)).toMatchObject({
      hasMore: false,
      events: [expect.objectContaining({ status: 'success', durationMs: 45, jobsReturned: 2 })]
    });

    const exported = await exportData(requestEvent('GET', '/api/data/export').event);
    expect(exported.status).toBe(200);
    expect(exported.headers.get('content-disposition')).toContain('attachment; filename="maxer-export-');
    const archive = await readJson(exported);
    expect(archive.format).toBe('maxer-data-export');
    const exportedData = archive.data as {
      job_postings: unknown[];
      applications: unknown[];
      source_health_events: unknown[];
    };
    expect(exportedData.job_postings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: jobId }),
      expect.objectContaining({ id: autoTailorJobId })
    ]));
    expect(exportedData.applications).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: applicationId, notes: 'API integration note.' }),
      expect.objectContaining({ id: autoApplicationId })
    ]));
    expect(exportedData.source_health_events).toEqual(expect.arrayContaining([
      expect.objectContaining({ status: 'success' })
    ]));

    const unauthorizedExport = await exportData(requestEvent('GET', '/api/data/export', { ownerId: null }).event);
    expect(unauthorizedExport.status).toBe(401);
    const unauthorizedDeletion = await deleteData(requestEvent('POST', '/api/data/delete', {
      ownerId: null,
      body: { password: testPassword, confirmation: 'DELETE' }
    }).event);
    expect(unauthorizedDeletion.status).toBe(401);
    const logoutContext = requestEvent('POST', '/api/auth/logout', { cookies: loginContext.cookies });
    expect((await logoutOwner(logoutContext.event)).status).toBe(200);
    expect(getSessionOwner(sessionToken)).toBeNull();
  }, 30000);

  it('requires password and confirmation for deletion, then resets the workspace', async () => {
    const incorrectPassword = await deleteData(requestEvent('POST', '/api/data/delete', {
      body: { password: 'incorrect password', confirmation: 'DELETE' }
    }).event);
    expect(incorrectPassword.status).toBe(401);

    const missingConfirmation = await deleteData(requestEvent('POST', '/api/data/delete', {
      body: { password: testPassword, confirmation: 'delete' }
    }).event);
    expect(missingConfirmation.status).toBe(400);

    const deletionContext = requestEvent('POST', '/api/data/delete', {
      body: { password: testPassword, confirmation: 'DELETE' }
    });
    const deleted = await deleteData(deletionContext.event);
    expect(deleted.status).toBe(200);
    expect(deletionContext.cookies.has('maxer_session')).toBe(false);
    const deletionResult = await readJson(deleted);
    expect(deletionResult.ok).toBe(true);
    expect(typeof deletionResult.storageCompacted).toBe('boolean');
    expect(ownerExists()).toBe(false);
    expect((await readJson(await authStatus(requestEvent('GET', '/api/auth/status', { ownerId: null }).event))).initialized).toBe(false);
    const counts = getDatabase().sqlite.prepare('SELECT COUNT(*) AS count FROM job_postings').get() as { count: number };
    expect(counts.count).toBe(0);
  });
});
