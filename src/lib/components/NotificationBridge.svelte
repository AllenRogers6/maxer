<script lang="ts">
  import { onMount } from 'svelte';
  import { showToast } from '#lib/ui/toasts.js';

  interface UserNotificationItem {
    id: string;
    kind: 'new_jobs' | 'action_required' | 'system';
    title: string;
    body: string;
    href: string | null;
    createdAt: string;
  }

  export let data: { authenticated: boolean; browserNotificationsEnabled: boolean };

  onMount(() => {
    if (!data.authenticated) return;
    let active = true;
    let polling = false;
    let pollController: AbortController | null = null;
    let cursor = new Date(Date.now() - 30000).toISOString();
    const seen = new Set<string>();

    const poll = async () => {
      if (!active || polling) return;
      polling = true;
      const controller = new AbortController();
      pollController = controller;
      try {
        const desktop = window as Window & { maxerDesktop?: { updateQueueStatus(status: { pausedCount: number; uncertainCount: number; preparedCount: number; submittedCount: number }): void } };
        const statusResponse = await fetch('/api/application-workflow/desktop-status', { cache: 'no-store', signal: controller.signal });
        if (statusResponse.ok) {
          const status = await statusResponse.json() as { pausedCount: number; uncertainCount: number; preparedCount: number; submittedCount: number };
          desktop.maxerDesktop?.updateQueueStatus(status);
        }
        const browserEnabled = data.browserNotificationsEnabled &&
          'Notification' in window && Notification.permission === 'granted';
        const [systemUnreadResponse, actionUnreadResponse] = await Promise.all([
          fetch('/api/notifications?unread=1&kind=system', { cache: 'no-store', signal: controller.signal }),
          fetch('/api/notifications?unread=1&kind=action_required', { cache: 'no-store', signal: controller.signal })
        ]);
        if (!systemUnreadResponse.ok || !actionUnreadResponse.ok) return;
        const systemUnread = await systemUnreadResponse.json() as { notifications?: UserNotificationItem[] };
        const actionUnread = await actionUnreadResponse.json() as { notifications?: UserNotificationItem[] };
        let recentNotifications: UserNotificationItem[] = [];
        if (browserEnabled) {
          const recentResponse = await fetch('/api/notifications?after=' + encodeURIComponent(cursor), { cache: 'no-store', signal: controller.signal });
          if (!recentResponse.ok) return;
          const recentResult = await recentResponse.json() as { notifications?: UserNotificationItem[] };
          recentNotifications = recentResult.notifications ?? [];
        }
        const items = new Map<string, UserNotificationItem>();
        for (const item of [...(systemUnread.notifications ?? []), ...(actionUnread.notifications ?? []), ...recentNotifications]) items.set(item.id, item);
        const ordered = [...items.values()].toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));

        for (const item of ordered) {
          if (!active || seen.has(item.id)) continue;
          const inAppVisible = document.visibilityState === 'visible';
          let delivered = false;
          const href = item.href?.startsWith('/') && !item.href.startsWith('//') && !item.href.includes('\\') ? item.href : null;
          if ((item.kind === 'system' || item.kind === 'action_required') && inAppVisible) {
            showToast(item.title + ': ' + item.body, {
              tone: item.kind === 'action_required' ? 'warning' : 'success',
              durationMs: 9000,
              ...(href ? { actionLabel: 'Open', onAction: () => window.location.assign(href) } : {})
            });
            delivered = true;
          } else if (browserEnabled) {
            const notification = new Notification(item.title, { body: item.body, tag: item.id, icon: '/favicon.png' });
            notification.addEventListener('click', () => {
              window.focus();
              if (href) window.location.assign(href);
              notification.close();
            }, { once: true });
            delivered = true;
          }
          if (!delivered) continue;
          seen.add(item.id);
          if (seen.size > 1000) {
            const oldest = seen.values().next().value;
            if (oldest) seen.delete(oldest);
          }
          if (item.createdAt > cursor) cursor = item.createdAt;
          void fetch('/api/notifications/' + encodeURIComponent(item.id), {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ read: true }),
            signal: controller.signal
          }).catch(() => undefined);
        }
      } catch {
        // Notifications remain unread and are retried on the next poll.
      } finally {
        if (pollController === controller) pollController = null;
        polling = false;
      }
    };

    void poll();
    const timer = window.setInterval(() => { void poll(); }, 45000);
    return () => {
      active = false;
      window.clearInterval(timer);
      pollController?.abort();
    };
  });
</script>

