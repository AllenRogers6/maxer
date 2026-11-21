<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageData } from './$types.js';

  export let data: PageData;
  let events = data.events;
  let summary = data.summary;
  let level = 'all';
  let scope = 'all';
  let busy = false;
  let notice = '';
  let errorMessage = '';
  const scopes = ['server','http','browser','auto-apply','browser-worker','worker','scheduler','database','security','client','system','application','local-ai','plugins'];

  async function refresh() {
    if (busy) return;
    busy = true;
    errorMessage = '';
    try {
      const params = new URLSearchParams({ limit: '200' });
      if (level !== 'all') params.set('level', level);
      if (scope !== 'all') params.set('scope', scope);
      const response = await fetch('/api/debug/events?' + params.toString(), { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load diagnostics (' + response.status + ').');
      const result = await response.json() as { events: PageData['events']; summary: PageData['summary'] };
      events = result.events;
      summary = result.summary;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Could not load diagnostic events.';
    } finally {
      busy = false;
    }
  }

  async function clearEvents() {
    if (!window.confirm('Clear stored diagnostic events? This cannot be undone.')) return;
    busy = true;
    errorMessage = '';
    try {
      const query = scope === 'all' ? '' : '?scope=' + encodeURIComponent(scope);
      const response = await fetch('/api/debug/events' + query, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not clear diagnostics (' + response.status + ').');
      notice = scope === 'all' ? 'All diagnostic events cleared.' : 'Events cleared for ' + scope + '.';
      events = [];
      summary = { total: 0, byLevel: { debug: 0, info: 0, warn: 0, error: 0, fatal: 0 }, byScope: {}, latestAt: null };
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Could not clear diagnostic events.';
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    const timer = window.setInterval(() => { void refresh(); }, 8000);
    return () => window.clearInterval(timer);
  });
</script>

<svelte:head>
  <title>System diagnostics · Maxer</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="content diagnostics-page">
  <header class="page-heading">
    <div>
      <p class="eyebrow">SYSTEM HEALTH</p>
      <h1>Diagnostics</h1>
      <p class="muted">Server, browser, background worker, and client-side exceptions. Sensitive values are redacted before storage.</p>
    </div>
    <div class="heading-actions">
      <button class="secondary" type="button" onclick={refresh} disabled={busy}>Refresh</button>
      <button class="secondary danger" type="button" onclick={clearEvents} disabled={busy}>Clear logs</button>
    </div>
  </header>

  <section class="diagnostic-summary" aria-label="Diagnostic summary">
    <article><span>Recent events</span><strong>{summary.total}</strong></article>
    <article><span>Errors</span><strong>{summary.byLevel.error + summary.byLevel.fatal}</strong></article>
    <article><span>Warnings</span><strong>{summary.byLevel.warn}</strong></article>
    <article><span>Latest event</span><strong>{summary.latestAt ? new Date(summary.latestAt).toLocaleTimeString() : 'None'}</strong></article>
  </section>

  <section class="diagnostic-toolbar" aria-label="Filters">
    <label>Severity
      <select bind:value={level} onchange={() => { void refresh(); }}>
        <option value="all">All levels</option><option value="fatal">Fatal</option><option value="error">Error</option><option value="warn">Warning</option><option value="info">Info</option><option value="debug">Debug</option>
      </select>
    </label>
    <label>Subsystem
      <select bind:value={scope} onchange={() => { void refresh(); }}>
        <option value="all">All subsystems</option>
        {#each scopes as item}<option value={item}>{item}</option>{/each}
      </select>
    </label>
    <p class="fine-print">Auto-refreshes every 8 seconds. Retention: 14 days or 12,000 events.</p>
  </section>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="diagnostic-events" aria-label="Diagnostic events">
    {#if events.length}
      {#each [...events].reverse() as event (event.id)}
        <article class="diagnostic-event">
          <div class="diagnostic-event-heading">
            <span class={'diagnostic-level level-' + event.level}>{event.level}</span>
            <strong>{event.scope} · {event.event}</strong>
            <time datetime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString()}</time>
          </div>
          {#if event.message}<p>{event.message}</p>{/if}
          <div class="diagnostic-meta">
            <span>Event #{event.id}</span>
            {#if event.durationMs !== null}<span>{event.durationMs} ms</span>{/if}
            {#if event.requestId}<span>Request {event.requestId}</span>{/if}
            {#if event.traceId}<span>Trace {event.traceId}</span>{/if}
          </div>
          {#if Object.keys(event.details).length}<details><summary>Structured details</summary><pre>{JSON.stringify(event.details, null, 2)}</pre></details>{/if}
          {#if event.stack}<details><summary>Stack trace / traceback</summary><pre>{event.stack}</pre></details>{/if}
        </article>
      {/each}
    {:else}
      <div class="empty-state"><h2>No diagnostic events</h2><p>Captured errors and warnings will appear here.</p></div>
    {/if}
  </section>
</main>

<style>
  .diagnostics-page{display:grid;gap:1.25rem}
  .page-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem}
  .heading-actions{display:flex;gap:.5rem;flex-wrap:wrap}
  .diagnostic-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.75rem}
  .diagnostic-summary article,.diagnostic-event,.diagnostic-toolbar{border:1px solid var(--mx-border);border-radius:var(--mx-radius-card);background:var(--mx-surface);padding:1rem}
  .diagnostic-summary article{display:grid;gap:.35rem}
  .diagnostic-summary span,.diagnostic-meta,.diagnostic-event time{color:var(--mx-text-muted);font-size:.82rem}
  .diagnostic-summary strong{font-size:1.35rem;font-variant-numeric:tabular-nums}
  .diagnostic-toolbar{display:flex;align-items:end;gap:1rem;flex-wrap:wrap}
  .diagnostic-toolbar label{display:grid;gap:.35rem;min-width:10rem;font-weight:600}
  .diagnostic-toolbar select{min-height:2.5rem;border:1px solid var(--mx-border);border-radius:var(--mx-radius-control);padding:.4rem .6rem;background:var(--mx-surface);color:var(--mx-text)}
  .diagnostic-toolbar p{margin:0;flex:1 1 16rem}
  .diagnostic-events{display:grid;gap:.75rem}
  .diagnostic-event{min-width:0}
  .diagnostic-event-heading{display:flex;align-items:center;gap:.7rem;flex-wrap:wrap}
  .diagnostic-event-heading strong{overflow-wrap:anywhere}
  .diagnostic-event-heading time{margin-left:auto}
  .diagnostic-event p{margin:.65rem 0;overflow-wrap:anywhere}
  .diagnostic-meta{display:flex;gap:.8rem;flex-wrap:wrap}
  .diagnostic-event details{margin-top:.65rem}
  .diagnostic-event summary{cursor:pointer;color:var(--mx-accent);font-weight:600}
  .diagnostic-event pre{overflow:auto;max-height:22rem;margin-top:.5rem;padding:.8rem;border-radius:.5rem;background:var(--mx-surface-muted);white-space:pre-wrap;overflow-wrap:anywhere;font-size:.78rem}
  .diagnostic-level{display:inline-flex;padding:.2rem .5rem;border-radius:999px;border:1px solid var(--mx-border);text-transform:uppercase;font-size:.68rem;font-weight:700}
  .level-error,.level-fatal{color:var(--mx-danger)}.level-warn{color:var(--mx-warning)}
  .danger{border-color:var(--mx-danger);color:var(--mx-danger)}
  @media(max-width:760px){.page-heading{display:grid}.diagnostic-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.diagnostic-toolbar{align-items:stretch}.diagnostic-toolbar label{width:100%}.diagnostic-event-heading time{width:100%;margin-left:0}}
</style>
