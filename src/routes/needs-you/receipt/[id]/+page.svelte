<script lang="ts">
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  export let data: PageData;

  function formatDate(value: string): string {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
  }
</script>

<svelte:head>
  <title>Submission receipt · Maxer</title>
  <meta name="description" content="Review the locally stored submission confirmation record and matching employer emails." />
</svelte:head>

<main class="content standalone receipt-page">
  <a class="back-link" href="/needs-you"><Icon name="arrow_back" size={16} /> Back to Needs you</a>

  <PageHeader
    eyebrow="LOCAL SUBMISSION RECORD"
    title="Submission receipt"
    description="A record of the employer confirmation result, sanitized page metadata, and matching email evidence saved in this workspace."
  >
    <a slot="actions" class="secondary" href="/applications">Application tracker</a>
  </PageHeader>

  <section class="receipt-summary" aria-labelledby="receipt-application-title">
    <div class="receipt-summary-icon"><Icon name="task_alt" size={23} /></div>
    <div>
      <p class="eyebrow">APPLICATION</p>
      <h2 id="receipt-application-title">{data.receipt.application.employerName}</h2>
      <p>{data.receipt.application.title}</p>
      {#if data.receipt.application.appliedAt}
        <span class="receipt-applied-date"><Icon name="event" size={15} /> Applied {formatDate(data.receipt.application.appliedAt)}</span>
      {/if}
    </div>
    <Badge tone="success">Receipt saved</Badge>
  </section>

  <section class="receipt-section" aria-labelledby="attempts-heading">
    <header class="receipt-section-heading">
      <div>
        <p class="eyebrow">AUDIT TRAIL</p>
        <h2 id="attempts-heading">Submission attempts</h2>
        <p>Each attempt includes only the confirmation details Maxer was able to verify and retain.</p>
      </div>
      <Badge>{data.receipt.runs.length}</Badge>
    </header>
    {#if data.receipt.runs.length}
      <ol class="receipt-timeline">
        {#each data.receipt.runs as run}
          {@const snapshot = run.confirmationSnapshot as Record<string, unknown> | null}
          <li class="receipt-event">
            <span class="receipt-event-marker"><Icon name="history" size={17} /></span>
            <article class="receipt-event-card">
              <header class="receipt-event-header">
                <div>
                  <h3>{run.status.replaceAll('_', ' ')}</h3>
                  <p>{formatDate(run.createdAt)}{#if run.completedAt} · Completed {formatDate(run.completedAt)}{/if}</p>
                </div>
                <Badge tone={run.status === 'confirmed' || run.status === 'submitted' ? 'success' : 'neutral'}>{run.status.replaceAll('_', ' ')}</Badge>
              </header>
              {#if snapshot}
                <p class="receipt-result">{String(snapshot.result ?? 'No confirmation detail saved.')}</p>
                {#if run.error}
                  <p class="receipt-note"><strong>Verification note:</strong> {run.error}</p>
                {/if}
                <dl class="receipt-metadata">
                  {#if snapshot.pageTitle}<div><dt>Recorded page</dt><dd>{String(snapshot.pageTitle)}</dd></div>{/if}
                  {#if snapshot.httpStatus}<div><dt>HTTP status</dt><dd>{String(snapshot.httpStatus)}</dd></div>{/if}
                </dl>
                {#if snapshot.evidenceExcerpt}
                  <blockquote>{String(snapshot.evidenceExcerpt)}</blockquote>
                {/if}
                {#if snapshot.pageUrl}
                  <a class="text-link receipt-evidence-link" href={String(snapshot.pageUrl)} target="_blank" rel="noopener noreferrer">Open recorded employer page <Icon name="open_in_new" size={14} /></a>
                {/if}
              {:else}
                <p class="receipt-note">{run.error ?? 'No confirmation snapshot was recorded for this attempt.'}</p>
              {/if}
            </article>
          </li>
        {/each}
      </ol>
    {:else}
      <div class="receipt-empty"><Icon name="history" size={20} /><span>No submission attempts are associated with this application.</span></div>
    {/if}
  </section>

  <section class="receipt-section" aria-labelledby="emails-heading">
    <header class="receipt-section-heading">
      <div>
        <p class="eyebrow">MATCHED EVIDENCE</p>
        <h2 id="emails-heading">Confirmation emails</h2>
        <p>Only messages matched to this application are shown. Review the original message before relying on its contents.</p>
      </div>
      <Badge>{data.receipt.emailEvidence.length}</Badge>
    </header>
    {#if data.receipt.emailEvidence.length}
      <div class="receipt-email-list">
        {#each data.receipt.emailEvidence as email}
          <article class="receipt-email-card">
            <span class="receipt-email-icon"><Icon name="mail" size={18} /></span>
            <div>
              <h3>{email.subject}</h3>
              <p>{email.senderDomain} · {formatDate(email.messageDate)}</p>
              <small>Matched signals: {email.matchedSignals.join(', ') || 'Confirmation signals stored'}</small>
              {#if email.messageUrl}
                <a class="text-link receipt-evidence-link" href={email.messageUrl} target="_blank" rel="noopener noreferrer">Open employer email link <Icon name="open_in_new" size={14} /></a>
              {/if}
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <div class="receipt-empty"><Icon name="mail" size={20} /><span>No confirmation email has been matched to this application.</span></div>
    {/if}
  </section>

  <p class="receipt-privacy-note"><Icon name="shield_lock" size={16} /> This record does not store the full employer page or email body. It contains sanitized metadata and the evidence excerpt captured for this application.</p>
</main>

<style>
  .receipt-page :global(.ui-page-header) { margin-bottom: 20px; }
  .receipt-page .back-link { display: inline-flex; align-items: center; gap: 6px; }
  .receipt-summary { display: grid; grid-template-columns: 46px minmax(0, 1fr) auto; align-items: center; gap: 14px; margin-bottom: 30px; padding: 20px; border: 1px solid var(--mx-border); border-radius: 18px; background: var(--mx-gradient-surface); box-shadow: var(--mx-shadow-soft); }
  .receipt-summary-icon,.receipt-email-icon { display: grid; width: 44px; height: 44px; place-items: center; border-radius: 13px; background: var(--mx-success-soft); color: var(--mx-success); }
  .receipt-summary .eyebrow { margin-bottom: 4px; }
  .receipt-summary h2 { margin: 0; font-size: 18px; }
  .receipt-summary p:not(.eyebrow) { margin: 2px 0 0; color: var(--mx-muted); font-size: 12px; }
  .receipt-applied-date { display: inline-flex; align-items: center; gap: 5px; margin-top: 8px; color: var(--mx-muted); font-size: 10px; }
  .receipt-section { margin-bottom: 30px; }
  .receipt-section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 14px; margin-bottom: 14px; }
  .receipt-section-heading .eyebrow { margin-bottom: 4px; }
  .receipt-section-heading h2 { margin: 0; font-size: 21px; }
  .receipt-section-heading p:not(.eyebrow) { max-width: 700px; margin: 5px 0 0; color: var(--mx-muted); font-size: 12px; line-height: 1.55; }
  .receipt-timeline { display: grid; gap: 13px; margin: 0; padding: 0; list-style: none; }
  .receipt-event { display: grid; grid-template-columns: 34px minmax(0, 1fr); align-items: stretch; gap: 11px; }
  .receipt-event-marker { position: relative; display: grid; width: 34px; height: 34px; place-items: center; border: 1px solid var(--mx-border); border-radius: 11px; background: var(--mx-surface-muted); color: var(--mx-accent); }
  .receipt-event:not(:last-child) .receipt-event-marker::after { position: absolute; top: 36px; bottom: -15px; left: 16px; width: 1px; background: var(--mx-border); content: ""; }
  .receipt-event-card { min-width: 0; padding: 16px; border: 1px solid var(--mx-border); border-radius: 15px; background: var(--mx-surface); color: var(--mx-text); box-shadow: var(--mx-shadow-soft); }
  .receipt-event-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .receipt-event-header h3 { margin: 0; font-size: 13px; text-transform: capitalize; }
  .receipt-event-header p { margin: 4px 0 0; color: var(--mx-muted); font-size: 10px; }
  .receipt-result { margin: 12px 0 0; color: var(--mx-text); font-size: 12px; line-height: 1.55; }
  .receipt-note { margin: 10px 0 0; padding: 10px 11px; border-radius: 9px; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 11px; line-height: 1.5; }
  .receipt-note strong { color: var(--mx-text); }
  .receipt-metadata { display: flex; flex-wrap: wrap; gap: 10px 24px; margin: 13px 0 0; }
  .receipt-metadata div { display: grid; gap: 3px; }
  .receipt-metadata dt { color: var(--mx-muted); font-size: 9px; font-weight: 800; letter-spacing: .05em; text-transform: uppercase; }
  .receipt-metadata dd { margin: 0; color: var(--mx-text); font-size: 11px; overflow-wrap: anywhere; }
  .receipt-event-card blockquote { margin: 12px 0 0; padding: 11px 13px; border-left: 3px solid var(--mx-accent); border-radius: 0 9px 9px 0; background: var(--mx-surface-muted); color: var(--mx-text); font-size: 11px; line-height: 1.55; overflow-wrap: anywhere; }
  .receipt-evidence-link { display: inline-flex; align-items: center; gap: 5px; margin-top: 11px; font-size: 11px; }
  .receipt-email-list { display: grid; gap: 10px; }
  .receipt-email-card { display: grid; grid-template-columns: 40px minmax(0,1fr); align-items: start; gap: 12px; padding: 15px; border: 1px solid var(--mx-border); border-radius: 14px; background: var(--mx-surface); }
  .receipt-email-icon { width: 38px; height: 38px; background: var(--mx-accent-soft); color: var(--mx-accent); }
  .receipt-email-card h3 { margin: 0; font-size: 12px; overflow-wrap: anywhere; }
  .receipt-email-card p { margin: 4px 0; color: var(--mx-muted); font-size: 10px; }
  .receipt-email-card small { display: block; color: var(--mx-muted); font-size: 10px; line-height: 1.5; overflow-wrap: anywhere; }
  .receipt-email-card .receipt-evidence-link { margin-top: 8px; }
  .receipt-empty { display: flex; min-height: 64px; align-items: center; gap: 10px; padding: 15px; border: 1px dashed var(--mx-border); border-radius: 13px; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 12px; }
  .receipt-empty :global(.material-symbols-outlined) { color: var(--mx-accent); }
  .receipt-privacy-note { display: flex; align-items: flex-start; gap: 8px; padding: 12px 14px; border: 1px solid var(--mx-border); border-radius: 12px; background: var(--mx-surface-muted); color: var(--mx-muted); font-size: 10px; line-height: 1.5; }
  .receipt-privacy-note :global(.material-symbols-outlined) { flex: 0 0 auto; color: var(--mx-success); }
  @media (max-width: 600px) {
    .receipt-summary { grid-template-columns: 40px minmax(0,1fr); padding: 15px; }
    .receipt-summary :global(.ui-badge) { grid-column: 2; justify-self: start; }
    .receipt-event { grid-template-columns: 28px minmax(0,1fr); gap: 8px; }
    .receipt-event-marker { width: 28px; height: 28px; border-radius: 9px; }
    .receipt-event:not(:last-child) .receipt-event-marker::after { top: 30px; bottom: -15px; left: 13px; }
    .receipt-event-header { align-items: flex-start; flex-direction: column; }
  }
</style>
