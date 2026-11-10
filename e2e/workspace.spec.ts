import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';

test('owner setup, job capture, application tracking, export, and permanent deletion', async ({ page }) => {
  const password = 'maxer-browser-e2e-password';
  const note = 'E2E private note: follow up with the hiring manager.';

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up Maxer' })).toBeVisible();
  await page.getByLabel('Create a password').fill(password);
  await page.getByRole('button', { name: 'Create local account' }).click();
  await expect(page.getByRole('heading', { name: 'Find your next job.' })).toBeVisible();

  await page.getByLabel('Job title').fill('E2E Customer Support Associate');
  await page.getByLabel('Employer', { exact: true }).fill('E2E Test Employer');
  await page.getByLabel('Location').fill('Bloomington, MN');
  await page.getByLabel('Posting URL (HTTPS)').fill('https://example.com/jobs/e2e-support');
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(page.getByRole('heading', { name: 'E2E Customer Support Associate' })).toBeVisible();

  await page.getByRole('button', { name: 'Track' }).click();
  await page.waitForURL('**/applications');
  await expect(page.getByRole('heading', { name: 'Applications' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'E2E Customer Support Associate' })).toBeVisible();

  await page.getByText('Notes, follow-up and status history').click();
  await page.getByLabel('Private notes').fill(note);
  await page.getByLabel('Follow-up date and time').fill('2026-11-20T10:30');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByLabel('Private notes')).toHaveValue(note);
  await page.getByLabel('Status').selectOption('applied');
  await page.waitForLoadState('networkidle');
  await expect(page.getByLabel('Status')).toHaveValue('applied');

  await page.getByRole('link', { name: '← Dashboard' }).click();
  await expect(page.getByRole('heading', { name: 'Find your next job.' })).toBeVisible();
  await page.getByRole('link', { name: 'Preferences' }).click();
  await expect(page.getByRole('heading', { name: 'Search preferences' })).toBeVisible();

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download JSON export' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^maxer-export-\d{4}-\d{2}-\d{2}\.json$/);
  const downloadPath = await download.path();
  expect(downloadPath).not.toBeNull();
  const exported = JSON.parse(await readFile(downloadPath!, 'utf8')) as {
    format: string;
    data: { job_postings: Array<{ title: string }>; applications: Array<{ notes: string; status: string }> };
  };
  expect(exported.format).toBe('maxer-data-export');
  expect(exported.data.job_postings).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: 'E2E Customer Support Associate' })
  ]));
  expect(exported.data.applications).toEqual(expect.arrayContaining([
    expect.objectContaining({ notes: note, status: 'applied' })
  ]));

  await page.getByLabel('Current password').fill(password);
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await page.getByRole('button', { name: 'Permanently delete all data' }).click();
  const setupHeading = page.getByRole('heading', { name: 'Set up Maxer' });
  const compactionNotice = page.getByText(/Workspace records and sessions were deleted, but SQLite could not compact the database file/);
  await expect.poll(async () => (await setupHeading.isVisible()) || (await compactionNotice.isVisible())).toBe(true);
  if (await compactionNotice.isVisible()) await page.getByRole('link', { name: 'Return to setup' }).click();
  await expect(setupHeading).toBeVisible();
  await expect(page.getByLabel('Create a password')).toBeVisible();
});
