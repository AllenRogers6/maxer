<script lang="ts">
  import { onMount } from 'svelte';
  import { showToast } from '#lib/ui/toasts.js';

  export let data: { authenticated: boolean; browserNotificationsEnabled: boolean };

  onMount(() => {
    if (!data.authenticated) return;
    let active = true;
    const seen = new Set<string>();

    const poll = async () => {
      try {
        const response = await fetch('/api/notifications?unread=1', { cache: 'no-store' });
        if (!response.ok) return;
        const result = await response.json() as {
          notifications?: Array<{ id: string; kind: string; title: string; body: string; href: string | null; createdAt: string }>;
        };
        for (const item of [...(result.notifications ?? [])].reverse()) {
          if (!active) return;
          if (seen.has(item.id)) continue;
          const inAppVisible = document.visibilityState === 'visible';
          const browserEnabled = data.browserNotificationsEnabled &&
            'Notification' in window && Notification.permission === 'granted';
          if (!inAppVisible && !browserEnabled) continue;
          seen.add(item.id);
          const href = item.href?.startsWith('/') && !item.href.startsWith('//') ? item.href : null;
          if (inAppVisible) {
            showToast(item.title + ': ' + item.body, {
              tone: item.kind === 'action_required' ? 'warning' : item.kind === 'system' ? 'success' : 'neutral',
              durationMs: 9000,
              ...(href ? { actionLabel: 'Open', onAction: () => window.location.assign(href) } : {})
            });
          } else if (browserEnabled) {
            const notification = new Notification(item.title, { body: item.body, tag: item.id, icon: '/favicon.png' });
            notification.onclick = () => {
              window.focus();
              if (href) window.location.assign(href);
              notification.close();
            };
          }
          void fetch('/api/notifications/' + encodeURIComponent(item.id), {
            method: 'PATCH',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ read: true })
          }).catch(() => undefined);
        }
      } catch {
        // Notifications remain unread and are retried on the next poll.
      }
    };

    void poll();
    const timer = window.setInterval(() => { void poll(); }, 45000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  });
</script>
