<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  export let data: PageData;
  type Profile = PageData['profiles'][number];

  let profiles: Profile[] = data.profiles;
  let profileName = '';
  let profileDescription = '';
  let editingProfileId = '';
  let saving = false;
  let busyProfileId = '';
  let syncPassphrase = '';
  let syncBusy = false;
  let notice = '';
  let errorMessage = '';
  let pendingDelete: Profile | null = null;
  let deleteDialogOpen = false;

  async function refreshProfiles() {
    await invalidateAll();
    profiles = data.profiles;
  }

  function editProfileDetails(profile: Profile) {
    editingProfileId = profile.id;
    profileName = profile.name;
    profileDescription = profile.description;
    notice = '';
    errorMessage = '';
  }

  function cancelProfileDetails() {
    editingProfileId = '';
    profileName = '';
    profileDescription = '';
  }

  async function saveProfile(event: SubmitEvent) {
    event.preventDefault();
    if (saving) return;
    saving = true;
    notice = '';
    errorMessage = '';
    const editing = Boolean(editingProfileId);
    try {
      const response = await fetch(
        editing ? '/api/workspace-profiles/' + encodeURIComponent(editingProfileId) : '/api/workspace-profiles',
        {
          method: editing ? 'PATCH' : 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: profileName, description: profileDescription })
        }
      );
      const result = await response.json() as { profile?: Profile; error?: string };
      if (!response.ok || !result.profile) throw new Error(result.error ?? 'The profile could not be saved.');
      const savedName = result.profile.name;
      cancelProfileDetails();
      notice = editing
        ? 'Updated the name and description for "' + savedName + '". Saved preferences were not changed.'
        : 'Personalization profile saved from your current search and recommendation settings.';
      await refreshProfiles();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The profile could not be saved.';
    } finally {
      saving = false;
    }
  }

  async function updateProfile(profile: Profile) {
    if (busyProfileId) return;
    busyProfileId = profile.id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/workspace-profiles/' + encodeURIComponent(profile.id), {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: profile.name, description: profile.description })
      });
      const result = await response.json() as { profile?: Profile; error?: string };
      if (!response.ok || !result.profile) throw new Error(result.error ?? 'The profile could not be updated.');
      notice = 'Saved the current search and recommendation settings to "' + profile.name + '".';
      await refreshProfiles();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The profile could not be updated.';
    } finally {
      busyProfileId = '';
    }
  }

  async function applyProfile(profile: Profile) {
    if (busyProfileId) return;
    busyProfileId = profile.id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/workspace-profiles/' + encodeURIComponent(profile.id) + '/apply', {
        method: 'POST'
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'The profile could not be applied.');
      notice = 'Applied "' + profile.name + '". Your active search and recommendation preferences have been updated.';
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The profile could not be applied.';
    } finally {
      busyProfileId = '';
    }
  }

  async function deleteProfile() {
    const profile = pendingDelete;
    if (!profile || busyProfileId) return;
    busyProfileId = profile.id;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/workspace-profiles/' + encodeURIComponent(profile.id), {
        method: 'DELETE'
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'The profile could not be deleted.');
      notice = 'Deleted "' + profile.name + '".';
      deleteDialogOpen = false;
      pendingDelete = null;
      if (editingProfileId === profile.id) cancelProfileDetails();
      await refreshProfiles();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The profile could not be deleted.';
    } finally {
      busyProfileId = '';
    }
  }

  async function exportSyncBundle() {
    if (syncBusy || syncPassphrase.trim().length < 12) return;
    syncBusy = true;
    notice = '';
    errorMessage = '';
    try {
      const response = await fetch('/api/workspace-sync/export', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ passphrase: syncPassphrase })
      });
      const result = await response.json() as { bundle?: unknown; error?: string };
      if (!response.ok || !result.bundle) throw new Error(result.error ?? 'The sync bundle could not be created.');
      const serializedBundle = JSON.stringify(result.bundle);
      if (!serializedBundle) throw new Error('The encrypted sync bundle could not be serialized.');
      const blob = new Blob([serializedBundle], { type: 'application/vnd.maxer.encrypted-sync+json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'maxer-personalization-sync.maxer-sync';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notice = 'Encrypted personalization sync file created. Store or transfer the file using your preferred file-sync service.';
      syncPassphrase = '';
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The sync bundle could not be created.';
    } finally {
      syncBusy = false;
    }
  }

  async function importSyncBundle(event: Event) {
    const input = event.currentTarget;
    if (!(input instanceof HTMLInputElement)) return;
    const file = input.files?.[0];
    if (!file) return;
    if (syncBusy || syncPassphrase.trim().length < 12) {
      errorMessage = 'Enter the sync passphrase before selecting an encrypted sync file.';
      input.value = '';
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      errorMessage = 'The selected sync file exceeds the 8 MB limit.';
      input.value = '';
      return;
    }
    syncBusy = true;
    notice = '';
    errorMessage = '';
    try {
      let bundle: unknown;
      try {
        bundle = JSON.parse(await file.text()) as unknown;
      } catch {
        throw new Error('The selected file is not valid Maxer sync data.');
      }
      const response = await fetch('/api/workspace-sync/import', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ passphrase: syncPassphrase, bundle })
      });
      const result = await response.json() as {
        created?: number; updated?: number; deleted?: number; ignored?: number;
        alreadyImported?: boolean; error?: string;
      };
      if (!response.ok) throw new Error(result.error ?? 'The sync bundle could not be imported.');
      notice = result.alreadyImported
        ? 'This sync bundle has already been imported; no duplicate profiles were created.'
        : 'Sync complete: ' + (result.created ?? 0) + ' created, ' + (result.updated ?? 0) + ' updated, ' + (result.deleted ?? 0) + ' deleted, and ' + (result.ignored ?? 0) + ' unchanged or stale.';
      syncPassphrase = '';
      await refreshProfiles();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The sync bundle could not be imported.';
    } finally {
      syncBusy = false;
      input.value = '';
    }
  }
