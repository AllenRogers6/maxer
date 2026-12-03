<script lang="ts">
  import { onMount } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  export let data: PageData;
  let events = data.events;
  let summary = data.summary;
  let level = 'all';
  let scope = 'all';
  let busy = false;
  let notice = '';
  let errorMessage = '';
  let clearDialogOpen = false;
  const scopes = ['server','http','browser','auto-apply','browser-worker','worker','scheduler','database','security','client','system','application','local-ai','plugins'];
  $: errorCount = summary.byLevel.error + summary.byLevel.fatal;
  $: hasFilters = level !== 'all' || scope !== 'all';

  function healthTone(state: string): 'success' | 'warning' | 'danger' | 'neutral' {
    if (state === 'healthy') return 'success';
    if (state === 'warning') return 'warning';
    return 'neutral';
  }

  function healthLabel(state: string): string {
    if (state === 'healthy') return 'Healthy';
    if (state === 'warning') return 'Needs attention';
    if (state === 'inactive') return 'Inactive';
    return 'Unknown';
  }

  function formatFileSize(bytes: number | null): string {
    if (bytes === null) return 'Size unavailable';
    if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB';
    if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB';
    if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
    return bytes + ' bytes';
  }

  function formatBytes(bytes: number | null): string {
    if (bytes === null) return 'Unavailable';
    if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB free';
    if (bytes >= 1024 ** 2) return Math.round(bytes / 1024 ** 2) + ' MB free';
    return Math.round(bytes / 1024) + ' KB free';
  }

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
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Could not load diagnostic events.';
    } finally {
      busy = false;
    }
  }

  async function confirmClearEvents() {
    if (busy) return;
    clearDialogOpen = false;
    busy = true;
    errorMessage = '';
    let refreshAfterClear = false;
    try {
      const query = scope === 'all' ? '' : '?scope=' + encodeURIComponent(scope);
      const response = await fetch('/api/debug/events' + query, { method: 'DELETE' });
      if (!response.ok) throw new Error('Could not clear diagnostics (' + response.status + ').');
      notice = scope === 'all' ? 'All diagnostic events cleared.' : 'Events cleared for ' + scope + '.';
      refreshAfterClear = true;
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Could not clear diagnostic events.';
    } finally {
      busy = false;
      if (refreshAfterClear) await refresh();
    }
  }

  function clearFilters() {
    level = 'all';
    scope = 'all';
    void refresh();
  }

  function levelTone(value: string): 'danger' | 'warning' | 'info' | 'neutral' {
    if (value === 'fatal' || value === 'error') return 'danger';
    if (value === 'warn') return 'warning';
    if (value === 'info') return 'info';
    return 'neutral';
  }

  onMount(() => {
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    refreshVisible();
    const timer = window.setInterval(refreshVisible, 15000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshVisible);
    };
  });
</script>

<svelte:head>
  <title>System diagnostics · Maxer</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta name="description" content="Review local application, browser, worker, and system diagnostics." />
</svelte:head>

