<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import type { ToastMessage } from '#lib/ui/toasts.js';
  import Icon from '#lib/components/ui/Icon.svelte';

  let toasts: ToastMessage[] = [];
  let ready = false;
  let actionBusyId = '';
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  function dismiss(id: string): void {
    const timer = timers.get(id);
    if (timer) clearTimeout(timer);
    timers.delete(id);
    toasts = toasts.filter((toast) => toast.id !== id);
  }

  function receiveToast(event: Event): void {
    const toast = (event as CustomEvent<ToastMessage>).detail;
    if (!toast || !toast.id || !toast.message) return;
    const existing = toasts.some((item) => item.id === toast.id);
    if (existing) return;
    toasts = [...toasts, toast].slice(-4);
    const duration = Math.max(2500, Math.min(15000, toast.durationMs ?? (toast.tone === 'error' ? 8000 : 5500)));
    timers.set(toast.id, setTimeout(() => dismiss(toast.id), duration));
  }

  async function runAction(toast: ToastMessage): Promise<void> {
    if (!toast.onAction || actionBusyId) return;
    actionBusyId = toast.id;
    try {
      await toast.onAction();
      dismiss(toast.id);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'The action could not be completed.';
      toasts = toasts.map((item) => {
        if (item.id !== toast.id) return item;
        const { actionLabel: _actionLabel, onAction: _onAction, ...rest } = item;
        return { ...rest, message: reason, tone: 'error' };
      });
      const timer = timers.get(toast.id);
      if (timer) clearTimeout(timer);
      timers.set(toast.id, setTimeout(() => dismiss(toast.id), 9000));
    } finally {
      actionBusyId = '';
    }
  }

  onMount(() => {
    window.addEventListener('maxer-toast', receiveToast);
    ready = true;
    return () => {
      ready = false;
      window.removeEventListener('maxer-toast', receiveToast);
    };
  });

  onDestroy(() => {
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  });
</script>

<div class="toast-viewport" role="region" aria-label="Notifications" data-ready={ready}>
  {#each toasts as toast (toast.id)}
    <div class={'toast toast--' + (toast.tone ?? 'neutral')} role={toast.tone === 'error' ? 'alert' : 'status'} aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}>
      <span class="toast-message">{toast.message}</span>
      {#if toast.actionLabel && toast.onAction}
        <button class="toast-action" type="button" disabled={actionBusyId === toast.id} onclick={() => void runAction(toast)}>
          {actionBusyId === toast.id ? 'Working…' : toast.actionLabel}
        </button>
      {/if}
      <button class="toast-dismiss" type="button" aria-label="Dismiss notification" onclick={() => dismiss(toast.id)}><Icon name="close" size={16} /></button>
    </div>
  {/each}
</div>
