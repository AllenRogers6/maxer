<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  export let data: PageData;
  type Account = PageData['accounts'][number];
  type AccountStatus = Account['status'];

  let accounts: Account[] = data.accounts;
  let platformId = data.platforms[0]?.id ?? '';
  let displayName = '';
  let loginIdentifier = '';
  let status: AccountStatus = 'not_connected';
  let notes = '';
  let editingId: string | null = null;
  let saving = false;
  let deletingId = '';
  let notice = '';
  let errorMessage = '';
  let accountSearch = '';
  let accountStatusFilter = 'all';
  let selectedAccount: Account | null = null;
  let accountDialogOpen = false;
  let pendingDeleteAccount: Account | null = null;
  let deleteDialogOpen = false;
  $: accountMetrics = [
    { label: 'Saved accounts', count: accounts.length, detail: 'Destination account records' },
    { label: 'Platforms', count: new Set(accounts.map((account) => account.platformId)).size, detail: 'Unique hiring platforms' },
    { label: 'Marked connected', count: accounts.filter((account) => account.status === 'connected').length, detail: 'Manual status, not verified' },
    { label: 'Needs attention', count: accounts.filter((account) => account.status === 'needs_attention').length, detail: 'Accounts you flagged' }
  ];
  $: filteredAccounts = accounts.filter((account) => {
    const query = accountSearch.trim().toLowerCase();
    const matchesQuery = !query || [account.displayName, account.platformName, account.platformCategory, account.loginIdentifier ?? ''].join(' ').toLowerCase().includes(query);
    return matchesQuery && (accountStatusFilter === 'all' || account.status === accountStatusFilter);
  });

  function resetForm() {
    editingId = null;
    platformId = data.platforms[0]?.id ?? '';
    displayName = '';
    loginIdentifier = '';
    status = 'not_connected';
    notes = '';
  }

  function editAccount(account: Account) {
    editingId = account.id;
    platformId = account.platformId;
    displayName = account.displayName;
    loginIdentifier = account.loginIdentifier ?? '';
    status = account.status;
    notes = account.notes ?? '';
    notice = '';
    errorMessage = '';
  }

  function statusLabel(value: AccountStatus): string {
    return value === 'connected' ? 'Connected · unverified'
      : value === 'needs_attention' ? 'Needs attention'
      : value === 'disabled' ? 'Disabled'
      : 'Not connected';
  }

  async function saveAccount(event: SubmitEvent) {
    event.preventDefault();
    notice = '';
    errorMessage = '';
    saving = true;
    try {
      const values = new FormData(event.currentTarget as HTMLFormElement);
      const submittedStatus = String(values.get('status') ?? 'not_connected') as AccountStatus;
      const submittedAccount = {
        platformId: String(values.get('platformId') ?? ''),
        displayName: String(values.get('displayName') ?? '').trim(),
        loginIdentifier: String(values.get('loginIdentifier') ?? '').trim() || null,
        status: submittedStatus,
        notes: String(values.get('notes') ?? '').trim() || null
      };
      const response = await fetch(editingId ? '/api/accounts/' + editingId : '/api/accounts', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(submittedAccount)
      });
      const result = await response.json() as { account?: Account; error?: string };
      const savedAccount = result.account;
      if (!response.ok || !savedAccount) throw new Error(result.error ?? 'Account could not be saved.');
      if (editingId) {
        accounts = accounts.map((account) => account.id === editingId ? savedAccount : account);
        notice = 'Account updated.';
      } else {
        accounts = [...accounts, savedAccount].toSorted((a, b) => a.platformName.localeCompare(b.platformName) || a.displayName.localeCompare(b.displayName));
        notice = 'Account saved.';
      }
      resetForm();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Account could not be saved.';
    } finally {
      saving = false;
    }
  }

  function deleteAccount(account: Account) {
    pendingDeleteAccount = account;
    deleteDialogOpen = true;
  }

  async function confirmDeleteAccount() {
    const account = pendingDeleteAccount;
    if (!account) return;
    deleteDialogOpen = false;
    deletingId = account.id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/accounts/' + account.id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Account could not be deleted.');
      accounts = accounts.filter((item) => item.id !== account.id);
      if (editingId === account.id) resetForm();
      if (selectedAccount?.id === account.id) { selectedAccount = null; accountDialogOpen = false; }
      notice = 'Account deleted.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Account could not be deleted.';
    } finally {
      deletingId = '';
      pendingDeleteAccount = null;
    }
  }
