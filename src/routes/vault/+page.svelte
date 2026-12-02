<script lang="ts">
  // oxlint-disable unicorn/consistent-function-scoping -- callbacks retain page/session/lifecycle scope or browser serialization context.
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import { onMount } from 'svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import type { PageData } from './$types.js';

  export let data: PageData;

  type Credential = {
    id: string;
    accountId: string;
    accountName: string;
    platformName: string;
    updatedAt: string;
  };

  let configured = false;
  let unlocked = false;
  let credentials: Credential[] = [];
  $: linkedCredentialAccounts = new Set(credentials.map((credential) => credential.accountId)).size;
  $: vaultStatusLabel = !configured ? 'Not initialized' : unlocked ? 'Unlocked' : 'Locked';
  let credentialSearch = '';
  $: filteredCredentials = credentials.filter((credential) => {
    const query = credentialSearch.trim().toLowerCase();
    return !query || [credential.accountName, credential.platformName].join(' ').toLowerCase().includes(query);
  });
  let idleTimeoutSeconds = 300;
  let masterPassword = '';
  let confirmMasterPassword = '';
  let unlockPassword = '';
  let recoveryKey = '';
  let recoveryKeyOnce = '';
  let newMasterPassword = '';
  let confirmNewMasterPassword = '';
  let rotationMasterPassword = '';
  let reauthPassword = '';
  let accountId = data.accounts[0]?.id ?? '';
  let credentialUsername = '';
  let credentialPassword = '';
  let revealedUsernames: Record<string, string> = {};
  let revealedPasswords: Record<string, string> = {};
  let backupInput: HTMLInputElement | undefined;
  let recentAuth = false;
  let saving = false;
  let notice = '';
  let errorMessage = '';
  let authTimer: number | undefined;
  let revealTimers: Record<string, number> = {};
  type ProviderId = 'keepassxc' | 'bitwarden' | '1password' | 'protonpass';
  type ProviderStatus = { id: ProviderId; name: string; installed: boolean; unlocked: boolean; message: string };
  type ProviderItem = { id: string; title: string; username: string | null; url: string | null; vaultName: string | null };
  type ProviderLink = { accountId: string; accountName: string; platformName: string; provider: ProviderId; itemRef: string; itemTitle: string; vaultName: string | null; itemUrl: string; linkedAt: string; updatedAt: string };
  let providerStatuses: ProviderStatus[] = [];
  let providerLinks: ProviderLink[] = [];
  let selectedProvider: ProviderId = 'bitwarden';
  let providerQuery = '';
  let providerVaultName = '';
  let providerItems: ProviderItem[] = [];
  let selectedProviderItemId = '';
  let providerAccountId = data.accounts[0]?.id ?? '';
  let providerItemUrl = '';
  let providerBusy = false;
  let pendingProviderUnlink: ProviderLink | null = null;
  let providerUnlinkDialogOpen = false;
  let pendingProviderHandoff: ProviderLink | null = null;
  let providerHandoffDialogOpen = false;
  let pendingCredentialDelete: Credential | null = null;
  let credentialDeleteDialogOpen = false;

  async function api(path: string, method = 'GET', body?: unknown): Promise<Record<string, unknown>> {
    const response = await fetch(path, {
      method,
      ...(body === undefined ? {} : {
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body)
      })
    });
    const result = await response.json() as Record<string, unknown>;
    if (!response.ok) throw new Error(typeof result.error === 'string' ? result.error : 'Vault request failed.');
    return result;
  }

  function setRecentAuth(value: boolean) {
    recentAuth = value;
    if (authTimer !== undefined) window.clearTimeout(authTimer);
    if (value) authTimer = window.setTimeout(() => { recentAuth = false; }, 60_000);
  }

  async function refresh() {
    try {
      const result = await api('/api/vault');
      configured = result.configured === true;
      unlocked = result.unlocked === true;
      idleTimeoutSeconds = typeof result.idleTimeoutSeconds === 'number' ? result.idleTimeoutSeconds : 300;
      credentials = Array.isArray(result.credentials) ? result.credentials as Credential[] : [];
      if (!unlocked) {
        revealedPasswords = {};
        revealedUsernames = {};
        setRecentAuth(false);
      }
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Vault status could not be loaded.';
    }
  }

  async function refreshProviders() {
    try {
      const result = await api('/api/credential-providers');
      providerStatuses = Array.isArray(result.providers) ? result.providers as ProviderStatus[] : [];
      providerLinks = Array.isArray(result.links) ? result.links as ProviderLink[] : [];
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Password managers could not be checked.';
    }
  }

  async function searchProviderItems() {
    if (providerQuery.trim().length < 2) {
      errorMessage = 'Enter at least 2 characters to search the password manager.';
      return;
    }
    providerBusy = true;
    errorMessage = '';
    try {
      const params = new URLSearchParams({
        provider: selectedProvider,
        query: providerQuery.trim(),
        ...(providerVaultName.trim() ? { vaultName: providerVaultName.trim() } : {})
      });
      const result = await api('/api/credential-providers/items?' + params.toString());
      providerItems = Array.isArray(result.items) ? result.items as ProviderItem[] : [];
      selectedProviderItemId = providerItems[0]?.id ?? '';
      providerItemUrl = providerItems[0]?.url ?? '';
      if (!providerItems.length) notice = 'No login items matched that search.';
    } catch (error) {
      providerItems = [];
      errorMessage = error instanceof Error ? error.message : 'Password-manager search failed.';
    } finally {
      providerBusy = false;
    }
  }

  async function linkProviderItem() {
    const item = providerItems.find((entry) => entry.id === selectedProviderItemId);
    if (!item || !providerAccountId) {
      errorMessage = 'Choose a Maxer account and a password-manager login.';
      return;
    }
    providerBusy = true;
    errorMessage = '';
    try {
      await api('/api/credential-providers/links', 'POST', {
        accountId: providerAccountId,
        provider: selectedProvider,
        itemRef: item.id,
        itemTitle: item.title,
        vaultName: (item.vaultName ?? providerVaultName.trim()) || null,
        itemUrl: providerItemUrl.trim() || item.url || ''
      });
      await refreshProviders();
      notice = 'External login linked. Maxer stores only its reference, not the password.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Password-manager login could not be linked.';
    } finally {
      providerBusy = false;
    }
  }

  function unlinkProviderItem(accountIdToUnlink: string) {
    pendingProviderUnlink = providerLinks.find((link) => link.accountId === accountIdToUnlink) ?? null;
    providerUnlinkDialogOpen = pendingProviderUnlink !== null;
  }

  async function confirmUnlinkProviderItem() {
    const link = pendingProviderUnlink;
    if (!link) return;
    providerUnlinkDialogOpen = false;
    providerBusy = true;
    errorMessage = '';
    try {
      await api('/api/credential-providers/links/' + link.accountId, 'DELETE');
      await refreshProviders();
      notice = 'Password-manager link removed.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Password-manager link could not be removed.';
    } finally {
      providerBusy = false;
      pendingProviderUnlink = null;
    }
  }

  function handoffProviderCredential(link: ProviderLink) {
    pendingProviderHandoff = link;
    providerHandoffDialogOpen = true;
  }

  async function confirmProviderHandoff() {
    const link = pendingProviderHandoff;
    if (!link) return;
    providerHandoffDialogOpen = false;
    providerBusy = true;
    errorMessage = '';
    try {
      const result = await api('/api/credential-providers/handoff', 'POST', {
        accountId: link.accountId,
        confirmed: true
      });
      notice = 'Credential handoff complete on ' + String(result.host) +
        '. Username filled: ' + String(result.usernameFilled === true ? 'yes' : 'no') +
        '. Password filled: ' + String(result.passwordFilled === true ? 'yes' : 'no') +
        '. Review the form yourself; nothing was submitted.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Credential handoff failed.';
    } finally {
      providerBusy = false;
      pendingProviderHandoff = null;
    }
  }

  onMount(() => {
    void refreshProviders();
    const refreshVisible = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    refreshVisible();
    const interval = window.setInterval(refreshVisible, 30000);
    document.addEventListener('visibilitychange', refreshVisible);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', refreshVisible);
      if (authTimer !== undefined) window.clearTimeout(authTimer);
      for (const timer of Object.values(revealTimers)) window.clearTimeout(timer);
    };
  });

  async function initializeVault(event: SubmitEvent) {
    event.preventDefault();
    notice = '';
    errorMessage = '';
    if (masterPassword !== confirmMasterPassword) {
      errorMessage = 'The master passwords do not match.';
      return;
    }
    saving = true;
    try {
      const result = await api('/api/vault', 'POST', { masterPassword });
      recoveryKeyOnce = String(result.recoveryKey ?? '');
      masterPassword = '';
      confirmMasterPassword = '';
      unlocked = true;
      configured = true;
      setRecentAuth(true);
      notice = 'Vault initialized. Save the recovery key now; it cannot be displayed again.';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Vault setup failed.';
    } finally {
      saving = false;
    }
  }

  async function unlock() {
    notice = '';
    errorMessage = '';
    try {
      await api('/api/vault/unlock', 'POST', { masterPassword: unlockPassword });
      unlockPassword = '';
      unlocked = true;
      setRecentAuth(true);
      notice = 'Vault unlocked.';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Vault unlock failed.';
    }
  }

  async function recover() {
    notice = '';
    errorMessage = '';
    try {
      await api('/api/vault/recovery', 'POST', { recoveryKey: recoveryKey.trim() });
      unlocked = true;
      setRecentAuth(true);
      notice = 'Vault recovered. Set a new master password below.';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Vault recovery failed.';
    }
  }

  async function lock() {
    try {
      await api('/api/vault/lock', 'POST', {});
      revealedPasswords = {};
      revealedUsernames = {};
      setRecentAuth(false);
      unlocked = false;
      notice = 'Vault locked.';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Vault could not be locked.';
    }
  }

  async function reauthenticate(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    try {
      await api('/api/vault/reauth', 'POST', { masterPassword: reauthPassword });
      reauthPassword = '';
      setRecentAuth(true);
      notice = 'Sensitive actions are enabled for 60 seconds.';
    } catch (error) {
      setRecentAuth(false);
      errorMessage = error instanceof Error ? error.message : 'Re-authentication failed.';
    }
  }

  async function changeMasterPassword(event: SubmitEvent) {
    event.preventDefault();
    if (newMasterPassword !== confirmNewMasterPassword) {
      errorMessage = 'The new master passwords do not match.';
      return;
    }
    errorMessage = '';
    try {
      await api('/api/vault/master-password', 'POST', { masterPassword: newMasterPassword });
      newMasterPassword = '';
      confirmNewMasterPassword = '';
      setRecentAuth(true);
      notice = 'Master password changed. Your recovery key remains valid.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Master password could not be changed.';
    }
  }

  async function rotateDataKey(event: SubmitEvent) {
    event.preventDefault();
    errorMessage = '';
    notice = '';
    try {
      await api('/api/vault/rotate-key', 'POST', {
        masterPassword: rotationMasterPassword,
        recoveryKey: recoveryKey.trim()
      });
      rotationMasterPassword = '';
      setRecentAuth(true);
      notice = 'The vault data key was rotated. Your existing recovery key remains valid.';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Vault data-key rotation failed.';
    }
  }

  async function saveCredential(event: SubmitEvent) {
    event.preventDefault();
    if (!accountId || !credentialPassword) return;
    saving = true;
    errorMessage = '';
    notice = '';
    try {
      const existing = credentials.find((credential) => credential.accountId === accountId);
      if (existing) {
        await api('/api/vault/credentials/' + existing.id, 'PATCH', {
          password: credentialPassword,
          ...(credentialUsername.trim() ? { username: credentialUsername.trim() } : {})
        });
        notice = 'Encrypted login updated.';
      } else {
        await api('/api/vault/credentials', 'POST', {
          accountId,
          password: credentialPassword,
          ...(credentialUsername.trim() ? { username: credentialUsername.trim() } : {})
        });
        notice = 'Login encrypted and saved.';
      }
      credentialUsername = '';
      credentialPassword = '';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Password could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function revealCredential(credential: Credential, copy = false) {
    errorMessage = '';
    try {
      const result = await api('/api/vault/credentials/' + credential.id + '/reveal', 'POST', {});
      const password = String(result.password ?? '');
      const username = typeof result.username === 'string' ? result.username : '';
      if (copy) {
        await navigator.clipboard.writeText(password);
        notice = 'Password copied. Maxer will clear it from the clipboard after 30 seconds when browser permissions allow.';
        window.setTimeout(async () => {
          try {
            if (await navigator.clipboard.readText() === password) await navigator.clipboard.writeText('');
          } catch {
            // Clipboard read access may be denied by the browser.
          }
        }, 30_000);
      } else {
        revealedPasswords = { ...revealedPasswords, [credential.id]: password };
        revealedUsernames = { ...revealedUsernames, [credential.id]: username };
        const oldTimer = revealTimers[credential.id];
        if (oldTimer !== undefined) window.clearTimeout(oldTimer);
        revealTimers[credential.id] = window.setTimeout(() => {
          const next = { ...revealedPasswords };
          delete next[credential.id];
          revealedPasswords = next;
          const nextUsernames = { ...revealedUsernames };
          delete nextUsernames[credential.id];
          revealedUsernames = nextUsernames;
          delete revealTimers[credential.id];
        }, 30_000);
      }
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Credential could not be revealed.';
    }
  }

  function removeCredential(credential: Credential) {
    pendingCredentialDelete = credential;
    credentialDeleteDialogOpen = true;
  }

  async function confirmRemoveCredential() {
    const credential = pendingCredentialDelete;
    if (!credential) return;
    credentialDeleteDialogOpen = false;
    errorMessage = '';
    try {
      await api('/api/vault/credentials/' + credential.id, 'DELETE');
      const next = { ...revealedPasswords };
      delete next[credential.id];
      revealedPasswords = next;
      const nextUsernames = { ...revealedUsernames };
      delete nextUsernames[credential.id];
      revealedUsernames = nextUsernames;
      notice = 'Credential deleted.';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Credential could not be deleted.';
    } finally {
      pendingCredentialDelete = null;
    }
  }

  async function copyRecoveryKey() {
    try {
      await navigator.clipboard.writeText(recoveryKeyOnce);
      notice = 'Recovery key copied. Store it somewhere separate from this device.';
    } catch {
      errorMessage = 'Clipboard access is unavailable. Select and copy the recovery key manually.';
    }
  }

  async function downloadBackup() {
    errorMessage = '';
    try {
      const result = await api('/api/vault/backup', 'POST', { mode: 'export', recoveryKey: recoveryKey.trim() });
      const backupText = JSON.stringify(result.backup, null, 2);
      if (!backupText) throw new Error('Backup is empty.');
      const blob = new Blob([backupText], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'maxer-encrypted-vault-backup-' + new Date().toISOString().slice(0, 10) + '.json';
      link.click();
      URL.revokeObjectURL(url);
      notice = 'Encrypted vault backup created.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Backup could not be created.';
    }
  }

  async function restoreBackup() {
    const file = backupInput?.files?.[0];
    if (!file) {
      errorMessage = 'Choose an encrypted vault backup file.';
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      errorMessage = 'Backup files must be 5 MB or smaller.';
      return;
    }
    errorMessage = '';
    try {
      const backup = JSON.parse(await file.text()) as unknown;
      await api('/api/vault/backup', 'POST', { mode: 'restore', recoveryKey: recoveryKey.trim(), backup });
      configured = true;
      unlocked = true;
      setRecentAuth(true);
      notice = 'Encrypted backup restored and vault unlocked.';
      await refresh();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Backup could not be restored.';
    }
  }
</script>

<svelte:head>
  <title>Credential vault · Maxer</title>
  <meta name="description" content="Manage locally encrypted job-platform credentials." />
</svelte:head>

<main class="content standalone vault-page">
  <PageHeader
    title="Credential vault"
    description="Manage passwords encrypted on this device. Credentials are excluded from ordinary workspace exports and are never exposed to browser extensions."
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="/accounts">Destination accounts</a>
    <a  class="quiet-button" href="/browser-profiles">Browser profiles</a>
    </svelte:fragment>
  </PageHeader>

  <section class="vault-overview" aria-label="Credential vault status">
    <article>
      <span>Vault status</span>
      <strong>{vaultStatusLabel}</strong>
      <small>{#if !configured}Create a separate master password{:else if unlocked}Credential access is available{:else}Credentials remain encrypted while locked{/if}</small>
    </article>
    <article>
      <span>Saved credentials</span>
      <strong>{unlocked ? credentials.length : '—'}</strong>
      <small>{unlocked ? 'Encrypted login records' : 'Unlock to view counts'}</small>
    </article>
    <article>
      <span>Linked accounts</span>
      <strong>{unlocked ? linkedCredentialAccounts : '—'}</strong>
      <small>{unlocked ? 'Destination accounts with a saved login' : 'Unlock to view links'}</small>
    </article>
    <article>
      <span>Inactivity lock</span>
      <strong>{configured ? idleTimeoutSeconds === 0 ? 'Disabled' : Math.round(idleTimeoutSeconds / 60) + ' min' : '—'}</strong>
      <small>{configured ? 'Configured vault timeout' : 'Set after initialization'}</small>
    </article>
  </section>

  <nav class="vault-section-nav" aria-label="Credential vault sections">
    <a href="#vault-status"><Icon name="lock" size={15} />Status and unlock</a>
    <a href="#vault-password-manager-integrations"><Icon name="key" size={15} />Password managers</a>
    {#if unlocked}<a href="#saved-credentials"><Icon name="password" size={15} />Saved credentials</a>{/if}
    {#if unlocked}
      <a href="#vault-recovery-backup"><Icon name="backup" size={15} />Recovery and backup</a>
    {:else if configured}
      <a href="#vault-recovery-key"><Icon name="backup" size={15} />Recovery and backup</a>
    {:else}
      <a href="#vault-restore-backup"><Icon name="backup" size={15} />Recovery and backup</a>
    {/if}
  </nav>

  {#if notice}<p class="notice vault-feedback" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error vault-feedback" role="alert">{errorMessage}</p>{/if}

  <section class="panel vault-panel" id="vault-status">
    <div class="vault-heading">
      <div>
        <h2>Vault status</h2>
        <p class="fine-print">{#if !configured}Not initialized{:else if unlocked}{idleTimeoutSeconds === 0 ? 'Unlocked · inactivity locking disabled' : 'Unlocked · auto-locks after ' + Math.round(idleTimeoutSeconds / 60) + ' minutes of inactivity'}{:else}Locked · credentials remain encrypted{/if}</p>
      </div>
      {#if unlocked}<button class="secondary" type="button" onclick={lock}>Lock vault</button>{/if}
    </div>

    {#if !configured}
      <p class="muted">Create a separate master password. It is not your Maxer owner-login password.</p>
      <form class="vault-form" onsubmit={initializeVault}>
        <label for="vault-master">Master password
          <input id="vault-master" type="password" bind:value={masterPassword} minlength="12" maxlength="1024" autocomplete="new-password" required />
        </label>
        <label for="vault-master-confirm">Confirm master password
          <input id="vault-master-confirm" type="password" bind:value={confirmMasterPassword} minlength="12" maxlength="1024" autocomplete="new-password" required />
        </label>
        <button class="primary" type="submit" disabled={saving}>{saving ? 'Creating…' : 'Create encrypted vault'}</button>
      </form>
      <DisclosureSection id="vault-restore-backup" title="Advanced recovery" summary="Restore an encrypted backup from a separate device or previous installation" tier="advanced" description="Restoring replaces the current vault state. Verify the backup source and recovery key before continuing.">
        <div class="vault-restore">
          <h3>Restore an existing backup</h3>
          <label for="vault-backup-file">Encrypted backup file
            <input id="vault-backup-file" bind:this={backupInput} type="file" accept=".json,application/json" />
          </label>
          <label for="vault-recovery">Recovery key
            <input id="vault-recovery" type="password" bind:value={recoveryKey} autocomplete="off" />
          </label>
          <button class="secondary" type="button" onclick={restoreBackup}>Restore backup</button>
        </div>
      </DisclosureSection>
    {:else if !unlocked}
      <form class="vault-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
        <label for="vault-unlock-password">Master password
          <input id="vault-unlock-password" type="password" bind:value={unlockPassword} autocomplete="current-password" required />
        </label>
        <button class="primary" type="submit">Unlock vault</button>
      </form>
      <DisclosureSection id="vault-recovery-key" title="Advanced recovery" summary="Use a recovery key if you cannot unlock with your master password" tier="advanced" description="Anyone with the recovery key can recover access to your encrypted credentials. Keep it private and offline.">
        <div class="vault-recovery">
        <h3>Recover with your recovery key</h3>
        <label for="vault-recovery-key">Recovery key
          <input id="vault-recovery-key" type="password" bind:value={recoveryKey} autocomplete="off" />
        </label>
        <button class="secondary" type="button" disabled={!recoveryKey.trim()} onclick={recover}>Recover vault</button>
        </div>
      </DisclosureSection>
      <p class="fine-print">The recovery key can unlock credentials and replace a forgotten master password. Keep it offline and separate from this device.</p>
    {/if}

    {#if recoveryKeyOnce}
      <div class="vault-recovery-key" role="alert">
        <h3>Save this recovery key now</h3>
        <p>This is shown only once. Anyone with it can recover your vault. Store it offline, separate from your computer.</p>
        <code>{recoveryKeyOnce}</code>
        <button class="secondary" type="button" onclick={copyRecoveryKey}>Copy recovery key</button>
      </div>
    {/if}
  </section>


  <DisclosureSection id="vault-password-manager-integrations" title="Advanced integrations" summary="Connect and link an existing password-manager login" tier="advanced" description="Search for and link only the login you choose. Maxer does not import an entire external vault or store your password-manager master password.">
<section class="panel provider-panel">
    <div class="vault-heading">
      <div>
        <h2>Password manager integrations</h2>
        <p class="muted">Use your existing password manager as the source of truth. Maxer saves only the selected item reference and never imports or stores provider passwords.</p>
      </div>
      <button class="secondary" type="button" disabled={providerBusy} onclick={refreshProviders}>Refresh providers</button>
    </div>
    <div class="provider-status-grid">
      {#each providerStatuses as provider (provider.id)}
        <div class="provider-status">
          <strong>{provider.name}</strong>
          <span class:provider-ready={provider.installed && provider.unlocked}>{provider.installed ? provider.unlocked ? 'Ready' : 'Needs unlock' : 'Not detected'}</span>
          <p>{provider.message}</p>
        </div>
      {/each}
    </div>
    <p class="fine-print">Unlock the manager using its own official application or CLI before searching. Maxer never asks for provider master passwords, API keys, or session tokens.</p>

    <div class="provider-link-form">
      <h3>Link an existing login</h3>
      <label for="provider-kind">Password manager
        <select id="provider-kind" bind:value={selectedProvider} onchange={() => { providerItems = []; selectedProviderItemId = ''; providerItemUrl = ''; }}>
          <option value="keepassxc">KeePassXC</option>
          <option value="bitwarden">Bitwarden</option>
          <option value="1password">1Password</option>
          <option value="protonpass">Proton Pass</option>
        </select>
      </label>
      <label for="provider-vault">Vault name (optional)
        <input id="provider-vault" bind:value={providerVaultName} maxlength="120" placeholder="Limit search to a vault" />
      </label>
      <label for="provider-search">{selectedProvider === 'keepassxc' ? 'Exact KeePassXC entry title' : 'Search login title'}
        <input id="provider-search" bind:value={providerQuery} maxlength="120" placeholder={selectedProvider === 'keepassxc' ? 'Exact entry title' : 'Employer or website'} />
      </label>
      {#if selectedProvider === 'keepassxc'}<p class="fine-print">KeePassXC lookup uses the exposed Title, Username, and URL attributes to select the exact entry. Keep KeePassXC unlocked and its Secret Service group exposed.</p>{/if}
      <button class="secondary" type="button" disabled={providerBusy || providerQuery.trim().length < 2} onclick={searchProviderItems}>{providerBusy ? 'Searching…' : 'Search password manager'}</button>
      {#if providerItems.length}
        <label for="provider-item">Login item
          <select id="provider-item" bind:value={selectedProviderItemId} onchange={() => {
            const item = providerItems.find((entry) => entry.id === selectedProviderItemId);
            providerItemUrl = item?.url ?? '';
          }}>
            {#each providerItems as item (item.id)}
              <option value={item.id}>{item.title}{item.vaultName ? ' · ' + item.vaultName : ''}</option>
            {/each}
          </select>
        </label>
        <label for="provider-item-url">Expected application origin
          <input id="provider-item-url" bind:value={providerItemUrl} maxlength="2048" placeholder="https://boards.greenhouse.io" required />
        </label>
        <label for="provider-account">Link to Maxer account
          <select id="provider-account" bind:value={providerAccountId} required>
            {#each data.accounts as account (account.id)}
              <option value={account.id}>{account.displayName} · {account.platformName}</option>
            {/each}
          </select>
        </label>
        <button class="primary" type="button" disabled={providerBusy || !providerAccountId || !providerItemUrl.trim()} onclick={linkProviderItem}>Link login to account</button>
      {/if}
    </div>

    <div class="provider-linked-list">
      <h3>Linked external logins</h3>
      {#if providerLinks.length}
        {#each providerLinks as link (link.accountId)}
          <article class="provider-linked-item">
            <div>
              <strong>{link.accountName}</strong>
              <p>{link.provider} · {link.itemTitle} · {link.itemUrl}</p>
              <p class="fine-print">{link.platformName} · reference only; password remains in provider vault</p>
            </div>
            <div class="vault-actions">
              <button class="primary" type="button" disabled={providerBusy} onclick={() => handoffProviderCredential(link)}>Fill into active browser</button>
              <button class="quiet-button" type="button" disabled={providerBusy} onclick={() => unlinkProviderItem(link.accountId)}>Unlink</button>
            </div>
          </article>
        {/each}
      {:else}
        <p class="fine-print">No external logins linked yet.</p>
      {/if}
    </div>
    <p class="fine-print">Secure handoff works only when a visible Greenhouse or Lever assisted browser is open on the exact HTTPS origin saved with the login. It fills one unfilled username/password pair only. It does not submit forms or bypass MFA, CAPTCHA, or site restrictions.</p>
  </section>
</DisclosureSection>

  {#if unlocked}
    <section class="panel vault-panel" id="saved-credentials">
      <div class="vault-heading">
        <div><h2>Credentials</h2><p class="fine-print">{credentials.length} saved password{credentials.length === 1 ? '' : 's'}</p></div>
      </div>
      <p class="muted">Passwords are masked by default. Reveal, copy, delete, and backup require recent master-password confirmation or recovery.</p>

      <form class="vault-form vault-reauth" onsubmit={reauthenticate}>
        <label for="vault-reauth">Re-enter master password for sensitive actions
          <input id="vault-reauth" type="password" bind:value={reauthPassword} autocomplete="current-password" required />
        </label>
        <button class="secondary" type="submit">Confirm for 60 seconds</button>
        {#if recentAuth}<span class="vault-auth-state">Recently authenticated</span>{/if}
      </form>

      <form class="vault-form vault-credential-form" onsubmit={saveCredential}>
        <h3>Save or update a login</h3>
        <label for="vault-account">Saved account
          <select id="vault-account" bind:value={accountId} required>
            {#each data.accounts as account}
              <option value={account.id}>{account.displayName} · {account.platformName}</option>
            {/each}
          </select>
        </label>
        <label for="vault-username">Username or email (encrypted, optional)
          <input id="vault-username" bind:value={credentialUsername} maxlength="320" autocomplete="off" />
        </label>
        <label for="vault-password">Password
          <input id="vault-password" type="password" bind:value={credentialPassword} maxlength="2048" autocomplete="new-password" required />
        </label>
        <p class="fine-print">Leave the username blank when updating to keep the previously saved username.</p>
        <button class="primary" type="submit" disabled={saving || !accountId || !credentialPassword}>{saving ? 'Saving…' : credentials.some((credential) => credential.accountId === accountId) ? 'Update encrypted password' : 'Save encrypted password'}</button>
        {#if data.accounts.length === 0}<p class="fine-print">Add a platform account before saving a password.</p>{/if}
      </form>

      <label class="credential-search" for="credential-search">Find a saved credential<input id="credential-search" bind:value={credentialSearch} placeholder="Search account or platform…" /></label>
      {#if filteredCredentials.length}
        <div class="vault-credential-list">
          {#each filteredCredentials as credential (credential.id)}
            <article class="vault-credential">
              <div>
                <strong>{credential.accountName}</strong>
                <p>{credential.platformName} · updated {new Date(credential.updatedAt).toLocaleString()}</p>
                {#if revealedUsernames[credential.id]}<p>Username: {revealedUsernames[credential.id]}</p>{/if}
                <code>{#if revealedPasswords[credential.id]}{revealedPasswords[credential.id]}{:else}••••••••••••{/if}</code>
              </div>
              <DisclosureSection id={'vault-actions-' + credential.id} title="Advanced credential actions" summary="Reveal, copy, or delete this encrypted login" tier="advanced" description="Revealing or copying exposes the password on your screen or clipboard. Recent vault authentication is required.">
                <div class="vault-credential-actions">
                  <button class="secondary" type="button" disabled={!recentAuth} onclick={() => revealCredential(credential)}>{revealedPasswords[credential.id] ? 'Reveal again' : 'Reveal'}</button>
                  <button class="secondary" type="button" disabled={!recentAuth} onclick={() => revealCredential(credential, true)}>Copy</button>
                  <button class="quiet-button" type="button" disabled={!recentAuth} onclick={() => removeCredential(credential)}>Delete</button>
                </div>
              </DisclosureSection>
            </article>
          {/each}
        </div>
      {:else}
        <div class="empty-state"><h3>{credentials.length ? 'No credentials match' : 'No credentials saved'}</h3><p>{credentials.length ? 'Try a different account name or platform.' : 'Choose a saved account above to encrypt its password.'}</p></div>
      {/if}
    </section>

    <DisclosureSection id="vault-recovery-backup" title="Advanced recovery" summary="Download encrypted backups or change the vault master password" tier="advanced" description="Keep the recovery key offline and separate from the encrypted backup. Anyone with both may be able to recover your vault.">
<section class="panel vault-panel">
      <h2>Recovery and encrypted backup</h2>
      <p class="muted">Backups are encrypted with the recovery key and contain encrypted credential records, vault key wrappers, and linked account metadata. A backup cannot be opened without the recovery key.</p>
      <label for="vault-backup-recovery">Recovery key
        <input id="vault-backup-recovery" type="password" bind:value={recoveryKey} autocomplete="off" />
      </label>
      <div class="vault-actions">
        <button class="secondary" type="button" disabled={!recentAuth || !recoveryKey.trim()} onclick={downloadBackup}>Download encrypted backup</button>
      </div>
      <form class="vault-form vault-change-password" onsubmit={changeMasterPassword}>
        <h3>Change master password</h3>
        <label for="vault-new-master">New master password
          <input id="vault-new-master" type="password" bind:value={newMasterPassword} minlength="12" maxlength="1024" autocomplete="new-password" required />
        </label>
        <label for="vault-new-master-confirm">Confirm new master password
          <input id="vault-new-master-confirm" type="password" bind:value={confirmNewMasterPassword} minlength="12" maxlength="1024" autocomplete="new-password" required />
        </label>
        <button class="secondary" type="submit" disabled={!recentAuth}>Change master password</button>
      </form>
      <form class="vault-form vault-change-password" onsubmit={rotateDataKey}>
        <h3>Rotate vault encryption key</h3>
        <p class="fine-print">This re-encrypts saved credentials, persistent browser profiles, and reusable application answers under a new random data key. Both the current master password and recovery key are required. The operation commits as one transaction; the existing recovery key remains valid.</p>
        <label for="vault-rotation-master">Current master password
          <input id="vault-rotation-master" type="password" bind:value={rotationMasterPassword} minlength="12" maxlength="1024" autocomplete="current-password" required />
        </label>
        <button class="secondary" type="submit" disabled={!recentAuth || !recoveryKey.trim() || rotationMasterPassword.length < 12}>Rotate vault data key</button>
      </form>
    </section>
</DisclosureSection>
  {/if}

  <p class="fine-print vault-security-note">The vault locks after your configured inactivity period, or when you log out. Its versioned scrypt settings and unlock-attempt limits are stored with the vault configuration. Data-key rotation re-encrypts vault credentials, browser profiles, and application-answer drafts. Use full-disk encryption; this vault does not encrypt the rest of the SQLite workspace. Independent security review is still required before production use.</p>
  <Dialog bind:open={providerUnlinkDialogOpen} title="Unlink password-manager login?" description="This removes the local reference between the saved Maxer account and the external password-manager item. It does not delete the item from that password manager.">
    {#if pendingProviderUnlink}
      <p>Unlink <strong>{pendingProviderUnlink.itemTitle}</strong> from {pendingProviderUnlink.accountName}?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmUnlinkProviderItem} disabled={providerBusy}>Unlink login</button><button class="secondary" type="button" onclick={() => { providerUnlinkDialogOpen=false; pendingProviderUnlink=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
  <Dialog bind:open={providerHandoffDialogOpen} title="Fill login into the active browser?" description="This sends the selected username and password to the currently visible external website page. Maxer will not submit the form.">
    {#if pendingProviderHandoff}
      <p>Fill the <strong>{pendingProviderHandoff.provider}</strong> login for {pendingProviderHandoff.accountName} into the active page on <strong>{new URL(pendingProviderHandoff.itemUrl).hostname}</strong>?</p>
      <p class="fine-print">Only continue when this is the correct official sign-in page and the browser window is visible. Review the page yourself after filling.</p>
      <div class="job-actions"><button class="primary" type="button" onclick={confirmProviderHandoff} disabled={providerBusy}>Fill credentials</button><button class="secondary" type="button" onclick={() => { providerHandoffDialogOpen=false; pendingProviderHandoff=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
  <Dialog bind:open={credentialDeleteDialogOpen} title="Delete encrypted credential?" description="This permanently removes the locally encrypted login from the Maxer vault. It does not delete the external account.">
    {#if pendingCredentialDelete}
      <p>Delete the encrypted password for <strong>{pendingCredentialDelete.accountName}</strong>?</p>
      <div class="job-actions"><button class="danger-button" type="button" onclick={confirmRemoveCredential} disabled={!recentAuth}>Delete credential</button><button class="secondary" type="button" onclick={() => { credentialDeleteDialogOpen=false; pendingCredentialDelete=null; }}>Cancel</button></div>
    {/if}
  </Dialog>
<style>
  .vault-page { display: grid; gap: 16px; }
  .vault-page :global(.ui-page-header) { margin-bottom: 0; }
  .vault-page :global(.ui-page-description) { max-width: 760px; }
  .vault-overview { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 10px; }
  .vault-overview article { display: grid; gap: 5px; min-width: 0; padding: 14px; border: 1px solid var(--mx-border); border-radius: 14px; background: var(--mx-surface); color: var(--mx-text); box-shadow: none; }
  .vault-overview span { color: var(--mx-muted); font-size: 10px; font-weight: 750; }
  .vault-overview strong { color: var(--mx-text); font-size: 18px; font-weight: 820; overflow-wrap: anywhere; }
  .vault-overview small { color: var(--mx-muted); font-size: 10px; line-height: 1.4; }
  .vault-section-nav { position: sticky; top: 10px; z-index: 4; display: flex; flex-wrap: wrap; gap: 6px; padding: 8px; border: 1px solid var(--mx-border); border-radius: 13px; background: color-mix(in srgb,var(--mx-surface) 92%,transparent); backdrop-filter: blur(14px); box-shadow: var(--mx-shadow-soft); }
  .vault-section-nav a { display: inline-flex; min-height: 44px; align-items: center; gap: 5px; padding: 6px 9px; border-radius: 8px; color: var(--mx-muted); font-size: 10px; font-weight: 750; text-decoration: none; }
  .vault-section-nav a:hover { background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .vault-section-nav a :global(.material-symbols-outlined) { color: var(--mx-accent-strong); font-size: 16px; }
  .vault-page .vault-panel { scroll-margin-top: 82px; }
  .vault-page #vault-status,.vault-page #vault-password-manager-integrations,.vault-page #saved-credentials,.vault-page #vault-recovery-backup { scroll-margin-top: 82px; }
  .vault-feedback { display: flex; align-items: center; gap: 8px; margin: 0; }
  .vault-feedback :global(.material-symbols-outlined) { flex: 0 0 auto; }
  .vault-page .vault-panel,.vault-page .provider-panel { border-color: var(--mx-border); background: var(--mx-surface); color: var(--mx-text); }
  .vault-page input,.vault-page select { background: var(--mx-surface-muted); color: var(--mx-text); border-color: var(--mx-border); }
  @media (max-width: 900px) { .vault-overview { grid-template-columns: repeat(2,minmax(0,1fr)); } }
  @media (max-width: 640px) {
    .vault-page :global(.ui-page-actions) { width: 100%; }
    .vault-page :global(.ui-page-actions a) { flex: 1; }
    .vault-overview { gap: 7px; }
    .vault-overview article { padding: 11px; }
    .vault-overview strong { font-size: 16px; }
    .vault-section-nav { position: static; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
    .vault-section-nav a { flex: 0 0 auto; }
  }
</style>

</main>
