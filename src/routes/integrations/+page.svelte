<script lang="ts">
  import { onMount } from 'svelte';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  export let data: PageData;
  type Mailbox = PageData['mailboxes'][number];
  type Provider = PageData['providers'][number];
  let mailboxes: Mailbox[] = data.mailboxes;
  let calendarFeed = data.calendarFeed;
  let feedUrl = '';
  let protocol: 'IMAP' | 'POP3' = 'IMAP';
  let provider: 'google' | 'microsoft' = 'google';
  let emailAddress = '';
  let syncing = false;
  let savingFeed = false;
  let revokeDialogOpen = false;
  let notice = '';
  let errorMessage = '';
  let syncSummary = '';
  let providerSearch = '';
  function shellQuote(value: string): string {
    return "'" + value.replaceAll("'", "'\\''") + "'";
  }
  $: mailboxCommand = 'npm run authorize:mailbox -- --protocol ' + protocol.toLowerCase() + ' --provider ' + provider + ' --email ' + shellQuote(emailAddress.trim() || 'you@example.com');
  $: filteredProviders = data.providers.filter((item) =>
    [item.label, item.kind, item.accessType, item.endpointHost].join(' ').toLowerCase().includes(providerSearch.trim().toLowerCase()));

  async function copyText(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      notice = label + ' copied to clipboard.';
      errorMessage = '';
    } catch {
      errorMessage = 'Clipboard access was blocked. Select and copy the displayed value manually.';
    }
  }

  async function syncMailbox() {
    syncing = true; notice = ''; errorMessage = ''; syncSummary = '';
    try {
      const response = await fetch('/api/integrations/mailbox/sync', { method: 'POST' });
      const result = await response.json() as { configured?: number; checked?: number; imported?: number; failed?: number; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Mailbox sync failed.');
      syncSummary = result.configured
        ? 'Checked ' + result.checked + ' messages; imported ' + result.imported + '; failures ' + result.failed + '.'
        : 'No mailbox is configured yet. Complete the connection steps below.';
      notice = 'Mailbox sync finished.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Mailbox sync failed.';
    } finally { syncing = false; }
  }

  async function refreshFeedStatus() {
    const response = await fetch('/api/integrations');
    if (!response.ok) return;
    const result = await response.json() as { calendarFeed?: typeof calendarFeed; mailboxes?: Mailbox[] };
    if (result.calendarFeed) calendarFeed = result.calendarFeed;
    if (result.mailboxes) mailboxes = result.mailboxes;
  }

  async function createFeed() {
    savingFeed = true; notice = ''; errorMessage = ''; feedUrl = '';
    try {
      const response = await fetch('/api/integrations', { method: 'POST' });
      const result = await response.json() as { path?: string; error?: string; createdAt?: string };
      if (!response.ok || !result.path) throw new Error(result.error ?? 'Calendar feed could not be created.');
      feedUrl = window.location.origin + result.path;
      await refreshFeedStatus();
      notice = 'Calendar subscription created. Copy the URL now; it is shown only once.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Calendar feed could not be created.';
    } finally { savingFeed = false; }
  }

  async function revokeFeed() {
    if (savingFeed) return;
    savingFeed = true; notice = ''; errorMessage = '';
    try {
      const response = await fetch('/api/integrations', { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Calendar feed could not be revoked.');
      feedUrl = '';
      await refreshFeedStatus();
      notice = 'Calendar subscription revoked.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Calendar feed could not be revoked.';
    } finally {
      savingFeed = false;
      revokeDialogOpen = false;
    }
  }

  onMount(() => { void refreshFeedStatus(); });
</script>

<svelte:head>
  <title>Integrations · Maxer</title>
  <meta name="description" content="Connect email workflows, subscribe to your Maxer calendar, and review supported job providers and extensions." />
</svelte:head>

<main class="content standalone integrations-page">
  <PageHeader title="Integrations" description="Connect the services Maxer uses for job-search workflows, synchronize your calendar, and review supported job providers.">
    <svelte:fragment slot="actions"><a class="secondary" href="/sources">Manage job sources</a><a class="quiet-button" href="/plugins">Plugin manager</a></svelte:fragment>
  </PageHeader>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error-message" role="alert">{errorMessage}</p>{/if}

  <section class="integration-card">
    <div class="card-heading"><div><h2>Email and mailbox synchronization</h2><p>Connect Gmail, Outlook, or a compatible IMAP/POP3 mailbox to import job alerts and detect application confirmation or reply messages.</p></div><Badge>{mailboxes.some((item) => item.configured) ? 'Configured' : 'Not connected'}</Badge></div>
    <div class="mailbox-status-grid">
      {#each mailboxes as mailbox}
        <div class="mailbox-status">
          <div><strong>{mailbox.protocol}</strong><Badge>{mailbox.configured ? mailbox.provider : 'Not configured'}</Badge></div>
          <p>{mailbox.email ?? 'No mailbox address configured'}</p>
          <small>{mailbox.configured ? 'Authentication: ' + mailbox.authMode : 'Set up a mailbox to enable automatic ingestion'}</small>
        </div>
      {/each}
    </div>
    <div class="integration-steps">
      <h3>Connect a mailbox</h3>
      <p>Maxer uses OAuth 2.0 with PKCE for Google and Microsoft accounts. Register a native/desktop OAuth client with the provider, then add its client ID to your ignored local <code>.env</code> file. Maxer stores the refresh token in that file with restrictive permissions; it does not display or transmit the token to a third party.</p>
      <div class="form-grid">
        <label class="field"><span>Mailbox provider</span><select bind:value={provider}><option value="google">Google / Gmail</option><option value="microsoft">Microsoft / Outlook</option></select></label>
        <label class="field"><span>Protocol</span><select bind:value={protocol}><option value="IMAP">IMAP (recommended)</option><option value="POP3">POP3</option></select></label>
        <label class="field full"><span>Email address</span><input type="email" bind:value={emailAddress} placeholder="you@example.com" maxlength="320" /></label>
      </div>
      <div class="command-row"><code>{mailboxCommand}</code><button class="secondary small" type="button" on:click={() => copyText(mailboxCommand, 'Authorization command')}>Copy command</button></div>
      <ol class="setup-list">
        <li>Set <code>MAXER_EMAIL_{protocol}_OAUTH_CLIENT_ID</code> in the local <code>.env</code> file.</li>
        <li>Run the command above from the Maxer project directory and complete the provider consent screen.</li>
        <li>Restart Maxer completely so the application and worker reload the local configuration. The worker periodically checks the mailbox; no message is sent or deleted by the importer.</li>
      </ol>
      <p class="fine-print">The mailbox importer only processes supported message types and sender rules. Review <code>docs/ingestion-operations.md</code> and configure the exact sender allowlist before enabling ingestion.</p>
      <div class="form-actions"><button class="primary" type="button" disabled={syncing || !mailboxes.some((item) => item.configured)} on:click={syncMailbox}>{syncing ? 'Syncing…' : 'Sync now'}</button>{#if syncSummary}<span class="fine-print">{syncSummary}</span>{/if}</div>
    </div>
  </section>

  <section class="integration-card">
    <div class="card-heading"><div><h2>Calendar subscription</h2><p>Subscribe from an iCalendar client that can reach this Maxer server to see interviews, follow-ups, learning tasks, and personal planner events. Same-device calendar apps can use a local Maxer address. Google Calendar and Outlook's cloud subscription services require a stable, publicly reachable HTTPS address; they cannot fetch a localhost URL.</p></div><Badge>{calendarFeed.enabled ? 'Enabled' : 'Not connected'}</Badge></div>
    {#if calendarFeed.enabled}
      <dl class="feed-meta"><div><dt>Created</dt><dd>{new Date(calendarFeed.createdAt ?? '').toLocaleString()}</dd></div><div><dt>Last fetched</dt><dd>{calendarFeed.lastAccessedAt ? new Date(calendarFeed.lastAccessedAt).toLocaleString() : 'Not fetched yet'}</dd></div></dl>
      <p class="fine-print">The subscription URL is a private bearer credential. Anyone with it can view your upcoming Maxer calendar. It is not stored in recoverable form by Maxer. Regenerating it immediately invalidates the previous URL. For a local-only installation or one-time import, use the existing Coming Up → Export .ics action; this feed does not write events into Google or Microsoft accounts.</p>
      <div class="form-actions"><button class="secondary" type="button" disabled={savingFeed} on:click={createFeed}>Regenerate calendar URL</button><button class="quiet-button danger" type="button" disabled={savingFeed} on:click={() => { revokeDialogOpen = true; }}>Revoke calendar URL</button></div>
    {:else}
      <p class="fine-print">Maxer creates a random, revocable read-only subscription URL. The token is shown once and only its hash is stored locally. Cloud calendar services need a publicly reachable HTTPS Maxer address; for a local-only installation, use the Coming Up .ics export for a one-time import.</p>
      <button class="primary" type="button" disabled={savingFeed} on:click={createFeed}>{savingFeed ? 'Creating…' : 'Create calendar subscription'}</button>
      <p class="fine-print">Need a one-time import instead? <a href="/api/coming-up/calendar">Export the Coming Up .ics file</a>.</p>
    {/if}
    {#if feedUrl}
      <label class="field feed-url"><span>Private calendar URL — copy it now</span><input readonly value={feedUrl} /></label>
      <button class="secondary small" type="button" on:click={() => copyText(feedUrl, 'Calendar URL')}>Copy calendar URL</button>
    {/if}
  </section>

  <section class="integration-card">
    <div class="card-heading"><div><h2>Supported job providers</h2><p>Provider coverage is explicit and adapter-based. A listed source is not necessarily configured or enabled in your workspace.</p></div><Badge>{data.providers.length} adapters</Badge></div>
    <label class="field"><span>Filter providers</span><input bind:value={providerSearch} placeholder="Search providers, hosts, or access types…" /></label>
    <div class="provider-table-wrap">
      <table class="provider-table"><thead><tr><th>Provider</th><th>Access</th><th>Workspace</th><th>Documentation</th></tr></thead><tbody>
        {#each filteredProviders as item (item.kind)}
          <tr><td><strong>{item.label}</strong><small>{item.endpointHost}</small></td><td>{item.accessType.replaceAll('_', ' ')}</td><td><Badge>{item.enabled ? 'Enabled' : item.configured ? 'Disabled' : 'Not added'}</Badge></td><td><a href={item.documentationUrl} target="_blank" rel="noreferrer">Provider docs</a></td></tr>
        {/each}
      </tbody></table>
    </div>
    <p class="fine-print">Maxer uses documented APIs and public feeds where available. It does not treat unsupported scraping or undocumented application-submission transports as verified integrations.</p>
  </section>
  <Dialog bind:open={revokeDialogOpen} title="Revoke calendar subscription?" description="Calendar apps using this private URL will stop receiving updates. You can create a new subscription afterward.">
    <p>Are you sure you want to revoke the calendar subscription?</p>
    <div class="form-actions">
      <button class="danger-button" type="button" on:click={revokeFeed} disabled={savingFeed}>{savingFeed ? 'Revoking…' : 'Revoke subscription'}</button>
      <button class="secondary" type="button" on:click={() => { revokeDialogOpen = false; }} disabled={savingFeed}>Cancel</button>
    </div>
  </Dialog>
</main>

<style>
  .integrations-page{display:grid;gap:1.1rem}.integration-card{border:1px solid var(--mx-border);border-radius:var(--mx-radius-lg,1rem);background:var(--mx-surface);padding:1.15rem}.card-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;margin-bottom:1rem}.card-heading h2{font-size:1.08rem;margin:0}.card-heading p{margin:.35rem 0 0;color:var(--mx-muted);max-width:70ch}.mailbox-status-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.7rem}.mailbox-status{padding:.85rem;border:1px solid var(--mx-border);border-radius:.8rem}.mailbox-status>div{display:flex;align-items:center;justify-content:space-between;gap:.5rem}.mailbox-status p{margin:.5rem 0 .2rem}.mailbox-status small,.fine-print{font-size:.84rem;color:var(--mx-muted)}.integration-steps{margin-top:1.2rem;padding-top:1rem;border-top:1px solid var(--mx-border)}.integration-steps h3{margin:0 0 .5rem;font-size:1rem}.form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 .8rem;max-width:700px}.field{display:grid;gap:.35rem;margin:.5rem 0}.field>span{font-size:.84rem;color:var(--mx-muted)}.field input,.field select{width:100%;min-width:0}.field.full{grid-column:1/-1}.command-row{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin:.7rem 0}.command-row code{padding:.65rem .8rem;border-radius:.5rem;background:var(--mx-surface-raised);overflow-wrap:anywhere;flex:1}.setup-list{padding-left:1.4rem;line-height:1.6}.feed-meta{display:flex;gap:2rem;flex-wrap:wrap}.feed-meta dt{font-size:.8rem;color:var(--mx-muted)}.feed-meta dd{margin:.2rem 0}.feed-url{margin-top:1rem;max-width:850px}.danger{color:var(--mx-danger,#b42318)}.provider-table-wrap{overflow-x:auto}.provider-table{width:100%;border-collapse:collapse}.provider-table th,.provider-table td{text-align:left;padding:.7rem .55rem;border-bottom:1px solid var(--mx-border);font-size:.88rem}.provider-table th{color:var(--mx-muted);font-weight:600}.provider-table td:first-child{display:grid;gap:.15rem}.provider-table small{color:var(--mx-muted)}.notice,.error-message{padding:.7rem 1rem;border-radius:.6rem;background:var(--mx-surface-raised)}.error-message{color:var(--mx-danger,#b42318)}@media(max-width:700px){.mailbox-status-grid,.form-grid{grid-template-columns:1fr}.card-heading{flex-wrap:wrap}.provider-table{min-width:620px}}
</style>
