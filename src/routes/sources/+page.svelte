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
  <section class="panel">
    <h2>Find an employer board identifier</h2>
    <p>Use the employer's public career page and enter only its board or site identifier on the dashboard. Do not paste the full URL.</p>
    <h3>Greenhouse</h3>
    <p>For a hosted board URL such as <code>https://boards.greenhouse.io/acme</code>, enter <code>acme</code>. This final URL segment is the Greenhouse board token.</p>
    <p><a href="https://support.greenhouse.io/hc/en-us/articles/5888210160155-Find-your-job-board-URL" target="_blank" rel="noopener noreferrer">How to find a Greenhouse board URL</a> · <a href="https://docs.greenhouse.io/job-board" target="_blank" rel="noopener noreferrer">Greenhouse Job Board API</a></p>
    <h3>Lever</h3>
    <p>For a Lever career page such as <code>https://jobs.lever.co/acme</code>, enter <code>acme</code>. Lever uses a site name to namespace an employer's postings; it is often the company name without spaces.</p>
    <p><a href="https://github.com/lever/postings-api" target="_blank" rel="noopener noreferrer">Lever Postings API guide</a></p>
    <p class="fine-print">Each connector retrieves postings for the configured employer only. It does not search every employer or the entire local job market.</p>
    <a class="text-link" href="/">Go to dashboard to add a board</a>
  </section>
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
