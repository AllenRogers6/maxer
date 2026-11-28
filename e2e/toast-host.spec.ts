import { expect, test } from '@playwright/test';

test.describe('global toast component', () => {
  test('deduplicates notifications, retains only the newest four, and supports dismissal', async ({ page }) => {
    await page.goto('/test-harness/components');
    await expect(page.locator('.toast-viewport')).toHaveAttribute('data-ready', 'true');

    await page.evaluate(() => {
      const emit = (detail: Record<string, unknown>) =>
        window.dispatchEvent(new CustomEvent('maxer-toast', { detail }));
      emit({ id: 'duplicate', message: 'Original notification', durationMs: 15000 });
      emit({ id: 'duplicate', message: 'Duplicate must be ignored', durationMs: 15000 });
      emit({ id: 'toast-1', message: 'Notification one', durationMs: 15000 });
      emit({ id: 'toast-2', message: 'Notification two', durationMs: 15000 });
      emit({ id: 'toast-3', message: 'Notification three', durationMs: 15000 });
      emit({ id: 'toast-4', message: 'Notification four', durationMs: 15000 });
      emit({ id: 'toast-5', message: 'Notification five', durationMs: 15000 });
      emit({ id: 'invalid', message: '', durationMs: 15000 });
    });

    const notifications = page.locator('.toast');
    await expect(notifications).toHaveCount(4);
    await expect(page.getByText('Notification five')).toBeVisible();
    await expect(page.getByText('Original notification')).toHaveCount(0);
    await expect(page.getByText('Duplicate must be ignored')).toHaveCount(0);
    await expect(page.getByText('Notification one')).toHaveCount(0);

    await notifications.last().getByRole('button', { name: 'Dismiss notification' }).click();
    await expect(notifications).toHaveCount(3);
    await expect(page.getByText('Notification five')).toHaveCount(0);
  });

  test('announces errors assertively and handles action success and failure', async ({ page }) => {
    await page.goto('/test-harness/components');
    await expect(page.locator('.toast-viewport')).toHaveAttribute('data-ready', 'true');
    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('maxer-toast', {
        detail: {
          id: 'retry-action',
          message: 'A recoverable action is available.',
          actionLabel: 'Retry',
          durationMs: 15000,
          onAction: async () => { throw new Error('The retry failed safely.'); }
        }
      }));
    });

    const actionToast = page.locator('.toast').filter({ hasText: 'A recoverable action is available.' });
    await actionToast.getByRole('button', { name: 'Retry' }).click();
    const error = page.getByRole('alert').filter({ hasText: 'The retry failed safely.' });
    await expect(error).toBeVisible();
    await expect(error.getByRole('button', { name: 'Retry' })).toHaveCount(0);

    await page.evaluate(() => {
      window.dispatchEvent(new CustomEvent('maxer-toast', {
        detail: {
          id: 'successful-action',
          message: 'A second action is ready.',
          actionLabel: 'Continue',
          durationMs: 15000,
          onAction: async () => undefined
        }
      }));
    });
    const successToast = page.locator('.toast').filter({ hasText: 'A second action is ready.' });
    await successToast.getByRole('button', { name: 'Continue' }).click();
    await expect(successToast).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('The retry failed safely.');
  });
});
