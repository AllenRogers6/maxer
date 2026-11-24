<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;
</script>

<svelte:head><title>Submission receipt · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/needs-you">← Needs you</a>
  <p class="eyebrow">LOCAL SUBMISSION RECORD</p>
  <h1>Submission receipt</h1>
  <h2>{data.receipt.application.employerName} · {data.receipt.application.title}</h2>
  <p class="muted">This record is stored in your local Maxer workspace. It contains the confirmation result, sanitized page metadata, and matching email links when available. It does not store the full employer page or email body.</p>

  {#if data.receipt.application.appliedAt}
    <p><strong>Applied:</strong> {new Date(data.receipt.application.appliedAt).toLocaleString()}</p>
  {/if}
  <section class="panel application-preparation">
    <h2>Submission attempts</h2>
    {#if data.receipt.runs.length}
      <div class="account-list">
        {#each data.receipt.runs as run}
          {@const snapshot = run.confirmationSnapshot as Record<string, unknown> | null}
          <article class="account-card">
            <h3>{run.status.replaceAll('_', ' ')}</h3>
            <p class="fine-print">{new Date(run.createdAt).toLocaleString()}{#if run.completedAt} · Completed {new Date(run.completedAt).toLocaleString()}{/if}</p>
            {#if snapshot}
              <p>{String(snapshot.result ?? 'No confirmation detail saved.')}</p>
              {#if run.error}<p class="fine-print">Verification note: {run.error}</p>{/if}
              {#if snapshot.pageTitle}<p><strong>Page:</strong> {String(snapshot.pageTitle)}</p>{/if}
              {#if snapshot.evidenceExcerpt}<blockquote>{String(snapshot.evidenceExcerpt)}</blockquote>{/if}
              {#if snapshot.httpStatus}<p class="fine-print">HTTP status: {String(snapshot.httpStatus)}</p>{/if}
              {#if snapshot.pageUrl}<a class="text-link" href={String(snapshot.pageUrl)} target="_blank" rel="noopener noreferrer">Open recorded employer page</a>{/if}
            {:else}
              <p class="muted">{run.error ?? 'No confirmation snapshot was recorded for this attempt.'}</p>
            {/if}
          </article>
        {/each}
      </div>
    {:else}
      <p class="muted">No submission attempts are associated with this application.</p>
    {/if}
  </section>

  <section class="panel application-preparation">
    <h2>Matching confirmation emails</h2>
    {#if data.receipt.emailEvidence.length}
      <div class="account-list">
        {#each data.receipt.emailEvidence as email}
          <article class="account-card">
            <h3>{email.subject}</h3>
            <p>{email.senderDomain} · {new Date(email.messageDate).toLocaleString()}</p>
            <p class="fine-print">Matched signals: {email.matchedSignals.join(', ') || 'Confirmation signals stored'}</p>
            {#if email.messageUrl}<a class="text-link" href={email.messageUrl} target="_blank" rel="noopener noreferrer">Open employer email link</a>{/if}
          </article>
        {/each}
      </div>
    {:else}
      <p class="muted">No confirmation email has been matched to this application.</p>
    {/if}
  </section>
</main>