<main class="content diagnostics-page">
  <PageHeader
    title="Diagnostics"
    description="Review server, browser, background worker, and client-side events. Sensitive values are redacted before they are stored."
  >
    <svelte:fragment slot="actions">

    <button  class="secondary" type="button" onclick={refresh} disabled={busy}>
      <Icon name="refresh" size={16} />{busy ? 'Refreshing…' : 'Refresh'}
    </button>
    <button  class="quiet-button diagnostics-clear" type="button" onclick={() => clearDialogOpen = true} disabled={busy || events.length === 0}>
      <Icon name="delete_sweep" size={17} />Clear logs
    </button>
    </svelte:fragment>
  </PageHeader>

  <section class="diagnostic-summary" aria-label="Diagnostic summary">
    <article><span>Recent events</span><strong>{summary.total.toLocaleString()}</strong><small>Matching the current filters</small></article>
    <article><span>Errors</span><strong class:diagnostic-value-danger={errorCount > 0}>{errorCount.toLocaleString()}</strong><small>Errors and fatal events</small></article>
    <article><span>Warnings</span><strong class:diagnostic-value-warning={summary.byLevel.warn > 0}>{summary.byLevel.warn.toLocaleString()}</strong><small>Needs investigation</small></article>
    <article><span>Latest event</span><strong class="diagnostic-latest">{summary.latestAt ? new Date(summary.latestAt).toLocaleTimeString() : 'None'}</strong><small>{summary.latestAt ? new Date(summary.latestAt).toLocaleDateString() : 'No events recorded'}</small></article>
  </section>

  <section class="diagnostic-health" aria-labelledby="diagnostic-health-title">
    <div class="diagnostic-health-heading">
      <div>
        <h2 id="diagnostic-health-title">Application health</h2>
      </div>
      <p class="fine-print">Read-only checks. Some runtimes are checked only while in use.</p>
    </div>
    <div class="diagnostic-health-list">
      <article class="diagnostic-health-item">
        <div class="diagnostic-health-icon"><Icon name="database" size={18} /></div>
        <div class="diagnostic-health-copy"><strong>Database integrity</strong><p>{data.health.database.detail}</p></div>
        <Badge tone={healthTone(data.health.database.state)}>{healthLabel(data.health.database.state)}</Badge>
      </article>
      <article class="diagnostic-health-item">
        <div class="diagnostic-health-icon"><Icon name="activity" size={18} /></div>
        <div class="diagnostic-health-copy"><strong>Background worker</strong><p>{data.health.worker.detail}</p></div>
        <Badge tone={healthTone(data.health.worker.state)}>{healthLabel(data.health.worker.state)}</Badge>
      </article>
      <article class="diagnostic-health-item">
        <div class="diagnostic-health-icon"><Icon name="radar" size={18} /></div>
        <div class="diagnostic-health-copy">
          <strong>Job sources</strong>
          <p>{data.health.sources.enabled} enabled of {data.health.sources.total} configured · {data.health.sources.failing} unresolved failures</p>
          <small>{data.health.sources.lastSuccessAt ? 'Latest successful retrieval: ' + new Date(data.health.sources.lastSuccessAt).toLocaleString() : data.health.sources.detail}</small>
        </div>
        <Badge tone={healthTone(data.health.sources.state)}>{healthLabel(data.health.sources.state)}</Badge>
      </article>
      <article class="diagnostic-health-item">
        <div class="diagnostic-health-icon"><Icon name="memory" size={18} /></div>
        <div class="diagnostic-health-copy"><strong>Local AI runtime</strong><p>{data.health.localAi.detail}</p></div>
        <Badge tone={healthTone(data.health.localAi.state)}>{healthLabel(data.health.localAi.state)}</Badge>
      </article>
      <article class="diagnostic-health-item">
        <div class="diagnostic-health-icon"><Icon name="web" size={18} /></div>
        <div class="diagnostic-health-copy">
          <strong>Browser activity</strong>
          <p>{data.health.browser.activeSessions} active application sessions · {data.health.browser.profiles} saved browser profiles</p>
          <small>{data.health.browser.detail}</small>
        </div>
        <Badge tone={healthTone(data.health.browser.state)}>{data.health.browser.activeSessions > 0 ? 'In use' : 'On demand'}</Badge>
      </article>
      <article class="diagnostic-health-item">
        <div class="diagnostic-health-icon"><Icon name="hard_drive" size={18} /></div>
        <div class="diagnostic-health-copy"><strong>Maxer data volume</strong><p>{formatBytes(data.health.disk.availableBytes)}</p><small>{data.health.disk.detail}</small></div>
        <Badge tone={healthTone(data.health.disk.state)}>{healthLabel(data.health.disk.state)}</Badge>
      </article>
      <article class="diagnostic-health-item">
        <div class="diagnostic-health-icon"><Icon name="archive" size={18} /></div>
        <div class="diagnostic-health-copy">
          <strong>Database backup</strong>
          <p>{data.health.backups.lastSuccessfulAt
            ? 'Last successful backup: ' + new Date(data.health.backups.lastSuccessfulAt).toLocaleString()
            : data.health.backups.detail}</p>
          {#if data.health.backups.fileName}
            <small>{data.health.backups.fileName} · {formatFileSize(data.health.backups.sizeBytes)}</small>
          {/if}
          <small>{data.health.backups.detail}</small>
          <small>Choose the backup destination when creating a backup. Maxer stores the status record locally and does not move or upload the backup.</small>
        </div>
        <Badge tone={healthTone(data.health.backups.state)}>{healthLabel(data.health.backups.state)}</Badge>
      </article>
    </div>
  </section>

  <section class="diagnostic-toolbar" aria-label="Diagnostic filters">
    <div class="diagnostic-toolbar-heading">
      <div><p class="eyebrow">EVENT LOG</p><h2>Filter activity</h2></div>
      <div class="diagnostic-toolbar-status">
        <Badge tone={busy ? 'warning' : 'success'}>{busy ? 'Updating' : 'Live · 15s refresh'}</Badge>
        {#if hasFilters}<button class="quiet-button" type="button" onclick={clearFilters} disabled={busy}>Clear filters</button>{/if}
      </div>
    </div>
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
    <p class="fine-print">Retention: 14 days or 12,000 events. Auto-refresh pauses while this page is in the background.</p>
  </section>

  {#if errorCount > 0}
    <section class="diagnostic-recovery" aria-labelledby="diagnostic-recovery-title">
      <p class="eyebrow">GUIDED RECOVERY</p>
      <h2 id="diagnostic-recovery-title">Resolve the issue while preserving useful evidence</h2>
      <ol>
        <li>Open the newest error and inspect its structured details and stack trace. Keep the event number and any request or trace reference.</li>
        <li>For job-feed failures, review the source permission status and health history, then run the source test before retrying the search.</li>
        <li>For resume or document failures, keep the original file, check its format and size, and retry extraction only after correcting the issue.</li>
      </ol>
      <div class="diagnostic-recovery-actions">
        <a class="secondary" href="/sources">Review source health</a>
        <a class="secondary" href="/resumes">Open documents &amp; profile</a>
      </div>
    </section>
  {/if}

  {#if notice}<p class="notice diagnostic-feedback" role="status"><Icon name="check_circle" size={17} />{notice}</p>{/if}
  {#if errorMessage}<p class="error diagnostic-feedback" role="alert"><Icon name="error" size={17} />{errorMessage}</p>{/if}

  <section class="diagnostic-events" aria-label="Diagnostic events">
    {#if events.length}
      {#each [...events].reverse() as event (event.id)}
        <article class="diagnostic-event">
          <div class="diagnostic-event-heading">
            <Badge tone={levelTone(event.level)}>{event.level}</Badge>
            <strong>{event.scope} <span>·</span> {event.event}</strong>
            <time datetime={event.occurredAt}>{new Date(event.occurredAt).toLocaleString()}</time>
          </div>
          {#if event.message}<p class="diagnostic-message">{event.message}</p>{/if}
          <div class="diagnostic-meta">
            <span>Event #{event.id}</span>
            {#if event.durationMs !== null}<span>{event.durationMs} ms</span>{/if}
            {#if event.requestId}<span>Request {event.requestId}</span>{/if}
            {#if event.traceId}<span>Trace {event.traceId}</span>{/if}
          </div>
          {#if Object.keys(event.details).length}
            <details><summary><Icon name="data_object" size={15} />Structured details</summary><pre>{JSON.stringify(event.details, null, 2)}</pre></details>
          {/if}
          {#if event.stack}
            <details><summary><Icon name="terminal" size={15} />Stack trace / traceback</summary><pre>{event.stack}</pre></details>
          {/if}
        </article>
      {/each}
    {:else}
      <div class="diagnostic-empty">
        <span><Icon name={hasFilters ? 'filter_alt_off' : 'monitor_heart'} size={24} /></span>
        <h2>{hasFilters ? 'No events match these filters' : 'No diagnostic events'}</h2>
        <p>{hasFilters ? 'Try a different severity or subsystem, or clear the filters to see all recent events.' : 'Captured errors, warnings, and system activity will appear here.'}</p>
        {#if hasFilters}<button class="secondary" type="button" onclick={clearFilters}>Clear filters</button>{/if}
      </div>
    {/if}
  </section>

  <Dialog bind:open={clearDialogOpen} title="Clear diagnostic events?" description={scope === 'all' ? 'This permanently deletes all stored diagnostic events in this workspace.' : 'This permanently deletes diagnostic events recorded for ' + scope + '.'}>
    <p>This cannot be undone. Clearing the event log does not change the application, worker, or system configuration.</p>
    <div class="diagnostic-confirm-actions">
      <button class="danger-button" type="button" onclick={confirmClearEvents} disabled={busy}>Clear {scope === 'all' ? 'all events' : scope + ' events'}</button>
      <button class="secondary" type="button" onclick={() => clearDialogOpen = false} disabled={busy}>Cancel</button>
    </div>
  </Dialog>
</main>

<style>
  .diagnostic-recovery { display: grid; gap: .65rem; padding: 1rem 1.1rem; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); }
  .diagnostic-recovery .eyebrow, .diagnostic-recovery h2, .diagnostic-recovery ol { margin: 0; }
  .diagnostic-recovery h2 { font-size: 1rem; }
  .diagnostic-recovery ol { display: grid; gap: .45rem; padding-left: 1.25rem; color: var(--mx-muted); font-size: .85rem; }
  .diagnostic-recovery-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
  .diagnostics-page { display: grid; gap: 1.15rem; }
  .diagnostics-page :global(.ui-page-header) { margin-bottom: 0; }
  .diagnostics-page :global(.ui-page-description) { max-width: 720px; }
  .diagnostics-page :global(.ui-page-actions) { align-items: center; }
  .diagnostics-clear { color: var(--mx-danger); }
  .diagnostic-summary { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: .75rem; }
  .diagnostic-summary article,.diagnostic-event,.diagnostic-toolbar { min-width: 0; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); color: var(--mx-text); }
  .diagnostic-summary article { display: grid; gap: .35rem; padding: 1rem; }
  .diagnostic-summary span,.diagnostic-summary small,.diagnostic-meta,.diagnostic-event time { color: var(--mx-muted); font-size: .78rem; }
  .diagnostic-summary strong { color: var(--mx-text); font-size: 1.35rem; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
  .diagnostic-summary .diagnostic-latest { font-size: 1rem; }
  .diagnostic-value-danger { color: var(--mx-danger) !important; }
  .diagnostic-value-warning { color: var(--mx-warning) !important; }
  .diagnostic-toolbar { display: grid; grid-template-columns: minmax(0,1fr) minmax(180px,.5fr) minmax(180px,.5fr); align-items: end; gap: 1rem; padding: 1rem; }
  .diagnostic-toolbar-heading { display: flex; grid-column: 1 / -1; align-items: center; justify-content: space-between; gap: 1rem; }
  .diagnostic-toolbar-heading .eyebrow { margin: 0 0 .25rem; }
  .diagnostic-toolbar-heading h2 { margin: 0; font-size: 1rem; }
  .diagnostic-toolbar-status { display: flex; align-items: center; gap: .5rem; }
  .diagnostic-toolbar-status button { min-height: 44px; padding: 6px 9px; font-size: 11px; }
  .diagnostic-toolbar label { display: grid; gap: .35rem; min-width: 0; color: var(--mx-text); font-size: .8rem; font-weight: 650; }
  .diagnostic-toolbar select { width: 100%; min-height: 2.65rem; }
  .diagnostic-toolbar > p { grid-column: 1 / -1; margin: 0; font-size: 12px; }
  .diagnostic-feedback { display: flex; align-items: center; gap: 8px; margin: 0; }
  .diagnostic-events { display: grid; gap: .75rem; }
  .diagnostic-event { padding: 1rem; }
  .diagnostic-event-heading { display: flex; align-items: center; gap: .7rem; flex-wrap: wrap; }
  .diagnostic-event-heading strong { min-width: 0; color: var(--mx-text); font-size: .88rem; overflow-wrap: anywhere; }
  .diagnostic-event-heading strong span { color: var(--mx-muted); }
  .diagnostic-event-heading time { margin-left: auto; }
  .diagnostic-message { margin: .7rem 0; color: var(--mx-text); font-size: .84rem; line-height: 1.55; overflow-wrap: anywhere; }
  .diagnostic-meta { display: flex; gap: .8rem; flex-wrap: wrap; }
  .diagnostic-event details { margin-top: .7rem; border-top: 1px solid var(--mx-border); padding-top: .55rem; }
  .diagnostic-event summary { display: inline-flex; align-items: center; gap: 5px; cursor: pointer; color: var(--mx-accent-strong); font-size: .78rem; font-weight: 650; }
  .diagnostic-event pre { overflow: auto; max-height: 22rem; margin-top: .55rem; padding: .8rem; border: 1px solid var(--mx-border); border-radius: .6rem; background: var(--mx-surface-muted); color: var(--mx-text); white-space: pre-wrap; overflow-wrap: anywhere; font-size: .76rem; }
  .diagnostic-empty { display: grid; justify-items: center; gap: .55rem; padding: 2.2rem 1rem; border: 1px dashed var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface-muted); text-align: center; }
  .diagnostic-empty > span { display: grid; width: 48px; height: 48px; place-items: center; border-radius: 14px; background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .diagnostic-empty h2 { margin: 0; font-size: 1.1rem; }
  .diagnostic-empty p { max-width: 480px; margin: 0 0 .3rem; color: var(--mx-muted); font-size: .82rem; line-height: 1.5; }
  .diagnostic-confirm-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
  @media (max-width: 900px) { .diagnostic-summary { grid-template-columns: repeat(2,minmax(0,1fr)); } }
  @media (max-width: 680px) {
    .diagnostics-page :global(.ui-page-actions) { width: 100%; }
    .diagnostics-page :global(.ui-page-actions button) { flex: 1; }
    .diagnostic-toolbar { grid-template-columns: 1fr; }
    .diagnostic-toolbar-heading { align-items: flex-start; flex-direction: column; }
    .diagnostic-toolbar > p { grid-column: 1; }
    .diagnostic-event-heading time { width: 100%; margin-left: 0; }
  }
  @media (max-width: 400px) { .diagnostic-summary { gap: .5rem; } }
</style>
