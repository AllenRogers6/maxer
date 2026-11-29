import { expect, test } from '@playwright/test';

const password = 'maxer-cross-feature-e2e-password';
const sameOriginHeaders = { origin: 'http://127.0.0.1:4173' };

test.afterEach(async ({ page }) => {
  const status = await page.request.get('/api/auth/status');
  if (!status.ok()) return;
  const state = await status.json() as { initialized: boolean; authenticated: boolean };
  if (!state.initialized || !state.authenticated) return;
  const deleted = await page.request.post('/api/data/delete', {
    headers: sameOriginHeaders,
    data: { password, confirmation: 'DELETE' }
  });
  expect(deleted.status(), 'cross-feature workspace cleanup').toBe(200);
});

test('cross-feature journey connects jobs, recommendations, permissions, notifications, and progress', async ({ page }) => {
  test.setTimeout(120_000);
  await page.context().clearCookies();
  const authState = await page.request.get('/api/auth/status');
  expect(authState.status()).toBe(200);
  expect(await authState.json()).toEqual({ initialized: false, authenticated: false });

  await page.goto('/welcome');
  await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
  await page.goto('/?setup=account');
  await expect(page.getByRole('heading', { name: 'Set up Maxer' })).toBeVisible();
  await page.getByLabel('Create a password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create local account' }).click();
  await page.waitForURL('**/onboarding');
  await page.getByLabel('Full name').fill('Cross Feature Test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Search location').fill('Bloomington, MN');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('I reviewed these details and confirm they accurately represent my profile and job-search preferences.').check();
  await page.getByRole('button', { name: 'Finish setup and open Maxer' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  const localAiSetup = page.getByRole('dialog', { name: 'Set up private, on-device AI' });
  if (await localAiSetup.isVisible()) await localAiSetup.getByRole('button', { name: 'Not now' }).click();

  const goalResponse = await page.request.get('/api/progress');
  expect(goalResponse.status()).toBe(200);
  const initialProgress = await goalResponse.json() as {
    progress: {
      goals: Array<{ period: string; metric: string; target: number }>;
      reminders: { enabled: boolean; frequency: 'daily' | 'weekly' | 'monthly'; time: string; timezone: string };
    };
  };
  const configuredGoals = initialProgress.progress.goals.map((goal) => ({
    period: goal.period,
    metric: goal.metric,
    target: goal.period === 'weekly' && goal.metric === 'saved_jobs' ? 1 : 50
  }));
  const configured = await page.request.put('/api/progress', {
    headers: sameOriginHeaders,
    data: {
      goals: configuredGoals,
      reminders: { ...initialProgress.progress.reminders, enabled: false }
    }
  });
  expect(configured.status()).toBe(200);

  const jobResponse = await page.request.post('/api/jobs', {
    headers: sameOriginHeaders,
    data: {
      title: 'Cross Feature Support Specialist',
      employerName: 'Journey Test Employer',
      locationText: 'Bloomington, MN',
      url: 'https://jobs.cross-feature-fixture.example.com/cross-feature-support',
      descriptionText: 'Help customers troubleshoot software, document support requests, and resolve technical problems.'
    }
  });
  expect(jobResponse.status()).toBe(201);
  const job = await jobResponse.json() as { id: string };
  expect(job.id).toMatch(/^[0-9a-f-]{36}$/i);

  const sessionId = '00000000-0000-4000-8000-000000000021';
  const impressionId = '00000000-0000-4000-8000-000000000022';
  const recommendationEvents = await page.request.post('/api/recommendations/events', {
    headers: sameOriginHeaders,
    data: {
      events: [
        { jobId: job.id, eventType: 'impression', section: 'cross-feature', position: 1, recommendationScore: 91, sessionId, impressionId, featureVector: { role: 0.9 }, dwellSeconds: 5 },
        { jobId: job.id, eventType: 'click', section: 'cross-feature', position: 1, recommendationScore: 91, sessionId, impressionId, dwellSeconds: 12 }
      ]
    }
  });
  expect(recommendationEvents.status()).toBe(202);
  const analytics = await page.request.get('/api/recommendations/analytics?days=30');
  expect(analytics.status()).toBe(200);

  const feedbackJobResponse = await page.request.post('/api/jobs', {
    headers: sameOriginHeaders,
    data: {
      title: 'Cross Feature Operations Assistant',
      employerName: 'Feedback Test Employer',
      locationText: 'Bloomington, MN',
      url: 'https://jobs.cross-feature-fixture.example.com/cross-feature-operations',
      descriptionText: 'Support daily office operations and maintain customer records.'
    }
  });
  expect(feedbackJobResponse.status()).toBe(201);
  const feedbackJob = await feedbackJobResponse.json() as { id: string };
  const feedback = await page.request.post('/api/recommendations/feedback', {
    headers: sameOriginHeaders,
    data: { jobId: feedbackJob.id, reason: 'wrong_company' }
  });
  expect(feedback.status()).toBe(202);

  const saved = await page.request.patch('/api/jobs/' + job.id + '/disposition', {
    headers: sameOriginHeaders,
    data: { state: 'saved' }
  });
  expect(saved.status()).toBe(200);

  const notificationResponse = await page.request.get('/api/notifications?unread=1');
  expect(notificationResponse.status()).toBe(200);
  const notificationPayload = await notificationResponse.json() as {
    notifications: Array<{ id: string; title: string; readAt: string | null; href: string | null }>;
  };
  const achievement = notificationPayload.notifications.find((item) => item.title.includes('Achievement unlocked'));
  const goalCompletion = notificationPayload.notifications.find((item) => item.title === 'Weekly goal completed');
  expect(achievement).toBeTruthy();
  expect(goalCompletion).toBeTruthy();
  expect(achievement?.href).toBe('/progress');
  const markRead = await page.request.patch('/api/notifications/' + achievement!.id, { headers: sameOriginHeaders, data: { read: true } });
  expect(markRead.status()).toBe(200);
  const unreadAgain = await page.request.get('/api/notifications?unread=1');
  const unreadPayload = await unreadAgain.json() as { notifications: Array<{ id: string }> };
  expect(unreadPayload.notifications.some((item) => item.id === achievement!.id)).toBe(false);

  const sourceResponse = await page.request.post('/api/sources', {
    headers: sameOriginHeaders,
    data: {
      kind: 'detect_url',
      displayName: 'Cross Feature Board',
      url: 'https://boards.greenhouse.io/cross-feature-board/jobs/123'
    }
  });
  expect(sourceResponse.status()).toBe(201);
  const source = await sourceResponse.json() as { id: string; enabled: boolean };
  expect(source.enabled).toBe(false);

  const policyResponse = await page.request.get('/api/sources/' + source.id + '/policy');
  expect(policyResponse.status()).toBe(200);
  const initialPolicy = (await policyResponse.json()).policy as {
    capabilities: Array<{ capability: string }>;
  };
  const restrictedPolicy = await page.request.put('/api/sources/' + source.id + '/policy', {
    headers: sameOriginHeaders,
    data: {
      status: 'restricted',
      evidenceUrl: null,
      termsUrl: null,
      attributionText: null,
      retentionDays: 30,
      requestsPerMinute: 20,
      maxPages: 5,
      reviewNotes: 'Restricted by the E2E permission review.',
      approvalExpiresAt: null,
      capabilities: initialPolicy.capabilities.map((item) => ({
        capability: item.capability,
        allowed: false,
        usesDefault: false,
        permissionBasis: null,
        evidenceUrl: null
      }))
    }
  });
  expect(restrictedPolicy.status()).toBe(200);
  const rereadPolicy = await page.request.get('/api/sources/' + source.id + '/policy');
  expect((await rereadPolicy.json()).policy.status).toBe('restricted');

  const invalidCareerResources = await page.request.get('/api/career-learning-resources?occupationCode=invalid');
  expect(invalidCareerResources.status()).toBe(400);
  const invalidAssessment = await page.request.post('/api/career-assessments', { headers: sameOriginHeaders, data: { ratings: {} } });
  expect(invalidAssessment.status()).toBe(400);

  const pluginResponse = await page.request.post('/api/plugins', {
    headers: sameOriginHeaders,
    data: {
      name: 'Cross Feature Plugin',
      version: '1.0.0',
      description: 'Tests capability installation and revocation.',
      rules: { matchTerms: ['support'], excludeTerms: [], scoreAdjustment: 1, badge: 'Support', categorySlugs: [] },
      sourceCode: "Maxer.registerPage({ id: 'cross-feature', title: 'Cross Feature', render() {} });",
      permissions: ['storage', 'jobs.read']
    }
  });
  expect(pluginResponse.status()).toBe(201);
  const plugin = await pluginResponse.json() as { id: string };
  const pluginListing = await page.request.get('/api/plugins');
  expect(pluginListing.status()).toBe(200);
  expect((await pluginListing.json()).plugins).toEqual([
    expect.objectContaining({ id: plugin.id, enabled: false, permissions: ['storage', 'jobs.read'] })
  ]);

  const enabled = await page.request.patch('/api/plugins/' + plugin.id, {
    headers: sameOriginHeaders,
    data: {
      name: 'Cross Feature Plugin',
      version: '1.0.0',
      description: 'Tests capability installation and revocation.',
      rules: { matchTerms: ['support'], excludeTerms: [], scoreAdjustment: 1, badge: 'Support', categorySlugs: [] },
      sourceCode: "Maxer.registerPage({ id: 'cross-feature', title: 'Cross Feature', render() {} });",
      permissions: ['storage', 'jobs.read'],
      enabled: true
    }
  });
  expect(enabled.status()).toBe(200);
  const storageWrite = await page.request.put('/api/plugins/' + plugin.id + '/storage', {
    headers: sameOriginHeaders,
    data: { key: 'journey.state', value: { savedJobId: job.id, reviewed: true } }
  });
  expect(storageWrite.status()).toBe(200);

  const revoked = await page.request.patch('/api/plugins/' + plugin.id, {
    headers: sameOriginHeaders,
    data: {
      name: 'Cross Feature Plugin',
      version: '1.0.0',
      description: 'Tests capability installation and revocation.',
      rules: { matchTerms: ['support'], excludeTerms: [], scoreAdjustment: 1, badge: 'Support', categorySlugs: [] },
      sourceCode: "Maxer.registerPage({ id: 'cross-feature', title: 'Cross Feature', render() {} });",
      permissions: ['jobs.read'],
      enabled: true
    }
  });
  expect(revoked.status()).toBe(200);
  const disabledStorage = await page.request.get('/api/plugins/' + plugin.id + '/storage?key=journey.state');
  expect(disabledStorage.status()).toBe(409);
  expect((await disabledStorage.json()).error).toMatch(/enable the plugin/i);

  const reenabledWithoutStorage = await page.request.patch('/api/plugins/' + plugin.id, {
    headers: sameOriginHeaders,
    data: {
      name: 'Cross Feature Plugin',
      version: '1.0.0',
      description: 'Tests capability installation and revocation.',
      rules: { matchTerms: ['support'], excludeTerms: [], scoreAdjustment: 1, badge: 'Support', categorySlugs: [] },
      sourceCode: "Maxer.registerPage({ id: 'cross-feature', title: 'Cross Feature', render() {} });",
      permissions: ['jobs.read'],
      enabled: true
    }
  });
  expect(reenabledWithoutStorage.status()).toBe(200);
  const deniedStorage = await page.request.get('/api/plugins/' + plugin.id + '/storage?key=journey.state');
  expect(deniedStorage.status()).toBe(403);
  expect((await deniedStorage.json()).error).toMatch(/storage permission/i);
  expect((await page.request.delete('/api/plugins/' + plugin.id, { headers: sameOriginHeaders })).status()).toBe(200);

  const finalProgress = await page.request.get('/api/progress');
  expect(finalProgress.status()).toBe(200);
  const snapshot = (await finalProgress.json()).progress;
  expect(snapshot.totalXp).toBeGreaterThan(0);
  expect(snapshot.unlockedAchievements).toBeGreaterThan(0);
  expect(snapshot.goals.find((goal: { period: string; metric: string }) => goal.period === 'weekly' && goal.metric === 'saved_jobs')?.progress).toBe(1);

  const auditedRoutes = [
    '/',
    '/accounts',
    '/application-sessions',
    '/applications',
    '/browser-profiles',
    '/career-finder',
    '/categories',
    '/diagnostics',
    '/extension',
    '/insights',
    '/needs-you',
    '/plugins',
    '/preferences',
    '/progress',
    '/resume-builder',
    '/resumes',
    '/sources',
    '/vault',
    '/test-harness/components'
  ];

  for (const route of auditedRoutes) {
    const response = await page.goto(route);
    expect(response?.status() ?? 0, route + ' must render successfully').toBe(200);
    await expect(page.getByRole('main'), route + ' must expose its main landmark').toHaveCount(1);
    await expect(page.locator('h1').first(), route + ' must expose a page heading').toBeVisible();
    await expect(page.locator('body'), route + ' must not show an internal error').not.toContainText('Internal Error');
  }

  for (const route of ['/tailor/' + job.id, '/cover-letters/' + job.id]) {
    const response = await page.goto(route);
    expect(response?.status() ?? 0, route + ' must render successfully').toBe(200);
    await expect(page.getByRole('main'), route + ' main landmark').toHaveCount(1);
    await expect(page.locator('h1').first(), route + ' page heading').toBeVisible();
    await expect(page.locator('body'), route + ' rendered content').not.toContainText('Internal Error');
  }

  const responsiveRoutes = ['/', '/applications', '/insights', '/preferences', '/resume-builder', '/sources', '/vault'];
  for (const viewport of [{ width: 768, height: 1024 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const route of responsiveRoutes) {
      const response = await page.goto(route);
      expect(response?.status() ?? 0, route + ' must render at ' + viewport.width + 'px').toBe(200);
      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth
      }));
      expect(
        dimensions.document,
        route + ' must not overflow horizontally at ' + viewport.width + 'px'
      ).toBeLessThanOrEqual(dimensions.viewport + 1);
    }
  }
  await page.setViewportSize({ width: 1280, height: 900 });
});
