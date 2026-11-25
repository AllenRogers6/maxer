<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;
  let busyId = '';
  let notice = '';
  let errorMessage = '';

  async function resolveReply(id: string, action: 'accept' | 'dismiss') {
    busyId = id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/application-replies/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Reply proposal could not be updated.');
      notice = action === 'accept' ? 'Application status updated from the reply you reviewed.' : 'Reply proposal dismissed.';
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Reply proposal could not be updated.';
    } finally {
      busyId = '';
    }
  }
</script>

<svelte:head><title>Needs you · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/applications">← Applications</a>
  <p class="eyebrow">WORKFLOW INBOX</p>
  <h1>Needs you</h1>
  <p class="muted">One place for prepared applications, pauses, uncertain outcomes, receipts, and mailbox replies that need your decision.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="panel application-preparation" aria-labelledby="prepared-heading">
    <h2 id="prepared-heading">Prepared</h2>
    {#if data.groups.prepared.length}
      <div class="account-list">
        {#each data.groups.prepared as item (item.itemId)}
          <article class="account-card" id={'item-' + item.itemId}>
            <h3>{item.employerName} · {item.title}</h3>
            <p>{item.stateLabel}</p>
            {#if item.itemStatus === 'submitting'}
              <p class="fine-print">The employer submission is in progress. Do not retry unless the outcome is marked uncertain.</p>
            {:else if item.missingFields.length}
              <ul class="preparation-list">{#each item.missingFields as field}<li>{field}</li>{/each}</ul>
            {:else}
              <p class="fine-print">No missing preparation items are currently recorded.</p>
            {/if}
            <a class="primary" href={item.primaryAction.href}>{item.primaryAction.label}</a>
          </article>
        {/each}
      </div>
    {:else}
      <p class="muted">Nothing is waiting in the prepared group.</p>
    {/if}
  </section>

  <section class="panel application-preparation" aria-labelledby="paused-heading">
    <h2 id="paused-heading">Paused</h2>
    {#if data.groups.paused.length}
      <div class="account-list">
        {#each data.groups.paused as item (item.itemId)}
          <article class="account-card" id={'item-' + item.itemId}>
            <h3>{item.employerName} · {item.title}</h3>
            <p>{item.stateLabel}</p>
            {#if item.missingFields.length}
              <ul class="preparation-list">{#each item.missingFields as field}<li>{field}</li>{/each}</ul>
            {/if}
            <a class="primary" href={item.primaryAction.href}>{item.primaryAction.label}</a>
          </article>
        {/each}
      </div>
    {:else}
      <p class="muted">No application sessions are paused.</p>
    {/if}
  </section>

  <section class="panel application-preparation" aria-labelledby="uncertain-heading">
    <h2 id="uncertain-heading">Uncertain</h2>
    {#if data.groups.uncertain.length}
      <div class="account-list">
        {#each data.groups.uncertain as item (item.itemId)}
          <article class="account-card" id={'item-' + item.itemId}>
            <h3>{item.employerName} · {item.title}</h3>
            <p>{item.stateLabel}</p>
            <p class="fine-print">Do not retry until the employer confirms whether the application was received.</p>
            {#if item.missingFields.length}
              <ul class="preparation-list">{#each item.missingFields as field}<li>{field}</li>{/each}</ul>
            {/if}
            <a class="primary" href={item.primaryAction.href}>{item.primaryAction.label}</a>
          </article>
        {/each}
      </div>
    {:else}
      <p class="muted">No uncertain application submissions.</p>
    {/if}
  </section>

  <section class="panel application-preparation" aria-labelledby="submitted-heading">
    <h2 id="submitted-heading">Submitted</h2>
    {#if data.groups.submitted.length}
      <div class="account-list">
        {#each data.groups.submitted as item (item.itemId)}
          <article class="account-card" id={'item-' + item.itemId}>
            <h3>{item.employerName} · {item.title}</h3>
            <p>{item.stateLabel}{#if item.submittedAt} · {new Date(item.submittedAt).toLocaleString()}{/if}</p>
            <a class="primary" href={item.primaryAction.href}>{item.primaryAction.label}</a>
          </article>
        {/each}
      </div>
    {:else}
      <p class="muted">No confirmed submission receipts yet.</p>
    {/if}
  </section>

  <section class="panel application-preparation" aria-labelledby="replies-heading">
    <h2 id="replies-heading">Mailbox reply proposals</h2>
    <p class="fine-print">Replies are classified locally. A status never changes until you accept a proposal.</p>
    {#if data.replyProposals.length}
      <div class="account-list">
        {#each data.replyProposals as proposal (proposal.id)}
          <article class="account-card">
            <h3>{proposal.employerName} · {proposal.title}</h3>
            <p><strong>{proposal.classification}</strong> · proposes {proposal.proposedStatus.replaceAll('_', ' ')}</p>
            <p>{proposal.subject}</p>
            <p class="fine-print">{proposal.senderDomain} · {new Date(proposal.messageDate).toLocaleString()}</p>
            <blockquote>{proposal.evidence}</blockquote>
            {#if proposal.messageUrl}<a class="text-link" href={proposal.messageUrl} target="_blank" rel="noopener noreferrer">Open employer link</a>{/if}
            <div class="account-card-actions">
              <button class="primary" type="button" disabled={busyId === proposal.id} onclick={() => resolveReply(proposal.id, 'accept')}>Accept status update</button>
              <button class="secondary" type="button" disabled={busyId === proposal.id} onclick={() => resolveReply(proposal.id, 'dismiss')}>Dismiss</button>
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <p class="muted">No mailbox replies need review.</p>
    {/if}
  </section>

  <section class="panel application-preparation" aria-labelledby="outcomes-heading">
    <h2 id="outcomes-heading">Outcome analytics</h2>
    <p class="fine-print">Response rate is measured as applications that reached assessment, interview, offer, or rejection. These are descriptive counts, not proof that one resume caused an outcome.</p>
    {#if data.outcomes.length}
      <div class="table-scroll">
        <table>
          <thead><tr><th>Source</th><th>Resume variant</th><th>Tailoring</th><th>Applications</th><th>Response rate</th><th>Positive response</th></tr></thead>
          <tbody>
            {#each data.outcomes as row}
              <tr>
                <td>{row.source}</td>
                <td>{row.resumeVariant}</td>
                <td>{row.tailoringEnabled ? 'On' : 'Off'}</td>
                <td>{row.applications}</td>
                <td>{row.responseRate === null ? '—' : (row.responseRate * 100).toFixed(1) + '%'}</td>
                <td>{row.positiveResponseRate === null ? '—' : (row.positiveResponseRate * 100).toFixed(1) + '%'}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <p class="muted">Outcome analytics will appear after applications have a recorded applied date.</p>
    {/if}
  </section>
</main>
