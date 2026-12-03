import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

const password = 'maxer-cross-feature-e2e-password';
const sameOriginHeaders = { origin: 'http://127.0.0.1:4173' };

const themePresets = {
  teal: '#0D9488',
  ocean: '#2563EB',
  forest: '#23835B',
  violet: '#7656C8',
  rose: '#C34F74',
  cobalt: '#3B5CCC',
  mint: '#15846B',
  amber: '#A16207',
  coral: '#C65D42',
  plum: '#8B5CF6',
  graphite: '#475569',
  ruby: '#B93854'
};

const customTheme = {
  accent: '#0D9488',
  background: '#F4F7F8',
  surface: '#FFFFFF',
  surfaceMuted: '#EDF3F3',
  text: '#152428',
  muted: '#52666A',
  border: '#D9E4E3'
};

const themeMatrix = [
  ...Object.keys(themePresets).flatMap((preset) => [
    { mode: 'light' as const, preset: preset as keyof typeof themePresets, custom: customTheme },
    { mode: 'dark' as const, preset: preset as keyof typeof themePresets, custom: customTheme }
  ]),
  { mode: 'light' as const, preset: 'custom' as const, custom: customTheme },
  { mode: 'dark' as const, preset: 'custom' as const, custom: customTheme }
];

async function captureVisual(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  const path = testInfo.outputPath('ui-visual-audit', name);
  await mkdir(dirname(path), { recursive: true });
  await page.screenshot({ path, fullPage: true, animations: 'disabled' });
}

async function auditAccessibleNames(page: Page, route: string): Promise<void> {
  const issues = await page.evaluate(() => {
    const failures: string[] = [];
    const disclosures = Array.from(document.querySelectorAll<HTMLDetailsElement>('details'));
    const disclosureStates = disclosures.map((details) => details.open);
    disclosures.forEach((details) => { details.open = true; });

    try {
      const idCounts = new Map<string, number>();
      document.querySelectorAll('[id]').forEach((element) => {
        const id = element.id;
        idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
      });
      for (const [id, count] of idCounts) {
        if (count > 1) failures.push('Duplicate id "' + id + '" appears ' + count + ' times.');
      }

      const interactive = document.querySelectorAll<HTMLElement>(
        'button, a[href], summary, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="tab"], [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'
      );
      for (const element of interactive) {
        if (element.getClientRects().length === 0 || element.closest('[aria-hidden="true"], [inert]') || getComputedStyle(element).visibility === 'hidden') continue;
        const clone = element.cloneNode(true) as HTMLElement;
        clone.querySelectorAll('[aria-hidden="true"], [hidden], [inert]').forEach((child) => child.remove());
        const labelledBy = element.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean) ?? [];
        const referencedName = labelledBy.map((id) => document.getElementById(id)?.textContent?.trim() ?? '').join(' ').trim();
        const labels = (element as HTMLInputElement).labels;
        const associatedName = labels ? Array.from(labels).map((label) => label.textContent?.trim() ?? '').join(' ').trim() : '';
        const input = element instanceof HTMLInputElement ? element : null;
        const inputActionName = input && ['button', 'submit', 'reset'].includes(input.type)
          ? input.value.trim()
          : '';
        const inputAlternative = input?.alt.trim() ?? '';
        const imageAlternatives = [
          ...(element instanceof HTMLImageElement ? [element.alt] : []),
          ...Array.from(clone.querySelectorAll('img')).map((image) => image.alt)
        ].filter(Boolean).join(' ');
        const svgAlternatives = Array.from(clone.querySelectorAll('svg title'))
          .map((title) => title.textContent?.trim() ?? '')
          .filter(Boolean)
          .join(' ');
        const embeddedAlternativeText = Array.from(clone.querySelectorAll<HTMLImageElement>('img[alt], area[alt], input[type="image"][alt]'))
          .map((image) => image.getAttribute('alt')?.trim() ?? '')
          .filter(Boolean)
          .join(' ');
        const name = [
          element.getAttribute('aria-label')?.trim(),
          referencedName,
          associatedName,
          embeddedAlternativeText,
          clone.textContent?.replace(/\s+/g, ' ').trim(),
          imageAlternatives,
          svgAlternatives,
          inputAlternative,
          element.getAttribute('title')?.trim(),
          inputActionName
        ].find((value) => Boolean(value));
        if (!name) failures.push('Interactive element has no accessible name: ' + element.outerHTML.slice(0, 180));
        for (const attribute of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant', 'aria-details', 'aria-errormessage', 'aria-flowto']) {
          const ids = element.getAttribute(attribute)?.split(/\s+/).filter(Boolean) ?? [];
          for (const id of ids) if (!document.getElementById(id)) failures.push('Missing ' + attribute + ' target #' + id);
        }
      }

      document.querySelectorAll('img').forEach((image) => {
        if (!image.hasAttribute('alt')) failures.push('Image is missing an alt attribute: ' + image.outerHTML.slice(0, 180));
      });

      document.querySelectorAll<HTMLLabelElement>('label[for]').forEach((label) => {
        if (!document.getElementById(label.htmlFor)) failures.push('Label points to a missing control #' + label.htmlFor);
      });

      const main = document.querySelector('main');
      if (!main) failures.push('Page is missing its main landmark.');
      else if (main.querySelectorAll('h1').length !== 1) failures.push('Main landmark must contain exactly one level-one heading.');
    } finally {
      disclosures.forEach((details, index) => { details.open = disclosureStates[index] ?? false; });
    }

    return failures;
  });

  expect(issues, route + ' accessibility audit').toEqual([]);
}