</script>

<svelte:head>
  <title>Personalization · Maxer</title>
  <meta name="description" content="Save distinct search and recommendation profiles, then transfer them between Maxer workspaces using encrypted sync files." />
</svelte:head>

<main class="content standalone personalization-page">
  <PageHeader title="Personalization" description="Save different job-search strategies, recommendation priorities, and market-data preferences as profiles. Switch between them without rebuilding your settings each time.">
    <svelte:fragment slot="actions">
      <a class="secondary" href="/preferences">Settings</a>
      <a class="quiet-button" href="/">Back to jobs</a>
    </svelte:fragment>
  </PageHeader>

  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="panel profile-create" aria-labelledby="profile-create-title">
    <div class="section-heading">
      <div>
        <h2 id="profile-create-title">{editingProfileId ? "Edit profile details" : "Save current preferences as a profile"}</h2>
        <p>{editingProfileId ? "Change the profile label without replacing its saved search or recommendation settings." : "A profile captures job filters, location and pay preferences, match scoring, recommendation behavior, and market-data provider/scope settings. It does not change your account, security, or automation permissions."}</p>
      </div>
      <span class="profile-count">{profiles.length} / 30</span>
    </div>
    <form onsubmit={saveProfile}>
      <div class="form-grid">
        <label class="field"><span>Profile name</span><input bind:value={profileName} maxlength="80" required placeholder="e.g. Local entry-level roles" /></label>
        <label class="field"><span>Description</span><input bind:value={profileDescription} maxlength="300" placeholder="What is this search strategy for?" /></label>
      </div>
      <div class="profile-form-actions"><button class="primary" type="submit" disabled={saving || (!editingProfileId && profiles.length >= 30)}>{saving ? "Saving…" : editingProfileId ? "Save profile details" : "Save current profile"}</button>{#if editingProfileId}<button class="secondary" type="button" onclick={cancelProfileDetails} disabled={saving}>Cancel</button>{/if}</div>
    </form>
  </section>

  <section class="profile-list-section" aria-labelledby="profile-list-title">
    <div class="section-heading">
      <div><h2 id="profile-list-title">Saved profiles</h2><p>Applying a profile replaces the active search and recommendation preferences with its saved values.</p></div>
    </div>
    {#if profiles.length}
      <div class="profile-grid">
        {#each profiles as profile (profile.id)}
          <article class="panel profile-card">
            <div class="profile-card-heading">
              <div><h3>{profile.name}</h3><p>{profile.description || 'Saved search and recommendation strategy'}</p></div>
              <span class="profile-updated">Updated {new Date(profile.updatedAt).toLocaleDateString()}</span>
            </div>
            <div class="profile-actions">
              <button class="primary" type="button" onclick={() => applyProfile(profile)} disabled={Boolean(busyProfileId)}>{busyProfileId === profile.id ? 'Working…' : 'Apply profile'}</button>
              <button class="secondary" type="button" onclick={() => editProfileDetails(profile)} disabled={Boolean(busyProfileId)}>Edit details</button>
              <button class="secondary" type="button" onclick={() => updateProfile(profile)} disabled={Boolean(busyProfileId)}>Update from current</button>
              <button class="quiet-button danger" type="button" onclick={() => { pendingDelete = profile; deleteDialogOpen = true; }} disabled={Boolean(busyProfileId)}>Delete</button>
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <div class="panel empty-state"><strong>No personalization profiles yet.</strong><p>Save your current settings above to create a reusable search strategy.</p></div>
    {/if}
  </section>

  <section class="panel sync-panel" aria-labelledby="sync-title">
    <div class="section-heading">
      <div>
        <h2 id="sync-title">Optional encrypted profile sync</h2>
        <p>Create a passphrase-encrypted file for a folder synced by Syncthing, Nextcloud, OneDrive, or another file service. Maxer does not run a hosted sync service. Export/import sends the passphrase and encrypted bundle to the local Maxer process for encryption and decryption; the external file-sync provider receives only the encrypted file.</p>
      </div>
    </div>
    <label class="field sync-passphrase"><span>Sync passphrase · use the same passphrase on each device</span><input type="password" bind:value={syncPassphrase} minlength="12" maxlength="1024" autocomplete="new-password" placeholder="At least 12 characters" /></label>
    <div class="sync-actions">
      <button class="secondary" type="button" onclick={exportSyncBundle} disabled={syncBusy || syncPassphrase.trim().length < 12}>{syncBusy ? 'Working…' : 'Export encrypted sync file'}</button>
      <label class="secondary file-picker">Import encrypted sync file<input type="file" accept=".maxer-sync,application/vnd.maxer.encrypted-sync+json,application/json" onchange={importSyncBundle} disabled={syncBusy || syncPassphrase.trim().length < 12} /></label>
    </div>
    <p class="fine-print">This sync file includes saved personalization profiles only. Newer profile revisions update the same profile across devices, and deletion records prevent stale snapshots from restoring removed profiles. It excludes job and application records, resumes, contacts, browser sessions, Vault data, API keys, passwords, and account credentials. The passphrase is used transiently by the local Maxer process and is not saved as a workspace setting. Use a long, unique passphrase and keep it separately; a lost passphrase cannot be recovered.</p>
  </section>

  <Dialog bind:open={deleteDialogOpen} title="Delete personalization profile?" description="This removes the saved profile only. Your currently active search preferences will remain unchanged.">
    {#if pendingDelete}
      <p>Delete <strong>{pendingDelete.name}</strong>?</p>
      <div class="profile-dialog-actions">
        <button class="danger-button" type="button" onclick={deleteProfile} disabled={Boolean(busyProfileId)}>Delete profile</button>
        <button class="secondary" type="button" onclick={() => { deleteDialogOpen = false; pendingDelete = null; }} disabled={Boolean(busyProfileId)}>Cancel</button>
      </div>
    {/if}
  </Dialog>
</main>

<style>
  .personalization-page{display:grid;gap:1.1rem}
  .panel{border:1px solid var(--mx-border);border-radius:var(--mx-radius-card);background:var(--mx-surface);padding:1.1rem}
  .section-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:1rem;margin-bottom:1rem}
  .section-heading h2{margin:0;font-size:1.08rem}
  .section-heading p{margin:.35rem 0 0;color:var(--mx-muted);max-width:75ch}
  .profile-count,.profile-updated,.fine-print{color:var(--mx-muted);font-size:.82rem}
  .profile-create form{display:grid;gap:.8rem}
  .profile-form-actions{display:flex;flex-wrap:wrap;gap:.5rem;align-items:center}
  .form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.8rem}
  .field{display:grid;gap:.35rem}
  .field>span{color:var(--mx-muted);font-size:.84rem}
  .field input{width:100%;min-width:0}
  .profile-list-section{display:grid;gap:.8rem}
  .profile-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:.8rem}
  .profile-card{display:grid;align-content:space-between;gap:1.1rem}
  .profile-card-heading{display:grid;gap:.55rem}
  .profile-card h3{margin:0;font-size:1rem}
  .profile-card p{margin:.35rem 0 0;color:var(--mx-muted)}
  .profile-updated{font-size:.76rem}
  .profile-actions,.sync-actions,.profile-dialog-actions{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem}
  .sync-panel{display:grid;gap:.8rem}
  .sync-passphrase{max-width:560px}
  .file-picker{display:inline-flex;position:relative;align-items:center;justify-content:center;min-height:44px;padding:.65rem .9rem;cursor:pointer}
  .file-picker input{position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer}
  .fine-print{margin:0;max-width:100ch;line-height:1.55}
  .empty-state{padding:1.2rem}
  .empty-state p{margin:.4rem 0 0;color:var(--mx-muted)}
  @media(max-width:680px){.form-grid{grid-template-columns:1fr}.section-heading{align-items:flex-start;flex-wrap:wrap}.sync-actions>*,.profile-actions>*{flex:1 1 auto}}
</style>
