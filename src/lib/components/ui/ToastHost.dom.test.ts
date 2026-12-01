// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, tick, unmount } from 'svelte';
import ToastHost from './ToastHost.svelte';

let mounted: ReturnType<typeof mount> | undefined;

afterEach(async () => {
  if (mounted) await unmount(mounted);
  mounted = undefined;
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function renderHost() {
  mounted = mount(ToastHost, { target: document.body });
  await tick();
  await tick();
}

function sendToast(detail: Record<string, unknown>) {
  window.dispatchEvent(new CustomEvent('maxer-toast', { detail }));
}

describe('ToastHost isolated DOM behavior', () => {
  it('deduplicates messages and keeps only the latest four notifications', async () => {
    vi.useFakeTimers();
    await renderHost();

    sendToast({ id: 'first', message: 'First message', durationMs: 15_000 });
    sendToast({ id: 'first', message: 'Duplicate message', durationMs: 15_000 });
    for (let index = 2; index <= 6; index += 1) {
      sendToast({ id: 'toast-' + index, message: 'Message ' + index, durationMs: 15_000 });
    }
    await tick();

    const messages = [...document.querySelectorAll('.toast-message')].map((node) => node.textContent);
    expect(messages).toEqual(['Message 3', 'Message 4', 'Message 5', 'Message 6']);
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(4);
  });

  it('dismisses messages and converts rejected actions into accessible errors', async () => {
    vi.useFakeTimers();
    await renderHost();

    const action = vi.fn<() => Promise<never>>().mockRejectedValue(new Error('The action failed safely.'));
    sendToast({
      id: 'action-toast',
      message: 'Retry export',
      tone: 'neutral',
      actionLabel: 'Retry',
      onAction: action,
      durationMs: 15_000
    });
    await tick();

    const actionButton = document.querySelector<HTMLButtonElement>('.toast-action');
    expect(actionButton?.textContent).toBe('Retry');
    actionButton?.click();
    await Promise.resolve();
    await tick();

    expect(action).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="alert"] .toast-message')?.textContent)
      .toBe('The action failed safely.');
    expect(document.querySelector('.toast-action')).toBeNull();

    document.querySelector<HTMLButtonElement>('.toast-dismiss')?.click();
    await tick();
    expect(document.querySelector('.toast')).toBeNull();
  });
});
