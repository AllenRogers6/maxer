<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  export let data: PageData;
  let busyId = '';
  let notice = '';
  let errorMessage = '';

  $: inboxMetrics = [
    { id: 'uncertain', label: 'Uncertain', count: data.groups.uncertain.length, detail: 'Verify before retrying' },
    { id: 'prepared', label: 'Prepared', count: data.groups.prepared.length, detail: 'Ready or in progress' },
    { id: 'paused', label: 'Paused', count: data.groups.paused.length, detail: 'Waiting for a decision' },
    { id: 'replies', label: 'Email replies', count: data.replyProposals.length, detail: 'Review before updating' }
  ];
  $: attentionCount = data.groups.uncertain.length + data.groups.prepared.length
    + data.groups.paused.length + data.replyProposals.length;

  function formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
  }

  async function resolveReply(id: string, action: 'accept' | 'dismiss') {
    if (busyId) return;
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
      await invalidateAll();
      notice = action === 'accept'
        ? 'Application status updated from the reply you reviewed.'
        : 'Reply proposal dismissed.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Reply proposal could not be updated.';
    } finally {
      busyId = '';
    }
  }
</script>

<svelte:head>
  <title>Needs you · Maxer</title>
  <meta name="description" content="Review application work that needs your decision, verify uncertain submissions, and manage employer replies." />
</svelte:head>