async function applyAndCheckTheme(
  page: Page,
  theme: (typeof themeMatrix)[number],
  route: string
): Promise<void> {
  await page.evaluate((preferences) => {
    localStorage.setItem('maxer-theme-v1', JSON.stringify(preferences));
    window.dispatchEvent(new Event('maxer-ui-preferences-change'));
  }, theme);

  const actual = await page.evaluate(() => {
    const root = document.documentElement;
    const styles = getComputedStyle(root);
    return {
      mode: root.getAttribute('data-theme'),
      accent: styles.getPropertyValue('--mx-accent').trim(),
      background: styles.getPropertyValue('--mx-background').trim(),
      surface: styles.getPropertyValue('--mx-surface').trim(),
      text: styles.getPropertyValue('--mx-text').trim()
    };
  });
  const expectedAccent = theme.preset === 'custom' ? customTheme.accent : themePresets[theme.preset];
  expect(actual.mode, route + ' theme mode').toBe(theme.mode);
  expect(actual.accent.toLowerCase(), route + ' accent for ' + theme.preset).toBe(expectedAccent.toLowerCase());
  expect(actual.background, route + ' background token for ' + theme.preset).not.toBe('');
  expect(actual.surface, route + ' surface token for ' + theme.preset).not.toBe('');
  expect(actual.text, route + ' text token for ' + theme.preset).not.toBe('');
}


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

