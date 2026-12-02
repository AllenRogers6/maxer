<script lang="ts">
  import { page } from '$app/state';
  $: notFound = page.status === 404;
</script>

<svelte:head>
  <title>{page.status} · Maxer</title>
  <meta name="robots" content="noindex, nofollow" />
</svelte:head>

<main class="content standalone">
  <section class="panel error-page" aria-labelledby="error-title">
    <p class="eyebrow">{page.status} · {notFound ? 'PAGE NOT FOUND' : 'WORKSPACE ERROR'}</p>
    <h1 id="error-title">{notFound ? 'This page could not be found.' : 'Maxer could not load this page.'}</h1>
    <p class="muted">{notFound ? 'The address may be incorrect or the page may have moved.' : 'Try again or return to your workspace. The underlying server error is not displayed here.'}</p>
    {#if page.error?.diagnosticId}
      <p class="muted diagnostic-reference">Diagnostic reference #{page.error.diagnosticId}</p>
    {/if}
    <div class="job-actions">
      <a class="primary" href="/diagnostics">Open diagnostics</a>
      <a class="secondary" href="/">Go to Jobs</a>
      <a class="secondary" href="/applications">View applications</a>
    </div>
  </section>
</main>

<style>
  .diagnostic-reference { font-size: .82rem; font-variant-numeric: tabular-nums; }
</style>
