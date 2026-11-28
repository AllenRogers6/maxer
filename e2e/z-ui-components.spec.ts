import { expect, test } from '@playwright/test';

test('isolated disclosure component persists keyboard and advanced-mode state', async ({ page }) => {
  const disclosureKey = 'maxer-disclosure-v1:component-test-disclosure';

  await page.goto('/test-harness/components');
  await expect(page.getByTestId('component-harness')).toBeVisible();
  await expect(page.locator('.toast-viewport')).toHaveAttribute('data-ready', 'true');

  await page.evaluate((key) => localStorage.removeItem(key), disclosureKey);
  await page.reload();

  const details = page.locator('#component-test-disclosure');
  const summary = details.locator(':scope > summary');
  await expect(details).toBeAttached();
  await expect(summary).toHaveAttribute('aria-controls', 'component-test-disclosure-content');
  await expect(summary).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('disclosure-content')).toBeHidden();

  await summary.focus();
  await summary.press('Enter');
  await expect(details).toHaveAttribute('open', '');
  await expect(summary).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByTestId('disclosure-content')).toBeVisible();
  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), disclosureKey)).toBe('open');

  await page.reload();
  const persistedDetails = page.locator('#component-test-disclosure');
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
