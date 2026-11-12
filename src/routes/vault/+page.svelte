<script lang="ts">
  import { onMount } from 'svelte';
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
  let idleTimeoutSeconds = 300;
  let masterPassword = '';
  let confirmMasterPassword = '';
  let unlockPassword = '';
  let recoveryKey = '';
  let recoveryKeyOnce = '';
  let newMasterPassword = '';
  let confirmNewMasterPassword = '';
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

  onMount(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(), 15000);
    return () => {
      window.clearInterval(interval);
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

  async function removeCredential(credential: Credential) {
    if (!window.confirm('Permanently delete the encrypted password for ' + credential.accountName + '?')) return;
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

<main class="content standalone">
  <a class="back-link" href="/accounts">← Accounts</a>
  <p class="eyebrow">LOCAL SECURITY</p>
  <h1>Credential vault</h1>
  <p class="muted">Passwords are encrypted on this device and are never included in ordinary workspace exports.</p>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="panel vault-panel">
    <div class="vault-heading">
      <div>
        <h2>Vault status</h2>
        <p class="fine-print">{#if !configured}Not initialized{:else if unlocked}Unlocked · auto-locks after {Math.round(idleTimeoutSeconds / 60)} minutes of inactivity{:else}Locked · credentials remain encrypted{/if}</p>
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
    {:else if !unlocked}
      <form class="vault-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
        <label for="vault-unlock-password">Master password
          <input id="vault-unlock-password" type="password" bind:value={unlockPassword} autocomplete="current-password" required />
        </label>
        <button class="primary" type="submit">Unlock vault</button>
      </form>
      <div class="vault-recovery">
        <h3>Recover with your recovery key</h3>
        <label for="vault-recovery-key">Recovery key
          <input id="vault-recovery-key" type="password" bind:value={recoveryKey} autocomplete="off" />
        </label>
        <button class="secondary" type="button" disabled={!recoveryKey.trim()} onclick={recover}>Recover vault</button>
      </div>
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

  {#if unlocked}
    <section class="panel vault-panel">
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

      {#if credentials.length}
        <div class="vault-credential-list">
          {#each credentials as credential (credential.id)}
            <article class="vault-credential">
              <div>
                <strong>{credential.accountName}</strong>
                <p>{credential.platformName} · updated {new Date(credential.updatedAt).toLocaleString()}</p>
                {#if revealedUsernames[credential.id]}<p>Username: {revealedUsernames[credential.id]}</p>{/if}
                <code>{#if revealedPasswords[credential.id]}{revealedPasswords[credential.id]}{:else}••••••••••••{/if}</code>
              </div>
              <div class="vault-credential-actions">
                <button class="secondary" type="button" disabled={!recentAuth} onclick={() => revealCredential(credential)}>{revealedPasswords[credential.id] ? 'Reveal again' : 'Reveal'}</button>
                <button class="secondary" type="button" disabled={!recentAuth} onclick={() => revealCredential(credential, true)}>Copy</button>
                <button class="quiet-button" type="button" disabled={!recentAuth} onclick={() => removeCredential(credential)}>Delete</button>
              </div>
            </article>
          {/each}
        </div>
      {:else}
        <div class="empty-state"><h3>No credentials saved</h3><p>Choose a saved account above to encrypt its password.</p></div>
      {/if}
    </section>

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
    </section>
  {/if}

  <p class="fine-print vault-security-note">The vault auto-locks after inactivity and when you log out. Clipboard clearing is best-effort because browser permissions vary. Use full-disk encryption; this vault does not encrypt the rest of the SQLite workspace.</p>
</main>
