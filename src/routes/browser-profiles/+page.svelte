<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';

  export let data: PageData;
  let profiles = data.profiles;
  let busyId = '';
  let notice = '';
  let errorMessage = '';
  let profileSearch = '';
  let profilePlatformFilter = 'all';
  let pendingDeleteProfile: PageData['profiles'][number] | null = null;
  let deleteDialogOpen = false;
  $: filteredProfiles = profiles.filter((profile) => {
    const query = profileSearch.trim().toLowerCase();
    const matchesQuery = !query || [profile.accountName, profile.platformName, profile.driver].join(' ').toLowerCase().includes(query);
    return matchesQuery && (profilePlatformFilter === 'all' || profile.platformName.toLowerCase() === profilePlatformFilter);
  });
  $: profilePlatforms = [...new Set(profiles.map((profile) => profile.platformName.toLowerCase()))];
  $: totalStorageBytes = profiles.reduce((total, profile) => total + profile.snapshotBytes, 0);

  function formatLastUsed(value: string | null): string {
    if (!value) return 'Not used yet';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Date unavailable' : date.toLocaleString();
  }

  function clearProfileFilters(): void {
    profileSearch = '';
    profilePlatformFilter = 'all';
  }

  async function disconnectProfile(accountId: string) {
    if (busyId) return;
    busyId = accountId;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/browser-profiles/' + encodeURIComponent(accountId), { method: 'POST' });
      const result = await response.json() as { error?: string; disconnected?: boolean };
      if (!response.ok) throw new Error(result.error ?? 'Profile could not be disconnected.');
      notice = result.disconnected
        ? 'Browser disconnected and its current session saved in encrypted storage.'
        : 'No active browser session was using this profile.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Profile could not be disconnected.';
    } finally { busyId = ''; }
  }

  function removeProfile(accountId: string) {
    pendingDeleteProfile = profiles.find((profile) => profile.accountId === accountId) ?? null;
    deleteDialogOpen = pendingDeleteProfile !== null;
  }

  async function confirmRemoveProfile() {
    const profile = pendingDeleteProfile;
    if (!profile || !data.vaultUnlocked || busyId) return;
    deleteDialogOpen = false;
    busyId = profile.accountId;
    errorMessage = '';
    try {
      const response = await fetch('/api/browser-profiles/' + encodeURIComponent(profile.accountId), { method: 'DELETE' });
      const result = await response.json() as { error?: string; deleted?: boolean };
      if (!response.ok) throw new Error(result.error ?? 'Profile deletion failed. Unlock and re-authenticate the vault.');
      profiles = profiles.filter((item) => item.accountId !== profile.accountId);
      notice = 'The encrypted profile was deleted. The external website account was not changed.';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Profile deletion failed.';
    } finally {
      busyId = '';
      pendingDeleteProfile = null;
    }
  }
</script>

<svelte:head>
  <title>Browser profiles · Maxer</title>
  <meta name="description" content="Manage encrypted, isolated browser sessions for destination accounts." />
</svelte:head>

