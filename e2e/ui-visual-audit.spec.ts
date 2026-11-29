import { expect, test } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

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

const customColors = {
  accent: '#0D9488',
  background: '#F4F7F8',
  surface: '#FFFFFF',
  surfaceMuted: '#EDF3F3',
  text: '#152428',
  muted: '#52666A',
  border: '#D9E4E3'
};

test('shared controls remain accessible, keyboard-operable, and responsive', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/test-harness/components');
  const defaultCapture = testInfo.outputPath('ui-visual-audit', 'component-harness-default.png');
  await mkdir(dirname(defaultCapture), { recursive: true });
  await page.screenshot({ path: defaultCapture, fullPage: true, animations: 'disabled' });
  await expect(page.getByRole('main')).toHaveCount(1);
  await expect(page.getByRole('heading', { level: 1, name: 'Component behavior harness' })).toBeVisible();

  const disclosure = page.locator('#component-test-disclosure');
  const disclosureSummary = disclosure.locator(':scope > summary');
  await disclosureSummary.focus();
  await disclosureSummary.press('Enter');
  await expect(disclosure).toHaveAttribute('open', '');
  await expect(page.getByTestId('disclosure-content')).toBeVisible();

  const displayName = page.locator('#component-test-name');
  const notes = page.locator('#component-test-notes');
  await expect(displayName).toHaveAccessibleName('Display name');
  await expect(notes).toHaveAccessibleName('Notes');
  await expect(page.getByRole('textbox', { name: 'Display name' })).toHaveCount(1);
  await page.getByRole('textbox', { name: 'Display name' }).fill('Accessibility test');
  await page.getByRole('textbox', { name: 'Notes' }).fill('Keyboard and screen-reader regression coverage.');
  await page.getByRole('button', { name: 'Save test settings' }).click();
  await expect(page.getByTestId('form-submit-status')).toHaveText('Test settings saved.');

  const openDialog = page.getByRole('button', { name: 'Open settings dialog' });
  await openDialog.focus();
  await openDialog.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Component settings' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('aria-describedby');
  const dialogCapture = testInfo.outputPath('ui-visual-audit', 'component-dialog-open.png');
  await mkdir(dirname(dialogCapture), { recursive: true });
  await page.screenshot({ path: dialogCapture, fullPage: true, animations: 'disabled' });
  await expect(dialog.getByText('Choose a work arrangement for the accessibility test.')).toBeVisible();

  const arrangement = dialog.getByRole('combobox', { name: 'Work arrangement' });
  await arrangement.focus();
  await arrangement.press('ArrowDown');
  await expect(dialog.getByRole('listbox', { name: 'Work arrangement' })).toBeVisible();
  const selectCapture = testInfo.outputPath('ui-visual-audit', 'component-select-open.png');
  await mkdir(dirname(selectCapture), { recursive: true });
  await page.screenshot({ path: selectCapture, fullPage: true, animations: 'disabled' });
  await arrangement.press('ArrowDown');
  await arrangement.press('Enter');
  await expect(arrangement).toContainText('Hybrid');
  await expect(page.getByTestId('selected-arrangement')).toHaveText('Selected: hybrid');

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(openDialog).toBeFocused();

  await openDialog.click();
  await dialog.getByRole('button', { name: 'Apply settings' }).click();
  await expect(dialog).toBeHidden();

  const table = page.getByRole('table', { name: 'Example job queue' });
  await expect(table).toBeVisible();
  await expect(table.getByRole('columnheader')).toHaveCount(4);
  await expect(table.getByRole('rowheader')).toHaveCount(2);

  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 1024, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 320, height: 720 }
  ]) {
    await page.setViewportSize(viewport);
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth
    }));
    expect(
      dimensions.document,
      'component harness should not create page-level horizontal overflow at ' + viewport.width + 'px'
    ).toBeLessThanOrEqual(dimensions.viewport + 1);
  }
});

test('all saved color presets load before hydration in light and dark modes', async ({ page }) => {
  const cases: Array<{ preset: keyof typeof themePresets | 'custom'; mode: 'light' | 'dark' }> = [
    ...Object.keys(themePresets).flatMap((preset) => [
      { preset: preset as keyof typeof themePresets, mode: 'light' as const },
      { preset: preset as keyof typeof themePresets, mode: 'dark' as const }
    ]),
    { preset: 'custom', mode: 'light' },
    { preset: 'custom', mode: 'dark' }
  ];

  await page.goto('/test-harness/components');

  for (const theme of cases) {
    await page.evaluate((value) => {
      localStorage.setItem('maxer-theme-v1', JSON.stringify(value));
    }, { mode: theme.mode, preset: theme.preset, custom: customColors });

    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme.mode);
    const actualAccent = await page.locator('html').evaluate((root) =>
      getComputedStyle(root).getPropertyValue('--mx-accent').trim()
    );
    const expectedAccent = theme.preset === 'custom'
      ? customColors.accent
      : themePresets[theme.preset];
    expect(actualAccent.toLowerCase()).toBe(expectedAccent.toLowerCase());
  }
});
