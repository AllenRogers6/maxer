<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;
</script>

<svelte:head><title>Sources · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">SOURCE COVERAGE</p>
  <h1>Employer boards</h1>
  <p class="muted">Greenhouse and Lever connections retrieve published openings for the employer board you configure. They are not universal job-search indexes.</p>
  {#if data.sources.length}
    <div class="job-list">
      {#each data.sources as source}
        <article class="job-card"><div><h3>{source.displayName}</h3><p>{source.kind} · {source.identifier}</p><small>{source.lastSuccessAt ? 'Last successful retrieval: ' + new Date(source.lastSuccessAt).toLocaleString() : 'Not searched yet'}</small></div><span class="status-dot status-on">Enabled</span></article>
      {/each}
    </div>
  {:else}
    <div class="empty-state"><h2>No sources configured</h2><p>Add an employer board from the dashboard.</p><a class="text-link" href="/">Return to dashboard</a></div>
  {/if}
</main>
