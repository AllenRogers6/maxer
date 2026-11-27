import { expect, test } from '@playwright/test';

test('disclosure sections persist user choice and respect advanced-mode defaults', async ({ page }) => {
  test.setTimeout(90000);
  const password = 'maxer-ui-components-e2e-password';
  const disclosureKey = 'maxer-disclosure-v1:settings-workspace-security';

  await page.context().clearCookies();
  await page.goto('/?setup=account');
  await expect(page.getByRole('heading', { name: 'Set up Maxer' })).toBeVisible();
  await page.getByLabel('Create a password').fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByRole('button', { name: 'Create local account' }).click();
  await page.waitForURL('**/onboarding');
  await page.getByLabel('Full name').fill('UI Component Test');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('Search location').fill('Bloomington, MN');
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByLabel('I reviewed these details and confirm they accurately represent my profile and job-search preferences.').check();
  await page.getByRole('button', { name: 'Finish setup and open Maxer' }).click();
  await page.waitForURL((url) => url.pathname === '/');
  const localAiSetup = page.getByRole('dialog', { name: 'Set up private, on-device AI' });
  if (await localAiSetup.isVisible()) await localAiSetup.getByRole('button', { name: 'Not now' }).click();

  await page.evaluate((key) => localStorage.removeItem(key), disclosureKey);
  await page.goto('/preferences');
  const details = page.locator('#settings-workspace-security');
  const summary = details.locator(':scope > summary');
  await expect(details).toBeAttached();
  await expect(summary).toHaveAttribute('aria-controls', 'settings-workspace-security-content');

  await summary.focus();
  await summary.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expect(summary).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), disclosureKey)).toBe('open');
  await expect(page.getByLabel('Current password')).toBeVisible();

  await page.reload();
  const persistedDetails = page.locator('#settings-workspace-security');
  const persistedSummary = persistedDetails.locator(':scope > summary');
  await expect(persistedDetails).toHaveAttribute('open', '');
  await expect(persistedSummary).toHaveAttribute('aria-expanded', 'true');

  await persistedSummary.click();
  await expect(persistedDetails).not.toHaveAttribute('open', '');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), disclosureKey)).toBe('closed');

  await page.evaluate((key) => {
    localStorage.removeItem(key);
    localStorage.setItem('maxer-interface-preferences-v1', JSON.stringify({ mode: 'advanced' }));
    window.dispatchEvent(new Event('maxer-ui-preferences-change'));
  }, disclosureKey);
  await expect(persistedDetails).toHaveAttribute('open', '');
  await expect(persistedSummary).toHaveAttribute('aria-expanded', 'true');

  await persistedSummary.click();
  await expect(persistedDetails).not.toHaveAttribute('open', '');
  await page.evaluate(() => window.dispatchEvent(new Event('maxer-ui-preferences-change')));
  await expect(persistedDetails).not.toHaveAttribute('open', '');
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), disclosureKey)).toBe('closed');
});
