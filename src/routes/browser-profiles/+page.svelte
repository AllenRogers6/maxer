<script lang="ts">
  import DisclosureSection from '#lib/components/ui/DisclosureSection.svelte';
  import type { PageData } from './$types.js';
  import Dialog from '#lib/components/ui/Dialog.svelte';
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


  async function disconnectProfile(accountId: string) {
    busyId = accountId;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/browser-profiles/' + accountId, { method: 'POST' });
      const result = await response.json() as { error?: string; disconnected?: boolean };
      if (!response.ok) throw new Error(result.error ?? 'Profile could not be disconnected.');
      notice = result.disconnected ? 'Browser disconnected and its current session saved in encrypted storage.' : 'No active browser session was using this profile.';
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
    if (!profile) return;
    deleteDialogOpen = false;
    busyId = profile.accountId;
    errorMessage = '';
    try {
      const response = await fetch('/api/browser-profiles/' + profile.accountId, { method: 'DELETE' });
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

<svelte:head><title>Browser profiles · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/accounts">← Account manager</a>
  <p class="eyebrow">LOCAL BROWSER DATA</p>
  <h1>Persistent browser profiles</h1>
  <p class="muted">Each destination account gets an isolated browser profile. Saved browser state is encrypted with the local vault key. Unlock the vault before opening a profile; re-authenticate before deleting one.</p>
  {#if !data.vaultUnlocked}<p class="notice">Vault locked. Unlock it on the <a href="/vault">vault page</a> to use persistent profiles.</p>{/if}
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  <DisclosureSection id="browser-profile-filters" title="More options" summary="Search and filter saved browser profiles" tier="more">
<section class="panel profile-filters">
    <label for="profile-search">Find a profile<input id="profile-search" bind:value={profileSearch} placeholder="Search account or platform…" /></label>
    <label for="profile-platform-filter">Platform
      <select id="profile-platform-filter" bind:value={profilePlatformFilter}>
        <option value="all">All platforms</option>
        {#each profilePlatforms as platform}<option value={platform}>{platform}</option>{/each}
      </select>
    </label>
    <span class="fine-print">{filteredProfiles.length} of {profiles.length} profiles</span>
  </section>
</DisclosureSection>
  {#if filteredProfiles.length}
    <div class="profile-card-grid">
      {#each filteredProfiles as profile (profile.accountId)}
        <article class="job-card">
          <h3>{profile.accountName}</h3>
          <p>{profile.platformName} · {profile.driver}</p>
          <p class="fine-print">{(profile.snapshotBytes / 1024 / 1024).toFixed(2)} MiB encrypted profile · Last used {profile.lastUsedAt ? new Date(profile.lastUsedAt).toLocaleString() : 'not yet used'}</p>
          <DisclosureSection id={'browser-profile-actions-' + profile.accountId} title="Advanced" summary="Disconnect or delete this saved browser profile" tier="advanced" description="Deleting a profile permanently removes its encrypted browser state. It does not delete the external website account.">
            <div class="account-card-actions">
            <button class="secondary" type="button" disabled={busyId === profile.accountId} onclick={() => disconnectProfile(profile.accountId)}>Disconnect and save</button>
            <button class="quiet-button" type="button" disabled={busyId === profile.accountId} onclick={() => removeProfile(profile.accountId)}>{busyId === profile.accountId ? 'Deleting…' : 'Delete profile'}</button>
          </div>
          </DisclosureSection>
        </article>
      {/each}
    </div>
  {:else}
    <div class="empty-state"><h2>{profiles.length ? 'No profiles match' : 'No persistent profiles'}</h2><p>{profiles.length ? 'Try a different account name or platform.' : 'Profiles are created automatically the first time you open a supported assisted browser with a saved destination account and an unlocked vault.'}</p></div>
  {/if}
</main>