test('cross-feature journey connects jobs, recommendations, permissions, notifications, and progress', async ({ page }, testInfo) => {
  test.setTimeout(600_000);
  await page.context().clearCookies();
  const authState = await page.request.get('/api/auth/status');
  expect(authState.status()).toBe(200);
  expect(await authState.json()).toEqual({ initialized: false, authenticated: false });

  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/welcome');
  await expect(page.getByRole('heading', { name: 'Set up your workspace' })).toBeVisible();
  await captureVisual(page, testInfo, 'welcome-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  const welcomeDimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(welcomeDimensions.document, 'welcome must not overflow on mobile').toBeLessThanOrEqual(welcomeDimensions.viewport + 1);
  await captureVisual(page, testInfo, 'welcome-mobile.png');
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const theme of themeMatrix) await applyAndCheckTheme(page, theme, '/welcome');
  await applyAndCheckTheme(page, { mode: 'dark', preset: 'teal', custom: customTheme }, '/welcome');
  await captureVisual(page, testInfo, 'welcome-desktop-dark.png');
  await applyAndCheckTheme(page, { mode: 'light', preset: 'teal', custom: customTheme }, '/welcome');

  await page.goto('/?setup=account');
  await expect(page.getByRole('heading', { name: 'Set up Maxer' })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  const accountSetupDimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(accountSetupDimensions.document, 'account setup must not overflow on mobile').toBeLessThanOrEqual(accountSetupDimensions.viewport + 1);
  await captureVisual(page, testInfo, 'account-setup-mobile.png');
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const theme of themeMatrix) await applyAndCheckTheme(page, theme, '/?setup=account');
  await applyAndCheckTheme(page, { mode: 'dark', preset: 'teal', custom: customTheme }, '/?setup=account');
  await captureVisual(page, testInfo, 'account-setup-desktop-dark.png');
  await applyAndCheckTheme(page, { mode: 'light', preset: 'teal', custom: customTheme }, '/?setup=account');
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
  await captureVisual(page, testInfo, 'onboarding-review-desktop.png');
  await page.setViewportSize({ width: 390, height: 844 });
  const onboardingDimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth
  }));
  expect(onboardingDimensions.document, 'onboarding must not overflow on mobile').toBeLessThanOrEqual(onboardingDimensions.viewport + 1);
  await captureVisual(page, testInfo, 'onboarding-review-mobile.png');
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const theme of themeMatrix) await applyAndCheckTheme(page, theme, '/onboarding');
  await applyAndCheckTheme(page, { mode: 'dark', preset: 'teal', custom: customTheme }, '/onboarding');
  await captureVisual(page, testInfo, 'onboarding-review-desktop-dark.png');
  await applyAndCheckTheme(page, { mode: 'light', preset: 'teal', custom: customTheme }, '/onboarding');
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

  const applicationResponse = await page.request.post('/api/applications', {
    headers: sameOriginHeaders,
    data: { jobId: job.id }
  });
  expect(applicationResponse.status()).toBe(201);
  const application = await applicationResponse.json() as { id: string };
  expect(application.id).toMatch(/^[0-9a-f-]{36}$/i);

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
      permissions: ['storage', 'jobs.read', 'ui.pages']
    }
  });
  expect(pluginResponse.status()).toBe(201);
  const plugin = await pluginResponse.json() as { id: string };
  const pluginListing = await page.request.get('/api/plugins');
  expect(pluginListing.status()).toBe(200);
  expect((await pluginListing.json()).plugins).toEqual([
    expect.objectContaining({ id: plugin.id, enabled: false, permissions: ['storage', 'jobs.read', 'ui.pages'] })
  ]);

  const enabled = await page.request.patch('/api/plugins/' + plugin.id, {
    headers: sameOriginHeaders,
    data: {
      name: 'Cross Feature Plugin',
      version: '1.0.0',
      description: 'Tests capability installation and revocation.',
      rules: { matchTerms: ['support'], excludeTerms: [], scoreAdjustment: 1, badge: 'Support', categorySlugs: [] },
      sourceCode: "Maxer.registerPage({ id: 'cross-feature', title: 'Cross Feature', render() {} });",
      permissions: ['storage', 'jobs.read', 'ui.pages'],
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
      permissions: ['jobs.read', 'ui.pages'],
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
      permissions: ['jobs.read', 'ui.pages'],
      enabled: true
    }
  });
  expect(reenabledWithoutStorage.status()).toBe(200);
  const deniedStorage = await page.request.get('/api/plugins/' + plugin.id + '/storage?key=journey.state');
  expect(deniedStorage.status()).toBe(403);
  expect((await deniedStorage.json()).error).toMatch(/storage permission/i);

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
    '/career-finder/10-1000',
    '/categories',
    '/diagnostics',
    '/extension',
    '/insights',
    '/needs-you',
    '/needs-you/receipt/' + application.id,
    '/plugins',
    '/plugins/' + plugin.id,
    '/preferences',
    '/progress',
    '/resume-builder',
    '/resumes',
    '/sources',
    '/vault',
    '/test-harness/components',
    '/tailor/' + job.id,
    '/cover-letters/' + job.id
  ];

  const desktopViewport = { width: 1440, height: 1000 };
  await page.setViewportSize(desktopViewport);
  for (const route of auditedRoutes) {
    const response = await page.goto(route);
    expect(response?.status() ?? 0, route + ' must render successfully').toBe(200);
    await expect(page.getByRole('main'), route + ' must expose its main landmark').toHaveCount(1);
    await expect(page.locator('h1').first(), route + ' must expose a page heading').toBeVisible();
    await expect(page.locator('body'), route + ' must not show an internal error').not.toContainText('Internal Error');
    await auditAccessibleNames(page, route);

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Tab');
    const keyboardFocus = await page.evaluate(() => {
      const active = document.activeElement as HTMLElement | null;
      return {
        atDocumentRoot: active === document.body || active === document.documentElement,
        tabIndex: active?.tabIndex ?? -1,
        outlineWidth: Number.parseFloat(active ? getComputedStyle(active).outlineWidth : '0')
      };
    });
    expect(keyboardFocus.atDocumentRoot, route + ' must expose a keyboard tab stop').toBe(false);
    expect(keyboardFocus.tabIndex, route + ' first tab stop must be keyboard reachable').toBeGreaterThanOrEqual(0);
    expect(keyboardFocus.outlineWidth, route + ' must show a visible keyboard focus indicator').toBeGreaterThanOrEqual(2);

    for (const theme of themeMatrix) await applyAndCheckTheme(page, theme, route);

    await page.evaluate((preferences) => {
      localStorage.setItem('maxer-theme-v1', JSON.stringify(preferences));
      window.dispatchEvent(new Event('maxer-ui-preferences-change'));
    }, { mode: 'light', preset: 'teal', custom: customTheme });
    const screenshotName = route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '');
    await captureVisual(page, testInfo, screenshotName + '-desktop-light.png');
    await applyAndCheckTheme(page, { mode: 'dark', preset: 'teal', custom: customTheme }, route);
    await captureVisual(page, testInfo, screenshotName + '-desktop-dark.png');
    await applyAndCheckTheme(page, { mode: 'light', preset: 'teal', custom: customTheme }, route);
  }

  const responsiveViewports = [
    { width: 1440, height: 1000 },
    // 640 CSS pixels represents a 1280px desktop viewport at 200% browser zoom.
    { width: 640, height: 512 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 720 }
  ];

  for (const viewport of responsiveViewports) {
    await page.setViewportSize(viewport);
    for (const route of auditedRoutes) {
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
      if (viewport.width === 390) {
        await captureVisual(page, testInfo, route.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') + '-mobile.png');
      }
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  expect((await page.request.delete('/api/plugins/' + plugin.id, { headers: sameOriginHeaders })).status()).toBe(200);
});
