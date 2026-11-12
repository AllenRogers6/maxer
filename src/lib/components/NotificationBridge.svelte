<script lang="ts">
  import { onMount } from 'svelte';
  import type { LayoutData } from '../routes/$types.js';

  export let data: LayoutData;

  onMount(() => {
    if (!data.authenticated || !data.browserNotificationsEnabled || !('Notification' in window) || Notification.permission !== 'granted') return;
    let cursor = new Date(Date.now() - 30000).toISOString();
    let active = true;
    const poll = async () => {
      try {
        const response = await fetch('/api/notifications?after=' + encodeURIComponent(cursor), { cache: 'no-store' });
        if (!response.ok) return;
        const result = await response.json() as { notifications?: Array<{ id: string; title: string; body: string; href: string | null; createdAt: string }> };
        for (const item of [...(result.notifications ?? [])].reverse()) {
          if (item.createdAt > cursor) cursor = item.createdAt;
          if (!active) return;
          const notification = new Notification(item.title, { body: item.body, tag: item.id, icon: '/favicon.png' });
          notification.onclick = () => {
            window.focus();
            window.location.assign(item.href ?? '/');
            notification.close();
          };
        }
      } catch {
        // Browser alerts are best-effort; notification records remain available in Maxer.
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