</script>

<svelte:head>
  <title>Accounts · Maxer</title>
  <meta name="description" content="Organize destination account records and manage sign-in separately through the encrypted credential vault." />
</svelte:head>
<main class="content standalone accounts-page">
  <PageHeader
    title="Account manager"
    description="Keep the job boards and hiring platforms you use organized. Account records identify a destination; they do not sign in or prove that a session is active."
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="/vault">Credential vault</a>
    <a  class="quiet-button" href="/browser-profiles">Browser profiles</a>
    </svelte:fragment>
  </PageHeader>

  <section class="account-summary" aria-label="Account overview">
    {#each accountMetrics as metric}
      <article><span>{metric.label}</span><strong>{metric.count}</strong><small>{metric.detail}</small></article>
    {/each}
  </section>

  <div class="account-explainer" role="note">
    <span><Icon name="info" size={19} /></span>
    <p><strong>Account records never contain passwords.</strong> Save login secrets only in the encrypted Credential Vault, then sign in directly on the employer website in the visible assisted browser. The “connected” status is your own manual label, not Maxer verification.</p>
    <a href="/vault">Open vault <Icon name="arrow_forward" size={15} /></a>
  </div>
  <DisclosureSection id="accounts-signin-guide" title="More options" summary="Understand accounts, sign-in, and the credential vault" tier="more">
<section class="panel account-connection-guide">
    <h2>How destination sign-in works</h2>
    <ol>
      <li>Add the account record here so Maxer can associate it with the correct employer platform.</li>
      <li>Unlock the local Credential Vault and store the username and password there. The vault encrypts credentials on this device; account records never contain passwords.</li>
      <li>From an application, open the visible assisted browser for that platform. Sign in directly on the employer site when prompted. The isolated browser profile can retain the session between runs.</li>
      <li>Review the application and any screening questions yourself. Maxer will only perform submission after the separate, per-application approval flow and only for an employer host with an approved submit permission.</li>
    </ol>
    <p class="fine-print">Vault credentials are not automatically submitted to a website when you create an account record. The account status below is a manual label, not proof of authentication.</p>
    <div class="job-actions"><a class="secondary" href="/vault">Open encrypted credential vault</a><a class="secondary" href="/browser-profiles">Manage browser profiles</a></div>
  </section>
</DisclosureSection>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  <div class="account-layout">
    <section class="panel account-panel account-editor" id="add-account">
      <div class="account-panel-heading"><div><p class="eyebrow">DESTINATION SETUP</p><h2>{editingId ? 'Edit account' : 'Add an account'}</h2></div><Badge tone={editingId ? 'warning' : 'neutral'}>{editingId ? 'Editing' : 'Account record'}</Badge></div>
      <p class="muted">Associate each saved account with a supported ATS, job board, or career portal.</p>
      <form class="account-form" onsubmit={saveAccount}>
        <label for="account-platform">Platform
          <select id="account-platform" name="platformId" bind:value={platformId} required>
            {#each data.platforms as platform}
              <option value={platform.id}>{platform.displayName} · {platform.category}</option>
            {/each}
          </select>
        </label>
        <label for="account-name">Account name
          <input id="account-name" name="displayName" bind:value={displayName} maxlength="120" required placeholder="Personal account" />
        </label>
        <DisclosureSection id="account-record-options" title="More options" summary="Set a status label or add a non-secret identifier and notes" tier="more">
          <label for="account-identifier">Account identifier (optional, not encrypted)
            <input id="account-identifier" name="loginIdentifier" bind:value={loginIdentifier} maxlength="320" autocomplete="off" placeholder="Personal account reference" />
          </label>
          <p class="fine-print">This is ordinary account metadata. Store a login username or email in the Credential vault to encrypt it.</p>
          <label for="account-status">Status
            <select id="account-status" name="status" bind:value={status}>
              <option value="not_connected">Not connected</option>
              <option value="connected">Connected · unverified (manual label)</option>
              <option value="needs_attention">Needs attention</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
          <label for="account-notes">Notes (optional)
            <textarea id="account-notes" name="notes" bind:value={notes} maxlength="1000" rows="3" placeholder="Optional reminder; do not put passwords or recovery codes here."></textarea>
          </label>
        </DisclosureSection>
        <div class="account-form-actions">
          <button class="primary" type="submit" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add account'}</button>
          {#if editingId}<button class="quiet-button" type="button" disabled={saving} onclick={resetForm}>Cancel</button>{/if}
        </div>
      </form>
    </section>
    <section class="panel account-panel saved-accounts" id="saved-accounts">
      <div class="section-heading">
        <div><p class="eyebrow">YOUR DESTINATIONS</p><h2>Saved accounts</h2></div>
        <Badge>{filteredAccounts.length} of {accounts.length}</Badge>
      </div>
      <div class="account-filters">
        <label for="account-search">Find an account<input id="account-search" type="search" bind:value={accountSearch} placeholder="Search name or platform…" /></label>
        <label for="account-status-filter">Status
          <select id="account-status-filter" bind:value={accountStatusFilter}>
            <option value="all">All statuses</option><option value="not_connected">Not connected</option><option value="connected">Connected</option><option value="needs_attention">Needs attention</option><option value="disabled">Disabled</option>
          </select>
        </label>
      </div>
      {#if filteredAccounts.length}
        <div class="account-list">
          {#each filteredAccounts as account (account.id)}
            <article class="account-card">
              <div class="account-card-heading">
                <div>
                  <h3>{account.displayName}</h3>
                  <p>{account.platformName} · {account.platformCategory}</p>
                  {#if account.loginIdentifier}<p>{account.loginIdentifier}</p>{/if}
                </div>
                <span class="account-status" class:account-status-connected={account.status === 'connected'} class:account-status-needs_attention={account.status === 'needs_attention'} class:account-status-disabled={account.status === 'disabled'}>{statusLabel(account.status)}</span>
              </div>
              {#if account.notes}<p>{account.notes}</p>{/if}
              <p class="fine-print">Updated {new Date(account.updatedAt).toLocaleString()}</p>
              <div class="account-card-actions">
                <button class="secondary" type="button" onclick={() => { selectedAccount = account; accountDialogOpen = true; }}>View / manage</button>
                <button class="quiet-button" type="button" onclick={() => editAccount(account)}>Edit</button>
                <DisclosureSection id={'account-delete-' + account.id} title="Advanced" summary="Remove this connected-account record" tier="advanced" description="This removes the saved account record from Maxer. It does not delete the account on the employer website.">
                  <button class="quiet-button" type="button" disabled={deletingId === account.id} onclick={() => deleteAccount(account)}>{deletingId === account.id ? 'Deleting…' : 'Delete'}</button>
                </DisclosureSection>
              </div>
            </article>
          {/each}
        </div>
      {:else}
        <div class="empty-state"><h3>{accounts.length ? 'No accounts match' : 'No accounts saved'}</h3><p>{accounts.length ? 'Try another name or status filter.' : 'Add an account to keep its platform and login identifier organized. Maxer will not request or store its password in this step.'}</p></div>
      {/if}
    </section>
  </div>
  <Dialog bind:open={accountDialogOpen} title={selectedAccount?.displayName ?? 'Account details'} description="Account metadata only. Passwords and recovery codes stay in the encrypted credential vault.">
    {#if selectedAccount}
      {@const dialogAccount = selectedAccount}
      <div class="account-dialog-details">
        <p><strong>Platform:</strong> {dialogAccount.platformName} · {dialogAccount.platformCategory}</p>
        <p><strong>Status:</strong> {statusLabel(dialogAccount.status)}</p>
        <p><strong>Identifier:</strong> {dialogAccount.loginIdentifier || 'Not set'}</p>
        <p><strong>Notes:</strong> {dialogAccount.notes || 'No notes'}</p>
        <p class="fine-print">Updated {new Date(dialogAccount.updatedAt).toLocaleString()}</p>
        <div class="account-form-actions">
          <button class="primary" type="button" onclick={() => { editAccount(dialogAccount); accountDialogOpen = false; }}>Edit account</button>
          <button class="quiet-button" type="button" onclick={() => { accountDialogOpen = false; deleteAccount(dialogAccount); }}>Delete account</button>
        </div>
      </div>
    {/if}
  </Dialog>
  <Dialog bind:open={deleteDialogOpen} title="Delete account record?" description="This removes the saved account metadata from Maxer. It does not close or delete the account on the external platform.">
    {#if pendingDeleteAccount}
      <p>Delete <strong>{pendingDeleteAccount.displayName}</strong> on {pendingDeleteAccount.platformName}?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmDeleteAccount} disabled={deletingId === pendingDeleteAccount.id}>Delete account</button><button class="secondary" type="button" onclick={() => { deleteDialogOpen=false; pendingDeleteAccount=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
<style>
  .accounts-page :global(.ui-page-header) { margin-bottom: 19px; }
  .accounts-page :global(.ui-page-description) { max-width: 740px; }
  .account-summary { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 11px; margin-bottom: 16px; }
  .account-summary article { display: grid; gap: 5px; min-width: 0; padding: 15px 16px; border: 1px solid var(--mx-border); border-radius: 15px; background: var(--mx-surface); }
  .account-summary span { color: var(--mx-muted); font-size: 11px; font-weight: 750; }
  .account-summary strong { color: var(--mx-text); font-size: 25px; font-weight: 820; letter-spacing: -.05em; font-variant-numeric: tabular-nums; }
  .account-summary small { color: var(--mx-muted); font-size: 11px; }
  .account-explainer { display: grid; grid-template-columns: 30px minmax(0,1fr) auto; align-items: center; gap: 10px; margin: 0 0 21px; padding: 13px 15px; border: 1px solid var(--mx-border); border-radius: 14px; background: var(--mx-surface-muted); color: var(--mx-text); }
  .account-explainer > span { display: grid; width: 29px; height: 29px; place-items: center; border-radius: 9px; background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .account-explainer p { margin: 0; color: var(--mx-muted); font-size: 12px; line-height: 1.55; }
  .account-explainer p strong { color: var(--mx-text); }
  .account-explainer a { display: inline-flex; align-items: center; gap: 4px; color: var(--mx-accent-strong); font-size: 11px; font-weight: 800; white-space: nowrap; }
  .accounts-page .account-layout { align-items: start; }
  .accounts-page .account-panel { min-width: 0; }
  .account-panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 12px; }
  .account-panel-heading .eyebrow { margin: 0 0 4px; }
  .account-panel-heading h2 { margin: 0; }
  .saved-accounts .section-heading { align-items: center; }
  .saved-accounts .section-heading .eyebrow { margin: 0 0 4px; }
  .saved-accounts .section-heading h2 { margin: 0; }
  .saved-accounts .section-heading :global(.ui-badge) { font-variant-numeric: tabular-nums; }
  .account-summary,.account-explainer,.accounts-page #add-account,.accounts-page #saved-accounts { scroll-margin-top: 24px; }
  @media (max-width: 980px) { .account-summary { grid-template-columns: repeat(2,minmax(0,1fr)); } }
  @media (max-width: 640px) {
    .accounts-page :global(.ui-page-actions) { width: 100%; }
    .accounts-page :global(.ui-page-actions a) { flex: 1 1 auto; }
    .account-explainer { grid-template-columns: 28px minmax(0,1fr); }
    .account-explainer a { grid-column: 2; justify-self: start; }
    .account-summary { gap: 8px; }
    .account-summary article { padding: 12px; }
    .account-summary strong { font-size: 22px; }
  }
</style>

</main>
