<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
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
      const response = await fetch(editingId ? '/api/accounts/' + editingId : '/api/accounts', {
        method: editingId ? 'PATCH' : 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          platformId,
          displayName,
          loginIdentifier: loginIdentifier.trim() || null,
          status,
          notes: notes.trim() || null
        })
      });
      const result = await response.json() as { account?: Account; error?: string };
      if (!response.ok || !result.account) throw new Error(result.error ?? 'Account could not be saved.');
      if (editingId) {
        accounts = accounts.map((account) => account.id === editingId ? result.account! : account);
        notice = 'Account updated.';
      } else {
        accounts = [...accounts, result.account].sort((a, b) => a.platformName.localeCompare(b.platformName) || a.displayName.localeCompare(b.displayName));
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

<svelte:head><title>Accounts · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">DESTINATION ACCOUNTS</p>
  <h1>Account manager</h1>
  <p class="muted">Keep track of the job boards and hiring platforms where you have candidate accounts.</p>
  <div class="notice account-explainer" role="note"><strong>Saving an account here does not sign in to that website.</strong> This page stores a platform name, identifier, and your own status label only. It does not use OAuth or verify a website session.</div>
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
    <section class="panel account-panel">
      <h2>{editingId ? 'Edit account' : 'Add an account'}</h2>
      <p class="muted">Associate each saved account with a supported ATS, job board, or career portal.</p>
      <form class="account-form" onsubmit={saveAccount}>
        <label for="account-platform">Platform
          <select id="account-platform" bind:value={platformId} required>
            {#each data.platforms as platform}
              <option value={platform.id}>{platform.displayName} · {platform.category}</option>
            {/each}
          </select>
        </label>
        <label for="account-name">Account name
          <input id="account-name" bind:value={displayName} maxlength="120" required placeholder="Personal account" />
        </label>
        <DisclosureSection id="account-record-options" title="More options" summary="Set a status label or add a non-secret identifier and notes" tier="more">
          <label for="account-identifier">Account identifier (optional, not encrypted)
            <input id="account-identifier" bind:value={loginIdentifier} maxlength="320" autocomplete="off" placeholder="Personal account reference" />
          </label>
          <p class="fine-print">This is ordinary account metadata. Store a login username or email in the Credential vault to encrypt it.</p>
          <label for="account-status">Status
            <select id="account-status" bind:value={status}>
              <option value="not_connected">Not connected</option>
              <option value="connected">Connected · unverified (manual label)</option>
              <option value="needs_attention">Needs attention</option>
              <option value="disabled">Disabled</option>
            </select>
          </label>
          <label for="account-notes">Notes (optional)
            <textarea id="account-notes" bind:value={notes} maxlength="1000" rows="3" placeholder="Optional reminder; do not put passwords or recovery codes here."></textarea>
          </label>
        </DisclosureSection>
        <div class="account-form-actions">
          <button class="primary" type="submit" disabled={saving || !platformId || !displayName.trim()}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Add account'}</button>
          {#if editingId}<button class="quiet-button" type="button" disabled={saving} onclick={resetForm}>Cancel</button>{/if}
        </div>
      </form>
    </section>
    <section class="panel account-panel">
      <div class="section-heading">
        <div><h2>Saved accounts</h2><p class="fine-print">{filteredAccounts.length} of {accounts.length} account records</p></div>
      </div>
      <div class="account-filters">
        <label for="account-search">Find an account<input id="account-search" bind:value={accountSearch} placeholder="Search name or platform…" /></label>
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
      <div class="account-dialog-details">
        <p><strong>Platform:</strong> {selectedAccount.platformName} · {selectedAccount.platformCategory}</p>
        <p><strong>Status:</strong> {statusLabel(selectedAccount.status)}</p>
        <p><strong>Identifier:</strong> {selectedAccount.loginIdentifier || 'Not set'}</p>
        <p><strong>Notes:</strong> {selectedAccount.notes || 'No notes'}</p>
        <p class="fine-print">Updated {new Date(selectedAccount.updatedAt).toLocaleString()}</p>
        <div class="account-form-actions">
          <button class="primary" type="button" onclick={() => { editAccount(selectedAccount!); accountDialogOpen = false; }}>Edit account</button>
          <button class="quiet-button" type="button" onclick={() => { accountDialogOpen = false; deleteAccount(selectedAccount!); }}>Delete account</button>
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
</main>
