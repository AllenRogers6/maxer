<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;
  let errorMessage = '';
  let savingId = '';

  async function setEnabled(id: string, enabled: boolean) {
    savingId = id;
    errorMessage = '';
    try {
      const response = await fetch('/api/sources/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Source update failed.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Source update failed.';
    } finally { savingId = ''; }
  }
</script>

<svelte:head><title>Sources · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">SOURCE COVERAGE</p>
  <h1>Employer boards</h1>
  <p class="muted">Greenhouse and Lever connections retrieve published openings for the employer board you configure. They are not universal job-search indexes.</p>
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if data.sources.length}
    <div class="job-list">
      {#each data.sources as source}
        <article class="job-card"><div><h3>{source.displayName}</h3><p>{source.kind} · {source.identifier}</p><small>{source.lastSuccessAt ? 'Last successful retrieval: ' + new Date(source.lastSuccessAt).toLocaleString() : 'Not searched yet'}</small>{#if source.lastErrorAt}<small class="error">Last fetch failed: {source.lastErrorCode ?? 'Unknown error'}</small>{/if}</div><div class="job-actions"><span class="status-dot" class:status-on={source.enabled}>{source.enabled ? 'Enabled' : 'Disabled'}</span><button class="secondary" disabled={savingId === source.id} onclick={() => setEnabled(source.id, !source.enabled)}>{source.enabled ? 'Disable' : 'Enable'}</button></div></article>
      {/each}
    </div>
  {:else}
    <div class="empty-state"><h2>No sources configured</h2><p>Add an employer board from the dashboard.</p><a class="text-link" href="/">Return to dashboard</a></div>
  {/if}
</main>
