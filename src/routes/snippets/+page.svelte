<script lang="ts">
  import DocumentDiff from '#lib/components/ui/DocumentDiff.svelte';
  import type { PageData } from './$types.js';
  export let data: PageData;
  type Snippet = PageData['snippets'][number];
  let snippets: Snippet[] = data.snippets;
  let busyId = '';
  let errorMessage = '';
  let notice = '';
  $: snippets = data.snippets;

  async function reviewUpdatedSource(snippet: Snippet) {
    busyId = snippet.id; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/resume-snippets/' + snippet.id, { method: 'PATCH' });
      const result = await response.json() as { snippet?: Snippet; error?: string };
      if (!response.ok || !result.snippet) throw new Error(result.error ?? 'Updated evidence could not be reviewed.');
      snippets = snippets.map((item) => item.id === snippet.id ? result.snippet! : item);
      notice = 'Updated source reviewed. The snippet now matches the current confirmed profile entry.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Updated evidence could not be reviewed.';
    } finally {
      busyId = '';
    }
  }

  async function copySnippet(snippet: Snippet) {
    if (snippet.isStale) return;
    try {
      await navigator.clipboard.writeText(snippet.snippetText);
      notice = 'Copied "' + snippet.label + '".';
      errorMessage = '';
    } catch {
      errorMessage = 'Clipboard access was denied. Select and copy the source text manually.';
    }
  }

  async function removeSnippet(snippet: Snippet) {
    busyId = snippet.id; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/resume-snippets/' + snippet.id, { method: 'DELETE' });
      const result = await response.json() as { ok?: boolean; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? 'Snippet could not be deleted.');
      snippets = snippets.filter((item) => item.id !== snippet.id);
      notice = 'Removed "' + snippet.label + '".';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Snippet could not be deleted.';
    } finally {
      busyId = '';
    }
  }
</script>

<svelte:head>
  <title>Reusable evidence snippets · Maxer</title>
  <meta name="description" content="Manage reviewed, source-linked resume evidence snippets." />
</svelte:head>

<main class="content standalone">
  <a class="back-link" href="/resumes">← Resume profile</a>
  <p class="eyebrow">SOURCE-LINKED EVIDENCE</p>
  <h1>Reusable snippets</h1>
  <p class="muted">Each snippet stores the verbatim text and SHA-256 hash of a confirmed profile entry. Maxer flags changes and requires you to review the source diff before refreshing or reusing it.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if snippets.length}
    <div class="job-list">
      {#each snippets as snippet (snippet.id)}
        <article class="job-card">
          <div class="job-main">
            <div class="job-title-row">
              <h2>{snippet.label}</h2>
              <span class:warning-text={snippet.isStale} class="fine-print">{snippet.isStale ? 'Source changed' : 'Current'}</span>
            </div>
            <p class="fine-print">{snippet.sourceSection} · reviewed {new Date(snippet.reviewedAt).toLocaleString()}</p>
            <p>{snippet.snippetText}</p>
            <p class="fine-print">Source hash: {snippet.sourceHash}</p>
            {#if snippet.isStale}
              <section class="application-preparation">
                <strong>{snippet.sourceMissing ? 'Original profile entry no longer exists.' : 'The confirmed profile entry changed.'}</strong>
                {#if snippet.currentSourceText !== null}
                  <p class="fine-print">Compare the saved wording with the current source before refreshing this snippet.</p>
                  <DocumentDiff before={snippet.sourceText} after={snippet.currentSourceText} />
                  <button class="primary" type="button" onclick={() => reviewUpdatedSource(snippet)} disabled={busyId === snippet.id}>{busyId === snippet.id ? 'Saving review…' : 'Confirm updated source'}</button>
                {:else}
                  <p class="fine-print">This snippet cannot be refreshed because its source entry was removed. Delete it or create a new snippet from current profile evidence.</p>
                {/if}
              </section>
            {/if}
          </div>
          <div class="job-actions">
            <button class="secondary" type="button" onclick={() => copySnippet(snippet)} disabled={snippet.isStale || busyId === snippet.id}>Copy snippet</button>
            <button class="quiet-button" type="button" onclick={() => removeSnippet(snippet)} disabled={busyId === snippet.id}>Delete</button>
          </div>
        </article>
      {/each}
    </div>
  {:else}
    <section class="panel section">
      <h2>No saved snippets</h2>
      <p class="muted">Generate a tailored resume, open its evidence analysis, and save any supported experience bullet as a reusable snippet.</p>
      <a class="primary" href="/resumes">Review your resume profile</a>
    </section>
  {/if}
</main>