<main class="content standalone inbox-page">
  <PageHeader
    title="Needs you"
    description="A focused queue for decisions, application preparation, submission verification, and employer replies."
  >
    <svelte:fragment slot="actions">
    <a class="secondary" href="/coming-up"><Icon name="calendar_month" size={16} />Coming Up</a>
    <a  class="quiet-button" href="/applications">View applications</a>
    <a  class="secondary" href="/application-sessions">Open queue</a>
    </svelte:fragment>
  </PageHeader>

  <section class="inbox-overview" aria-label="Workflow inbox summary">
    <div class="inbox-overview-heading">
      <div>
        <p class="eyebrow">YOUR WORK QUEUE</p>
        <h2>{attentionCount} {attentionCount === 1 ? 'item' : 'items'} need attention or review</h2>
      </div>
      <a href="/applications" class="inbox-overview-link">Application tracker <Icon name="arrow_forward" size={16} /></a>
    </div>
    <nav class="inbox-metrics" aria-label="Jump to inbox section">
      {#each inboxMetrics as metric (metric.id)}
        <a class="inbox-metric" href={'#' + metric.id}>
          <span class="inbox-metric-label">{metric.label}</span>
          <strong>{metric.count}</strong>
          <small>{metric.detail}</small>
        </a>
      {/each}
    </nav>
  </section>

  {#if notice}
    <p class="notice inbox-feedback" role="status"><Icon name="check_circle" size={18} />{notice}</p>
  {/if}
  {#if errorMessage}
    <p class="error inbox-feedback" role="alert"><Icon name="error" size={18} />{errorMessage}</p>
  {/if}

  {#if data.groups.uncertain.length}
    <aside class="inbox-risk-banner" aria-labelledby="uncertain-warning-title">
      <span class="inbox-risk-icon"><Icon name="warning" size={21} /></span>
      <div>
        <strong id="uncertain-warning-title">Do not retry an uncertain submission</strong>
        <p>Confirm whether the employer received the application before starting another submission. A duplicate application may be created.</p>
      </div>
      <a href="#uncertain" class="inbox-risk-link">Review {data.groups.uncertain.length}</a>
    </aside>
  {/if}

  <section class="inbox-section inbox-section--critical" id="uncertain" aria-labelledby="uncertain-heading">
    <header class="inbox-section-heading">
      <div>
        <p class="eyebrow">VERIFY FIRST</p>
        <h2 id="uncertain-heading">Uncertain submissions</h2>
        <p>Maxer cannot yet confirm whether these applications reached the employer.</p>
      </div>
      <Badge tone={data.groups.uncertain.length ? 'danger' : 'neutral'}>{data.groups.uncertain.length}</Badge>
    </header>
    {#if data.groups.uncertain.length}
      <div class="inbox-item-grid">
        {#each data.groups.uncertain as item (item.itemId)}
          <article class="inbox-item" id={'item-' + item.itemId}>
            <div class="inbox-item-topline"><Badge tone="danger">Verification needed</Badge><span>{item.stateLabel}</span></div>
            <h3>{item.employerName}</h3>
            <p class="inbox-item-role">{item.title}</p>
            <p class="inbox-caution">Do not retry until the employer confirms whether the application was received.</p>
            {#if item.missingFields.length}
              <ul class="inbox-detail-list">{#each item.missingFields as field}<li>{field}</li>{/each}</ul>
            {/if}
            <a class="primary inbox-action" href={item.primaryAction.href}>{item.primaryAction.label}<Icon name="arrow_forward" size={16} /></a>
          </article>
        {/each}
      </div>
    {:else}
      <div class="inbox-empty"><Icon name="assignment_turned_in" size={20} /><span>No uncertain submission outcomes.</span></div>
    {/if}
  </section>

  <section class="inbox-section" id="prepared" aria-labelledby="prepared-heading">
    <header class="inbox-section-heading">
      <div>
        <p class="eyebrow">READY FOR REVIEW</p>
        <h2 id="prepared-heading">Prepared applications</h2>
        <p>Applications that are being prepared or are waiting for their next approved step.</p>
      </div>
      <Badge tone={data.groups.prepared.length ? 'info' : 'neutral'}>{data.groups.prepared.length}</Badge>
    </header>
    {#if data.groups.prepared.length}
      <div class="inbox-item-grid">
        {#each data.groups.prepared as item (item.itemId)}
          <article class="inbox-item" id={'item-' + item.itemId}>
            <div class="inbox-item-topline"><Badge tone={item.itemStatus === 'submitting' ? 'warning' : 'info'}>{item.itemStatus === 'submitting' ? 'Submitting' : 'Prepared'}</Badge><span>{item.stateLabel}</span></div>
            <h3>{item.employerName}</h3>
            <p class="inbox-item-role">{item.title}</p>
            {#if item.itemStatus === 'submitting'}
              <p class="inbox-caution">The employer submission is in progress. Do not retry unless the outcome is marked uncertain.</p>
            {:else if item.missingFields.length}
              <p class="inbox-detail-label">Still needed</p>
              <ul class="inbox-detail-list">{#each item.missingFields as field}<li>{field}</li>{/each}</ul>
            {:else}
              <p class="inbox-supporting-copy">No missing preparation items are currently recorded.</p>
            {/if}
            <a class="primary inbox-action" href={item.primaryAction.href}>{item.primaryAction.label}<Icon name="arrow_forward" size={16} /></a>
          </article>
        {/each}
      </div>
    {:else}
      <div class="inbox-empty"><Icon name="assignment_turned_in" size={20} /><span>No prepared applications are waiting.</span></div>
    {/if}
  </section>

  <section class="inbox-section" id="paused" aria-labelledby="paused-heading">
    <header class="inbox-section-heading">
      <div>
        <p class="eyebrow">WAITING FOR INPUT</p>
        <h2 id="paused-heading">Paused applications</h2>
        <p>Workflows paused because a required detail, review, or permission needs attention.</p>
      </div>
      <Badge tone={data.groups.paused.length ? 'warning' : 'neutral'}>{data.groups.paused.length}</Badge>
    </header>
    {#if data.groups.paused.length}
      <div class="inbox-item-grid">
        {#each data.groups.paused as item (item.itemId)}
          <article class="inbox-item" id={'item-' + item.itemId}>
            <div class="inbox-item-topline"><Badge tone="warning">Paused</Badge><span>{item.stateLabel}</span></div>
            <h3>{item.employerName}</h3>
            <p class="inbox-item-role">{item.title}</p>
            {#if item.missingFields.length}
              <p class="inbox-detail-label">Needs your attention</p>
              <ul class="inbox-detail-list">{#each item.missingFields as field}<li>{field}</li>{/each}</ul>
            {/if}
            <a class="primary inbox-action" href={item.primaryAction.href}>{item.primaryAction.label}<Icon name="arrow_forward" size={16} /></a>
          </article>
        {/each}
      </div>
    {:else}
      <div class="inbox-empty"><Icon name="pause_circle_outline" size={20} /><span>No application sessions are paused.</span></div>
    {/if}
  </section>

  <section class="inbox-section" id="replies" aria-labelledby="replies-heading">
    <header class="inbox-section-heading">
      <div>
        <p class="eyebrow">MAILBOX REVIEW</p>
        <h2 id="replies-heading">Employer reply proposals</h2>
        <p>Replies are classified locally. An application status never changes until you accept a proposal.</p>
      </div>
      <Badge tone={data.replyProposals.length ? 'info' : 'neutral'}>{data.replyProposals.length}</Badge>
    </header>
    {#if data.replyProposals.length}
      <div class="inbox-item-grid">
        {#each data.replyProposals as proposal (proposal.id)}
          <article class="inbox-item inbox-reply-card">
            <div class="inbox-item-topline"><Badge tone="info">{proposal.classification}</Badge><span>{formatDate(proposal.messageDate)}</span></div>
            <h3>{proposal.employerName}</h3>
            <p class="inbox-item-role">{proposal.title}</p>
            <p class="inbox-reply-subject">{proposal.subject}</p>
            <p class="inbox-supporting-copy">From {proposal.senderDomain} · proposes <strong>{proposal.proposedStatus.replaceAll('_', ' ')}</strong></p>
            <blockquote>{proposal.evidence}</blockquote>
            {#if proposal.messageUrl}
              <a class="text-link inbox-source-link" href={proposal.messageUrl} target="_blank" rel="noopener noreferrer">Open matching message <Icon name="open_in_new" size={14} /></a>
            {/if}
            <div class="inbox-item-actions">
              <button class="primary" type="button" disabled={Boolean(busyId)} onclick={() => resolveReply(proposal.id, 'accept')}>
                {busyId === proposal.id ? 'Updating…' : 'Accept status update'}
              </button>
              <button class="secondary" type="button" disabled={Boolean(busyId)} onclick={() => resolveReply(proposal.id, 'dismiss')}>Dismiss</button>
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <div class="inbox-empty"><Icon name="mail" size={20} /><span>No employer replies need review.</span></div>
    {/if}
  </section>

  <section class="inbox-section inbox-section--history" id="submitted" aria-labelledby="submitted-heading">
    <header class="inbox-section-heading">
      <div>
        <p class="eyebrow">CONFIRMED RECORDS</p>
        <h2 id="submitted-heading">Submitted applications</h2>
        <p>Submission receipts and confirmation records saved in this workspace.</p>
      </div>
      <Badge tone="success">{data.groups.submitted.length}</Badge>
    </header>
    {#if data.groups.submitted.length}
      <div class="inbox-history-list">
        {#each data.groups.submitted as item (item.itemId)}
          <article class="inbox-history-item" id={'item-' + item.itemId}>
            <span class="inbox-history-icon"><Icon name="check_circle" size={19} /></span>
            <div>
              <h3>{item.employerName} <span>·</span> {item.title}</h3>
              <p>{item.stateLabel}{#if item.submittedAt} · {formatDate(item.submittedAt)}{/if}</p>
            </div>
            <a class="secondary" href={item.primaryAction.href}>{item.primaryAction.label}</a>
          </article>
        {/each}
      </div>
    {:else}
      <div class="inbox-empty"><Icon name="receipt" size={20} /><span>No confirmed submission receipts yet.</span></div>
    {/if}
  </section>

  <section class="inbox-section inbox-section--history" id="outcomes" aria-labelledby="outcomes-heading">
    <header class="inbox-section-heading">
      <div>
        <p class="eyebrow">MEASURE WHAT HAPPENS</p>
        <h2 id="outcomes-heading">Outcome analytics</h2>
        <p>Descriptive results only. These counts do not prove that a resume or tailoring change caused an outcome.</p>
      </div>
    </header>
    {#if data.outcomes.length}
      <div class="inbox-table-wrap">
        <table>
          <caption class="sr-only">Application outcomes grouped by source and resume variant, including response rates.</caption>
          <thead><tr><th scope="col">Source</th><th scope="col">Resume variant</th><th scope="col">Tailoring</th><th scope="col">Applications</th><th scope="col">Response rate</th><th scope="col">Positive response</th></tr></thead>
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
      <div class="inbox-empty"><Icon name="bar_chart" size={20} /><span>Outcome analytics will appear after applications have a recorded applied date.</span></div>
    {/if}
  </section>
</main>

<style>
  .inbox-page { --inbox-gap: clamp(14px, 1.8vw, 22px); }
  .inbox-page :global(.ui-page-header) { align-items: center; margin-bottom: 22px; }
  .inbox-page :global(.ui-page-description) { max-width: 740px; }
  .inbox-overview { margin-bottom: 22px; padding: clamp(18px, 2.2vw, 26px); border: 1px solid var(--mx-border); border-radius: 20px; background: var(--mx-gradient-surface); box-shadow: none; }
  .inbox-overview-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
  .inbox-overview-heading .eyebrow { margin-bottom: 6px; }
  .inbox-overview-heading h2 { margin: 0; font-size: clamp(17px, 2vw, 22px); letter-spacing: -.035em; }
  .inbox-overview-link { display: inline-flex; min-height: 44px; align-items: center; gap: 7px; color: var(--mx-accent-strong); font-size: 12px; font-weight: 750; white-space: nowrap; }
  .inbox-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
  .inbox-metric { display: grid; min-width: 0; gap: 5px; padding: 14px 15px; border: 1px solid var(--mx-border); border-radius: 13px; background: var(--mx-surface); color: var(--mx-text); text-decoration: none; transition: border-color var(--mx-motion-fast), transform var(--mx-motion-fast), background var(--mx-motion-fast); }
  .inbox-metric:hover { border-color: var(--mx-accent-strong); background: var(--mx-accent-soft); color: var(--mx-text); transform: translateY(-1px); }
  .inbox-metric-label { color: var(--mx-muted); font-size: 12px; font-weight: 720; }
  .inbox-metric strong { color: var(--mx-text); font-size: 28px; font-weight: 800; letter-spacing: -.06em; line-height: 1.1; font-variant-numeric: tabular-nums; }
  .inbox-metric small { color: var(--mx-muted); font-size: 11px; }
  .inbox-feedback { display: flex; align-items: center; gap: 9px; margin: 0 0 18px; }
  .inbox-risk-banner { display: flex; align-items: center; gap: 13px; margin: 0 0 25px; padding: 15px 17px; border: 1px solid color-mix(in srgb, var(--mx-danger) 36%, var(--mx-border)); border-radius: 15px; background: var(--mx-danger-soft); color: var(--mx-text); }
  .inbox-risk-icon { display: grid; width: 38px; height: 38px; flex: 0 0 38px; place-items: center; border-radius: 11px; background: color-mix(in srgb, var(--mx-danger) 13%, var(--mx-surface)); color: var(--mx-danger); }
  .inbox-risk-banner > div { flex: 1; min-width: 0; }
  .inbox-risk-banner strong { color: var(--mx-danger); font-size: 12px; }
  .inbox-risk-banner p { margin: 3px 0 0; color: var(--mx-text); font-size: 12px; line-height: 1.5; }
  .inbox-risk-link { color: var(--mx-danger); font-size: 12px; font-weight: 800; white-space: nowrap; }
  .inbox-section { margin: 0 0 clamp(24px, 3vw, 34px); scroll-margin-top: 24px; }
  .inbox-section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 15px; margin-bottom: 14px; }
  .inbox-section-heading .eyebrow { margin-bottom: 5px; }
  .inbox-section-heading h2 { margin: 0; font-size: clamp(18px, 2vw, 22px); letter-spacing: -.035em; }
  .inbox-section-heading p:not(.eyebrow) { max-width: 720px; margin: 5px 0 0; color: var(--mx-muted); font-size: 12px; line-height: 1.55; }
  .inbox-section-heading :global(.ui-badge) { flex: 0 0 auto; margin-top: 2px; font-variant-numeric: tabular-nums; }
  .inbox-item-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr)); gap: var(--inbox-gap); }
  .inbox-item { display: flex; min-width: 0; flex-direction: column; align-items: stretch; gap: 9px; padding: 17px; border: 1px solid var(--mx-border); border-radius: 16px; background: var(--mx-surface); color: var(--mx-text); box-shadow: none; }
  .inbox-item-topline { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; min-height: 24px; }
  .inbox-item-topline > span { color: var(--mx-muted); font-size: 11px; font-weight: 650; }
  .inbox-item h3 { margin: 2px 0 0; color: var(--mx-text); font-size: 15px; line-height: 1.35; overflow-wrap: anywhere; }
  .inbox-item-role { margin: -5px 0 2px; color: var(--mx-muted); font-size: 12px; }
  .inbox-caution { margin: 0; padding: 10px 11px; border: 1px solid color-mix(in srgb, var(--mx-warning) 30%, var(--mx-border)); border-radius: 10px; background: var(--mx-warning-soft); color: var(--mx-text); font-size: 12px; line-height: 1.5; }
  .inbox-detail-label { margin: 2px 0 -4px; color: var(--mx-muted); font-size: 11px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase; }
  .inbox-detail-list { display: grid; gap: 6px; margin: 0; padding-left: 18px; color: var(--mx-text); font-size: 12px; line-height: 1.45; }
  .inbox-supporting-copy { margin: 0; color: var(--mx-muted); font-size: 12px; line-height: 1.5; }
  .inbox-supporting-copy strong { color: var(--mx-text); }
  .inbox-action { display: inline-flex; min-height: 44px; align-items: center; justify-content: center; gap: 8px; margin-top: auto; padding: 9px 13px; text-decoration: none; }
  .inbox-reply-card blockquote { margin: 2px 0; padding: 11px 12px; border-left: 3px solid var(--mx-accent); border-radius: 0 9px 9px 0; background: var(--mx-surface-muted); color: var(--mx-text); font-size: 11px; line-height: 1.55; overflow-wrap: anywhere; }
  .inbox-reply-subject { margin: 0; color: var(--mx-text); font-size: 12px; font-weight: 700; overflow-wrap: anywhere; }
  .inbox-source-link { display: inline-flex; align-items: center; gap: 5px; font-size: 12px; }
  .inbox-item-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; padding-top: 3px; }
  .inbox-item-actions button { flex: 1 1 150px; }
  .inbox-empty { display: flex; min-height: 65px; align-items: center; gap: 10px; padding: 16px; border: 1px dashed var(--mx-border); border-radius: 14px; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 12px; }
  .inbox-empty :global(.material-symbols-outlined) { color: var(--mx-success); }
  .inbox-section--history { padding: 18px; border: 1px solid var(--mx-border); border-radius: 17px; background: var(--mx-surface-muted); }
  .inbox-history-list { display: grid; gap: 8px; }
  .inbox-history-item { display: grid; grid-template-columns: 36px minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 12px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface); }
  .inbox-history-icon { display: grid; width: 34px; height: 34px; place-items: center; border-radius: 10px; background: var(--mx-success-soft); color: var(--mx-success); }
  .inbox-history-item h3 { margin: 0; font-size: 12px; line-height: 1.45; }
  .inbox-history-item h3 span { color: var(--mx-muted); }
  .inbox-history-item p { margin: 3px 0 0; color: var(--mx-muted); font-size: 11px; }
  .inbox-history-item > a { min-height: 44px; padding: 7px 10px; font-size: 12px; text-align: center; text-decoration: none; white-space: nowrap; }
  .inbox-table-wrap { overflow-x: auto; border: 1px solid var(--mx-border); border-radius: 13px; background: var(--mx-surface); }
  .inbox-table-wrap table { min-width: 700px; }
  .inbox-table-wrap th { background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 11px; letter-spacing: .04em; text-transform: uppercase; }
  .inbox-table-wrap td { color: var(--mx-text); font-size: 12px; }
  .inbox-table-wrap tr:last-child td { border-bottom: 0; }
  @media (max-width: 760px) {
    .inbox-overview-heading { align-items: flex-start; flex-direction: column; }
    .inbox-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .inbox-risk-banner { align-items: flex-start; flex-wrap: wrap; }
    .inbox-risk-banner > div { flex-basis: calc(100% - 54px); }
    .inbox-risk-link { margin-left: 51px; }
  }
  @media (max-width: 520px) {
    .inbox-page :global(.ui-page-header) { align-items: stretch; }
    .inbox-page :global(.ui-page-actions) { width: 100%; }
    .inbox-page :global(.ui-page-actions a) { flex: 1; }
    .inbox-metrics { gap: 8px; }
    .inbox-metric { padding: 12px; }
    .inbox-metric strong { font-size: 24px; }
    .inbox-section-heading { align-items: flex-start; }
    .inbox-history-item { grid-template-columns: 32px minmax(0, 1fr); }
    .inbox-history-item > a { grid-column: 2; justify-self: start; }
  }
</style>
