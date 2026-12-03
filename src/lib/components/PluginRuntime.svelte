<script lang="ts">
  // oxlint-disable eslint/no-await-in-loop -- preserve ordered browser state, stream backpressure, provider pagination/rate limits, and resource cleanup.
  import { afterUpdate, onMount } from 'svelte';
  import { goto, invalidateAll } from '$app/navigation';
  import { showToast } from '#lib/ui/toasts.js';
  import { pluginPages, setPluginRuntimeBridge } from '#lib/ui/plugin-runtime.js';
  import type { PluginPermission, PluginPageContribution, PluginJobDecoration, RuntimePlugin } from '#lib/plugins/types.js';
  import { createPluginSandboxDocument } from '#lib/plugins/sandbox.js';
  import { parsePluginInboundMessage } from '#lib/plugins/message-schema.js';
  import { isPluginReadableJobSource } from '#lib/plugins/job-source-policy.js';

  export let plugins: RuntimePlugin[] = [];
  export let activePluginId = '';
  export let currentPageId = '';

  interface PendingHook {
    pluginId: string;
    resolve: (value: unknown) => void;
    timer: ReturnType<typeof setTimeout>;
  }

  let frames: Record<string, HTMLIFrameElement> = {};
  const readyPlugins = new Set<string>();
  const defaultPageSelections = new Set<string>();
  const pendingHooks = new Map<string, PendingHook>();
  const pendingEvents = new Map<string, Array<{ name: string; payload: unknown }>>();
  const readinessWaiters = new Map<string, Array<(ready: boolean) => void>>();
  const rpcWindows = new Map<string, { startedAt: number; count: number }>();
  let requestSequence = 0;
  let lastRouteKey = '';

  function hasPermission(plugin: RuntimePlugin, permission: PluginPermission): boolean {
    return plugin.permissions.includes(permission);
  }

  function post(pluginId: string, message: Record<string, unknown>): void {
    frames[pluginId]?.contentWindow?.postMessage({
      scope: 'maxer-plugin-host',
      pluginId,
      ...message
    }, '*');
  }

  function handleFrameLoad(plugin: RuntimePlugin): void {
    post(plugin.id, {
      type: 'init',
      info: { id: plugin.id, name: plugin.name, version: plugin.version, description: plugin.description },
      assets: plugin.assets ?? {},
      pageId: activePluginId === plugin.id ? currentPageId || null : null
    });
    readyPlugins.add(plugin.id);
    for (const resolve of readinessWaiters.get(plugin.id) ?? []) resolve(true);
    readinessWaiters.delete(plugin.id);
    for (const event of pendingEvents.get(plugin.id) ?? []) {
      post(plugin.id, { type: 'event', name: event.name, payload: event.payload });
    }
    pendingEvents.delete(plugin.id);
  }

  function waitUntilReady(pluginId: string): Promise<boolean> {
    if (readyPlugins.has(pluginId)) return Promise.resolve(true);
    return new Promise((resolve) => {
      const waiters = readinessWaiters.get(pluginId) ?? [];
      readinessWaiters.set(pluginId, waiters);
      let settled = false;
      const finish = (ready: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        readinessWaiters.set(pluginId, (readinessWaiters.get(pluginId) ?? []).filter((item) => item !== finish));
        resolve(ready);
      };
      waiters.push(finish);
      const timer = setTimeout(() => finish(false), 2000);
    });
  }

  function allowRpc(pluginId: string): boolean {
    const now = Date.now();
    const current = rpcWindows.get(pluginId);
    if (!current || now - current.startedAt >= 60000) {
      rpcWindows.set(pluginId, { startedAt: now, count: 1 });
      return true;
    }
    if (current.count >= 60) return false;
    current.count += 1;
    return true;
  }

  function registerPage(plugin: RuntimePlugin, value: unknown): void {
    if (!hasPermission(plugin, 'ui.pages') || !value || typeof value !== 'object' || Array.isArray(value)) return;
    const page = value as Record<string, unknown>;
    const id = typeof page.id === 'string' ? page.id : '';
    const title = typeof page.title === 'string' ? page.title.trim() : '';
    const description = typeof page.description === 'string' ? page.description.trim() : '';
    if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(id) || !title || title.length > 60 || description.length > 200) return;
    const contribution: PluginPageContribution = { pluginId: plugin.id, pluginName: plugin.name, id, title, description };
    pluginPages.update((items) => [
      ...items.filter((item) => item.pluginId !== plugin.id || item.id !== id),
      contribution
    ].slice(0, 100));
    if (plugin.id === activePluginId && currentPageId === id) {
      post(plugin.id, { type: 'page-change', pageId: id });
    } else if (plugin.id === activePluginId && !currentPageId && !defaultPageSelections.has(plugin.id)) {
      defaultPageSelections.add(plugin.id);
      post(plugin.id, { type: 'page-change', pageId: id });
    }
  }

  function safeJob(value: unknown): Record<string, unknown> {
    const job = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const text = (key: string, max: number) => typeof job[key] === 'string' ? (job[key] as string).slice(0, max) : '';
    const number = (key: string) => typeof job[key] === 'number' && Number.isFinite(job[key]) ? job[key] : null;
    return {
      id: text('id', 80), title: text('title', 250), employerName: text('employerName', 200),
      locationText: text('locationText', 250), employmentType: text('employmentType', 80),
      workArrangement: text('workArrangement', 40), postedAt: text('postedAt', 50),
      score: number('score'), payMinCents: number('payMinCents'), payMaxCents: number('payMaxCents'),
      descriptionText: text('descriptionText', 2000)
    };
  }

  function safeApplication(value: unknown): Record<string, unknown> {
    const application = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const text = (key: string, max: number) => typeof application[key] === 'string' ? (application[key] as string).slice(0, max) : null;
    return {
      id: text('id', 80), jobPostingId: text('jobPostingId', 80), title: text('title', 250),
      employerName: text('employerName', 200), locationText: text('locationText', 250),
      status: text('status', 40), appliedAt: text('appliedAt', 50),
      followUpAt: text('followUpAt', 50), updatedAt: text('updatedAt', 50)
    };
  }

  async function handleRpc(plugin: RuntimePlugin, message: Record<string, unknown>): Promise<unknown> {
    const args = message.args && typeof message.args === 'object' && !Array.isArray(message.args)
      ? message.args as Record<string, unknown> : {};
    switch (message.method) {
      case 'jobs.save':
      case 'jobs.hide': {
        if (!hasPermission(plugin, 'jobs.modify')) throw new Error('Grant the jobs.modify permission to change job dispositions.');
        const jobId = typeof args.jobId === 'string' && /^[0-9a-f-]{36}$/i.test(args.jobId) ? args.jobId : '';
        if (!jobId) throw new Error('A valid job ID is required.');
        const response = await fetch('/api/jobs/' + encodeURIComponent(jobId) + '/disposition', {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ state: message.method === 'jobs.save' ? 'saved' : 'hidden' })
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? 'The job could not be updated.');
        await invalidateAll();
        emitEvent('jobs.disposition.changed', { jobId, state: message.method === 'jobs.save' ? 'saved' : 'hidden' });
        return true;
      }
      case 'data.jobs': {
        if (!hasPermission(plugin, 'jobs.read')) throw new Error('Grant the jobs.read permission to read job data.');
        const response = await fetch('/api/jobs', { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error('Job data could not be loaded.');
        const result = await response.json() as { jobs?: unknown[] };
        const jobs = (Array.isArray(result.jobs) ? result.jobs : []).filter((value) =>
          Boolean(value && typeof value === 'object' && !Array.isArray(value) &&
            isPluginReadableJobSource((value as Record<string, unknown>).sourceNames))
        );
        return jobs.slice(0, 20).map(safeJob);
      }
      case 'data.applications': {
        if (!hasPermission(plugin, 'applications.read')) throw new Error('Grant the applications.read permission to read application data.');
        const response = await fetch('/api/applications', { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error('Application data could not be loaded.');
        const result = await response.json() as { applications?: unknown[] };
        return (Array.isArray(result.applications) ? result.applications : []).slice(0, 50).map(safeApplication);
      }
      case 'data.planner': {
        if (!hasPermission(plugin, 'planner.read')) throw new Error('Grant the planner.read permission to read planner summaries.');
        const response = await fetch('/api/plugins/data/planner', { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error('Planner data could not be loaded.');
        const result = await response.json() as { items?: unknown[] };
        return (Array.isArray(result.items) ? result.items : []).slice(0, 100).map((value) => {
          const item = value && typeof value === 'object' && !Array.isArray(value)
            ? value as Record<string, unknown> : {};
          const text = (key: string, max: number) => typeof item[key] === 'string' ? (item[key] as string).slice(0, max) : '';
          return {
            id: text('id', 80),
            kind: text('kind', 40),
            title: text('title', 160),
            startsAt: text('startsAt', 50),
            endsAt: item.endsAt === null ? null : text('endsAt', 50),
            completed: item.completed === true
          };
        });
      }
      case 'data.networking': {
        if (!hasPermission(plugin, 'networking.read')) throw new Error('Grant the networking.read permission to read contact summaries.');
        const response = await fetch('/api/plugins/data/networking', { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error('Networking data could not be loaded.');
        const result = await response.json() as { contacts?: unknown[] };
        return (Array.isArray(result.contacts) ? result.contacts : []).slice(0, 100).map((value) => {
          const contact = value && typeof value === 'object' && !Array.isArray(value)
            ? value as Record<string, unknown> : {};
          const text = (key: string, max: number) => typeof contact[key] === 'string' ? (contact[key] as string).slice(0, max) : '';
          return {
            id: text('id', 80),
            fullName: text('fullName', 120),
            company: text('company', 160),
            role: text('role', 160),
            relationshipType: text('relationshipType', 40),
            status: text('status', 30),
            nextFollowUpAt: contact.nextFollowUpAt === null ? null : text('nextFollowUpAt', 50),
            lastContactedAt: contact.lastContactedAt === null ? null : text('lastContactedAt', 50)
          };
        });
      }
      case 'storage.get': {
        if (!hasPermission(plugin, 'storage')) throw new Error('Grant the storage permission to use plugin storage.');
        const key = typeof args.key === 'string' ? args.key : '';
        const response = await fetch('/api/plugins/' + encodeURIComponent(plugin.id) + '/storage?key=' + encodeURIComponent(key));
        const result = await response.json() as { value?: unknown; error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Plugin storage could not be read.');
        return result.value ?? null;
      }
      case 'storage.set': {
        if (!hasPermission(plugin, 'storage')) throw new Error('Grant the storage permission to use plugin storage.');
        const response = await fetch('/api/plugins/' + encodeURIComponent(plugin.id) + '/storage', {
          method: 'PUT',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ key: args.key, value: args.value })
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? 'Plugin storage could not be saved.');
        return true;
      }
      case 'storage.remove': {
        if (!hasPermission(plugin, 'storage')) throw new Error('Grant the storage permission to use plugin storage.');
        const response = await fetch('/api/plugins/' + encodeURIComponent(plugin.id) + '/storage', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ key: args.key })
        });
        const result = await response.json() as { error?: string; removed?: boolean };
        if (!response.ok) throw new Error(result.error ?? 'Plugin storage could not be removed.');
        return Boolean(result.removed);
      }
      case 'ui.toast': {
        if (!hasPermission(plugin, 'ui.notifications')) throw new Error('Grant the ui.notifications permission to show notifications.');
        const messageText = typeof args.message === 'string' ? args.message.trim().slice(0, 240) : '';
        if (!messageText) throw new Error('A notification message is required.');
        const tone = ['neutral', 'success', 'warning', 'error'].includes(String(args.tone)) ? args.tone as 'neutral' | 'success' | 'warning' | 'error' : 'neutral';
        showToast(plugin.name + ': ' + messageText, { tone });
        return true;
      }
      case 'ui.navigate': {
        if (!hasPermission(plugin, 'ui.navigation')) throw new Error('Grant the ui.navigation permission to navigate Maxer.');
        const path = typeof args.path === 'string' ? args.path : '';
        if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || /[\r\n]/.test(path)) throw new Error('Only internal Maxer paths are allowed.');
        const url = new URL(path, window.location.origin);
        if (url.origin !== window.location.origin || url.pathname.startsWith('/api/') || url.pathname.startsWith('/_app/')) throw new Error('Only Maxer interface pages can be opened.');
        await goto(url.pathname + url.search + url.hash);
        return true;
      }
      default:
        throw new Error('The requested plugin API method is not available.');
    }
  }

  function validateJobDecoration(value: unknown): PluginJobDecoration {
    const combined = Array.isArray(value) ? value : [value];
    const badges: string[] = [];
    let scoreAdjustment = 0;
    for (const item of combined) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const result = item as Record<string, unknown>;
      if (Array.isArray(result.badges)) {
        for (const badge of result.badges) {
          if (typeof badge !== 'string') continue;
          const label = badge.trim().slice(0, 32);
          if (label && !badges.includes(label)) badges.push(label);
          if (badges.length >= 5) break;
        }
      }
      if (typeof result.scoreAdjustment === 'number' && Number.isFinite(result.scoreAdjustment)) {
        scoreAdjustment += Math.max(-10, Math.min(10, Math.round(result.scoreAdjustment)));
      }
    }
    return { badges, scoreAdjustment: Math.max(-20, Math.min(20, scoreAdjustment)) };
  }

  function invokeHook(plugin: RuntimePlugin, hook: string, payload: unknown): Promise<unknown> {
    if (!readyPlugins.has(plugin.id)) return Promise.resolve([]);
    const requestId = 'hook-' + (++requestSequence);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        pendingHooks.delete(requestId);
        resolve([]);
      }, 650);
      pendingHooks.set(requestId, { pluginId: plugin.id, resolve, timer });
      post(plugin.id, { type: 'invoke-hook', hook, requestId, payload });
    });
  }

  async function runHook(name: string, payload: unknown): Promise<PluginJobDecoration> {
    const permission = name === 'jobs.decorate' ? 'jobs.decorate' : name === 'applications.decorate' ? 'applications.read' : null;
    if (!permission) return { badges: [], scoreAdjustment: 0 };
    const eligible = plugins.filter((plugin) => hasPermission(plugin, permission) && plugin.sourceCode.trim());
    const ready = await Promise.all(eligible.map((plugin) => waitUntilReady(plugin.id)));
    const active = eligible.filter((_plugin, index) => ready[index]);
    const results = await Promise.all(active.map((plugin) => invokeHook(plugin, name, payload)));
    return validateJobDecoration(results.flatMap((value) => Array.isArray(value) ? value : [value]));
  }

  function emitEvent(name: string, payload: unknown): void {
    const permission: Partial<Record<string, PluginPermission>> = {
      'jobs.loaded': 'jobs.read',
      'job.selected': 'jobs.read',
      'applications.loaded': 'applications.read',
      'application.status.changed': 'applications.read',
      'jobs.disposition.changed': 'jobs.read'
    };
    const required = permission[name];
    if (!required) return;
    for (const plugin of plugins) {
      if (!hasPermission(plugin, required)) continue;
      if (readyPlugins.has(plugin.id)) post(plugin.id, { type: 'event', name, payload });
      else {
        const queue = pendingEvents.get(plugin.id) ?? [];
        if (queue.length >= 20) queue.shift();
        queue.push({ name, payload });
        pendingEvents.set(plugin.id, queue);
      }
    }
  }

  function handleMessage(event: MessageEvent): void {
    if (event.origin !== 'null' || !event.data || typeof event.data !== 'object') return;
    const pluginId = (event.data as Record<string, unknown>).pluginId;
    if (typeof pluginId !== 'string') return;
    const plugin = plugins.find((item) => item.id === pluginId);
    if (!plugin || event.source !== frames[plugin.id]?.contentWindow) return;
    try {
      const serialized = JSON.stringify(event.data);
      if (typeof serialized !== 'string' || serialized.length > 65536) return;
    } catch {
      return;
    }
    const message = parsePluginInboundMessage(event.data);
    if (!message || message.pluginId !== plugin.id) return;
    if (message.type === 'diagnostic' && message.event === 'plugin.error') {
      const source = typeof message.source === 'string' ? message.source.slice(0, 80) : 'plugin';
      const name = typeof message.exceptionType === 'string' ? message.exceptionType.slice(0, 100) : 'PluginError';
      const errorMessage = typeof message.message === 'string' ? message.message.slice(0, 1600) : 'A plugin callback failed.';
      const stack = typeof message.stack === 'string' ? message.stack.slice(0, 10000) : '';
      void fetch('/api/diagnostics/client', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          event: 'plugin.error',
          name,
          message: name + ': ' + errorMessage,
          stack,
          pluginId: plugin.id,
          source
        })
      }).catch(() => undefined);
      return;
    }
    if (message.type === 'register-page') {
      registerPage(plugin, message.page);
      return;
    }
    if (message.type === 'rpc' && typeof message.requestId === 'string' && typeof message.method === 'string') {
      if (!allowRpc(plugin.id)) {
        post(plugin.id, { type: 'rpc-result', requestId: message.requestId, ok: false, error: 'Plugin API rate limit exceeded. Try again in a minute.' });
        return;
      }
      void handleRpc(plugin, message as unknown as Record<string, unknown>).then((result) => {
        post(plugin.id, { type: 'rpc-result', requestId: message.requestId, ok: true, result });
        return result;
      }).catch((error) => {
        const exception = error instanceof Error ? error : null;
        post(plugin.id, { type: 'rpc-result', requestId: message.requestId, ok: false, error: 'Plugin request failed. Check System diagnostics.' });
        void fetch('/api/diagnostics/client', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            event: 'plugin.error',
            name: exception?.name ?? 'PluginError',
            message: exception?.message ?? 'A plugin API request failed.',
            stack: exception?.stack ?? ''
          })
        }).catch(() => undefined);
      });
      return;
    }
    if (message.type === 'hook-result' && typeof message.requestId === 'string') {
      const pending = pendingHooks.get(message.requestId);
      if (!pending || pending.pluginId !== plugin.id) return;
      clearTimeout(pending.timer);
      pendingHooks.delete(message.requestId);
      pending.resolve(message.result);
    }
  }

  onMount(() => {
    pluginPages.set([]);
    window.addEventListener('message', handleMessage);
    setPluginRuntimeBridge({ emitEvent, runHook });
    return () => {
      window.removeEventListener('message', handleMessage);
      setPluginRuntimeBridge(null);
      for (const pending of pendingHooks.values()) {
        clearTimeout(pending.timer);
        pending.resolve([]);
      }
      pendingHooks.clear();
      for (const waiters of readinessWaiters.values()) {
        for (const resolve of waiters) resolve(false);
      }
      readinessWaiters.clear();
      pendingEvents.clear();
      readyPlugins.clear();
      defaultPageSelections.clear();
      rpcWindows.clear();
      pluginPages.set([]);
    };
  });

  afterUpdate(() => {
    const key = activePluginId + ':' + currentPageId;
    if (key === lastRouteKey) return;
    lastRouteKey = key;
    if (activePluginId && readyPlugins.has(activePluginId)) {
      post(activePluginId, { type: 'page-change', pageId: currentPageId || null });
    }
  });

</script>

<div class="plugin-runtime">
  {#each plugins.filter((plugin) => plugin.sourceCode.trim().length > 0) as plugin (plugin.id)}
    <iframe
      bind:this={frames[plugin.id]}
      srcdoc={createPluginSandboxDocument(plugin.sourceCode)}
      sandbox="allow-scripts"
      title={'Maxer plugin: ' + plugin.name}
      class:active={activePluginId === plugin.id}
      aria-hidden={activePluginId !== plugin.id}
      referrerpolicy="no-referrer"
      onload={() => handleFrameLoad(plugin)}
    ></iframe>
  {/each}
</div>

<style>
  .plugin-runtime iframe { display: none; width: 100%; min-height: 680px; border: 1px solid var(--mx-border); border-radius: 14px; background: transparent; }
  .plugin-runtime iframe.active { display: block; }
</style>