<main class="content standalone browser-profiles-page">
  <PageHeader
    eyebrow="LOCAL BROWSER DATA"
    title="Browser profiles"
    description="Each destination account uses an isolated browser profile. Saved browser state is encrypted with your local vault key."
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="/accounts">Manage accounts</a>
    <a  class="quiet-button" href="/vault">Open credential vault</a>
    </svelte:fragment>
  </PageHeader>

  <section class="profile-overview" aria-label="Browser profile overview">
    <article><span>Saved profiles</span><strong>{profiles.length}</strong><small>Isolated destination sessions</small></article>
    <article><span>Platforms</span><strong>{profilePlatforms.length}</strong><small>Represented in this workspace</small></article>
    <article><span>Encrypted storage</span><strong>{(totalStorageBytes / 1024 / 1024).toFixed(1)} MiB</strong><small>Current saved browser state</small></article>
  </section>

  {#if !data.vaultUnlocked}
    <aside class="profile-vault-notice" role="status">
      <Icon name="lock" size={20} />
      <div><strong>Credential vault is locked</strong><p>Unlock the vault before opening a persistent browser profile or deleting encrypted browser state.</p></div>
      <a class="primary" href="/vault">Unlock vault</a>
    </aside>
  {/if}
  {#if notice}<p class="notice profile-feedback" role="status"><Icon name="check_circle" size={17} />{notice}</p>{/if}
  {#if errorMessage}<p class="error profile-feedback" role="alert"><Icon name="error" size={17} />{errorMessage}</p>{/if}

  <section class="profile-library" aria-labelledby="profile-library-heading">
    <header class="profile-library-heading">
      <div><p class="eyebrow">SAVED SESSION DATA</p><h2 id="profile-library-heading">Your profiles</h2><p>Disconnecting saves the current browser state. Deleting removes only the encrypted Maxer profile, not the external website account.</p></div>
      <Badge>{filteredProfiles.length} of {profiles.length}</Badge>
    </header>

    {#if profiles.length > 3}
      <DisclosureSection id="browser-profile-filters" title="Search and filter" summary="Find a saved account profile" tier="more">
        <div class="profile-filters">
          <label for="profile-search">Search profiles<input id="profile-search" type="search" bind:value={profileSearch} placeholder="Account, platform, or browser…" /></label>
          <label for="profile-platform-filter">Platform
            <select id="profile-platform-filter" bind:value={profilePlatformFilter}>
              <option value="all">All platforms</option>
              {#each profilePlatforms as platform}<option value={platform}>{platform}</option>{/each}
            </select>
          </label>
          {#if profileSearch || profilePlatformFilter !== 'all'}<button class="quiet-button" type="button" onclick={clearProfileFilters}>Clear filters</button>{/if}
        </div>
      </DisclosureSection>
    {/if}

    {#if filteredProfiles.length}
      <div class="profile-card-grid">
        {#each filteredProfiles as profile (profile.accountId)}
          <article class="profile-card">
            <div class="profile-card-heading">
              <span class="profile-platform-icon"><Icon name="language" size={20} /></span>
              <div><h3>{profile.accountName}</h3><p>{profile.platformName} · {profile.driver}</p></div>
              <Badge tone={data.vaultUnlocked ? 'success' : 'warning'}>{data.vaultUnlocked ? 'Vault ready' : 'Vault locked'}</Badge>
            </div>
            <div class="profile-metadata">
              <span><Icon name="database" size={15} />{(profile.snapshotBytes / 1024 / 1024).toFixed(2)} MiB encrypted</span>
              <span><Icon name="schedule" size={15} />Last used {formatLastUsed(profile.lastUsedAt)}</span>
            </div>
            <DisclosureSection id={'browser-profile-actions-' + profile.accountId} title="Profile actions" summary="Disconnect or permanently delete saved browser state" tier="advanced" description="Disconnecting saves the current browser session. Deleting permanently removes the encrypted browser profile and does not change the external website account.">
              <div class="profile-card-actions">
                <button class="secondary" type="button" disabled={busyId === profile.accountId} onclick={() => disconnectProfile(profile.accountId)}>
                  <Icon name="save" size={16} />{busyId === profile.accountId ? 'Working…' : 'Disconnect and save'}
                </button>
                {#if data.vaultUnlocked}
                  <button class="quiet-button profile-delete-action" type="button" disabled={Boolean(busyId)} onclick={() => removeProfile(profile.accountId)}>
                    <Icon name="delete" size={16} />Delete encrypted profile
                  </button>
                {:else}
                  <span class="profile-delete-locked"><Icon name="lock" size={15} />Unlock the vault to delete</span>
                {/if}
              </div>
            </DisclosureSection>
          </article>
        {/each}
      </div>
    {:else}
      <div class="profile-empty">
        <span><Icon name={profiles.length ? 'search_off' : 'web'} size={24} /></span>
        <h3>{profiles.length ? 'No profiles match these filters' : 'No persistent profiles yet'}</h3>
        <p>{profiles.length ? 'Try a different account or platform, or clear the filters.' : 'Maxer creates a profile when you first open a supported assisted browser with a destination account selected and the vault unlocked.'}</p>
        {#if profiles.length}
          <button class="secondary" type="button" onclick={clearProfileFilters}>Clear filters</button>
        {:else}
          <a class="secondary" href="/accounts">Review destination accounts</a>
        {/if}
      </div>
    {/if}
  </section>

  <Dialog bind:open={deleteDialogOpen} title="Delete encrypted browser profile?" description="This permanently removes the saved browser state from Maxer. It does not delete or change the external website account.">
    {#if pendingDeleteProfile}
      <p>Delete the encrypted profile for <strong>{pendingDeleteProfile.accountName}</strong> on {pendingDeleteProfile.platformName}?</p>
      <div class="profile-delete-confirm">
        <button class="danger-button" type="button" onclick={confirmRemoveProfile} disabled={Boolean(busyId) || !data.vaultUnlocked}>Delete profile</button>
        <button class="secondary" type="button" onclick={() => { deleteDialogOpen = false; pendingDeleteProfile = null; }}>Cancel</button>
      </div>
    {/if}
  </Dialog>
</main>

<style>
  .browser-profiles-page :global(.ui-page-header) { margin-bottom: 20px; }
  .browser-profiles-page :global(.ui-page-description) { max-width: 730px; }
  .profile-overview { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 11px; margin-bottom: 18px; }
  .profile-overview article { display: grid; gap: 5px; min-width: 0; padding: 15px 16px; border: 1px solid var(--mx-border); border-radius: 15px; background: var(--mx-surface); box-shadow: var(--mx-shadow-soft); }
  .profile-overview span { color: var(--mx-muted); font-size: 10px; font-weight: 750; }
  .profile-overview strong { color: var(--mx-text); font-size: 23px; font-weight: 820; letter-spacing: -.05em; }
  .profile-overview small { color: var(--mx-muted); font-size: 10px; }
  .profile-vault-notice { display: grid; grid-template-columns: 32px minmax(0,1fr) auto; align-items: center; gap: 11px; margin-bottom: 22px; padding: 13px 15px; border: 1px solid color-mix(in srgb,var(--mx-warning) 34%,var(--mx-border)); border-radius: 14px; background: var(--mx-warning-soft); }
  .profile-vault-notice > svg,.profile-vault-notice :global(.material-symbols-outlined) { color: var(--mx-warning); }
  .profile-vault-notice strong { color: var(--mx-text); font-size: 12px; }
  .profile-vault-notice p { margin: 3px 0 0; color: var(--mx-muted); font-size: 11px; }
  .profile-vault-notice a { padding: 8px 12px; text-align: center; text-decoration: none; }
  .profile-feedback { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; }
  .profile-library { margin-top: 24px; }
  .profile-library-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 15px; margin-bottom: 15px; }
  .profile-library-heading .eyebrow { margin-bottom: 4px; }
  .profile-library-heading h2 { margin: 0; font-size: 21px; }
  .profile-library-heading p:not(.eyebrow) { margin: 5px 0 0; color: var(--mx-muted); font-size: 11px; line-height: 1.5; }
  .profile-library-heading :global(.ui-badge) { margin-top: 3px; }
  .profile-filters { display: grid; grid-template-columns: minmax(220px,1.5fr) minmax(180px,1fr) auto; align-items: end; gap: 12px; padding: 15px; border: 1px solid var(--mx-border); border-radius: 14px; background: var(--mx-surface-muted); }
  .profile-filters label { margin: 0; font-size: 11px; }
  .profile-card-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(100%,340px),1fr)); gap: 13px; margin-top: 13px; }
  .profile-card { display: grid; align-content: start; gap: 13px; min-width: 0; padding: 17px; border: 1px solid var(--mx-border); border-radius: 16px; background: var(--mx-surface); color: var(--mx-text); box-shadow: var(--mx-shadow-soft); }
  .profile-card-heading { display: grid; grid-template-columns: 40px minmax(0,1fr) auto; align-items: center; gap: 10px; }
  .profile-platform-icon { display: grid; width: 38px; height: 38px; place-items: center; border-radius: 11px; background: var(--mx-accent-soft); color: var(--mx-accent); }
  .profile-card-heading h3 { margin: 0; font-size: 13px; overflow-wrap: anywhere; }
  .profile-card-heading p { margin: 3px 0 0; color: var(--mx-muted); font-size: 10px; }
  .profile-metadata { display: flex; flex-wrap: wrap; gap: 8px 15px; padding: 11px 0; border-block: 1px solid var(--mx-border); }
  .profile-metadata span { display: inline-flex; align-items: center; gap: 5px; color: var(--mx-muted); font-size: 10px; }
  .profile-metadata :global(.material-symbols-outlined) { color: var(--mx-accent); font-size: 16px; }
  .profile-card-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .profile-card-actions button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; }
  .profile-delete-action { color: var(--mx-danger); }
  .profile-delete-locked { display: inline-flex; align-items: center; gap: 5px; color: var(--mx-muted); font-size: 10px; }
  .profile-empty { display: grid; justify-items: center; gap: 8px; margin-top: 13px; padding: 34px 20px; border: 1px dashed var(--mx-border); border-radius: 16px; background: var(--mx-surface-muted); text-align: center; }
  .profile-empty > span { display: grid; width: 46px; height: 46px; place-items: center; border-radius: 14px; background: var(--mx-accent-soft); color: var(--mx-accent); }
  .profile-empty h3 { margin: 4px 0 0; font-size: 15px; }
  .profile-empty p { max-width: 510px; margin: 0 0 5px; color: var(--mx-muted); font-size: 11px; line-height: 1.55; }
  .profile-empty a { padding: 8px 12px; text-decoration: none; }
  .profile-delete-confirm { display: flex; flex-wrap: wrap; gap: 8px; }
  @media (max-width: 700px) {
    .profile-overview { grid-template-columns: 1fr; }
    .profile-vault-notice { grid-template-columns: 28px minmax(0,1fr); }
    .profile-vault-notice a { grid-column: 2; justify-self: start; }
    .profile-card-heading { grid-template-columns: 38px minmax(0,1fr); }
    .profile-card-heading :global(.ui-badge) { grid-column: 2; justify-self: start; }
    .profile-filters { grid-template-columns: 1fr; }
  }
  @media (prefers-reduced-motion: reduce) { .profile-card { transition: none; } }
</style>
