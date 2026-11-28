<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';
  import PageHeader from '#lib/components/ui/PageHeader.svelte';
  import Badge from '#lib/components/ui/Badge.svelte';
  import Icon from '#lib/components/ui/Icon.svelte';
  import Dialog from '#lib/components/ui/Dialog.svelte';

  export let data: PageData;

  const permissionOptions = [
    { id: 'jobs:read', label: 'Read saved jobs and applications', detail: 'Show recent Maxer jobs and application activity in the extension.' },
    { id: 'jobs:write', label: 'Save jobs to Maxer', detail: 'Import the active job page or a batch of jobs from a career listing.' },
    { id: 'profile:read', label: 'Read confirmed profile for autofill', detail: 'Use confirmed contact, education, skills, and work-history fields to fill blank form fields.' },
    { id: 'tailoring:write', label: 'Create tailored resume drafts', detail: 'Generate a Maxer tailored resume draft for the current job.' },
    { id: 'applications:write', label: 'Record jobs as applied', detail: 'Create or update a Maxer application and mark the job as applied. This does not submit an application.' }
  ] as const;

  type Permission = typeof permissionOptions[number]['id'];
  let name = 'Maxer browser extension';
  let permissions: Permission[] = ['jobs:read', 'jobs:write'];
  let busy = false;
  let errorMessage = '';
  let notice = '';
  let newToken = '';
  let createdName = '';
  let pendingRevokeId = '';
  let revokeDialogOpen = false;
  $: activeConnectionCount = data.connections.filter((connection) => !connection.revokedAt).length;
  $: revokedConnectionCount = data.connections.length - activeConnectionCount;
  $: activePermissions = new Set(data.connections.filter((connection) => !connection.revokedAt).flatMap((connection) => connection.permissions)).size;

  function togglePermission(permission: Permission, checked: boolean) {
    permissions = checked
      ? [...permissions, permission]
      : permissions.filter((item) => item !== permission);
  }

  async function createConnection(event: SubmitEvent) {
    event.preventDefault();
    busy = true;
    errorMessage = '';
    notice = '';
    newToken = '';
    try {
      const response = await fetch('/api/extension/connections', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name, permissions })
      });
      const result = await response.json() as { token?: string; connection?: { name: string }; error?: string };
      if (!response.ok || !result.token || !result.connection) throw new Error(result.error ?? 'The extension connection could not be created.');
      newToken = result.token;
      createdName = result.connection.name;
      notice = 'Connection created. Copy the token into the browser extension now; it will not be shown again.';
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The extension connection could not be created.';
    } finally {
      busy = false;
    }
  }

  function revokeConnection(id: string) {
    pendingRevokeId = id;
    revokeDialogOpen = true;
  }

  async function confirmRevokeConnection() {
    if (!pendingRevokeId || busy) return;
    const id = pendingRevokeId;
    revokeDialogOpen = false;
    busy = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/extension/connections/' + encodeURIComponent(id), { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'The connection could not be revoked.');
      if (newToken) newToken = '';
      notice = 'Extension connection revoked.';
      pendingRevokeId = '';
      await invalidateAll();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'The connection could not be revoked.';
    } finally {
      busy = false;
    }
  }

  async function copyToken() {
    try {
      await navigator.clipboard.writeText(newToken);
      notice = 'Connection token copied.';
    } catch {
      errorMessage = 'Clipboard access was blocked. Select and copy the token manually.';
    }
  }
</script>

<svelte:head>
  <title>Browser extension connections | Maxer</title>
  <meta name="description" content="Connect the Maxer browser extension with scoped and revocable access to your jobs, profile, and applications." />
</svelte:head>

<main class="content standalone extension-connections">
  <PageHeader
    eyebrow="INTEGRATIONS"
    title="Browser extension"
    description="Connect the Maxer extension to your local workspace with individually scoped and revocable access."
  >
    <svelte:fragment slot="actions">

    <a  class="secondary" href="/preferences">Settings</a>
    <a  class="quiet-button" href="/applications">Applications</a>
    </svelte:fragment>
  </PageHeader>

  <section class="extension-summary" aria-label="Extension connection overview">
    <article><span>Active connections</span><strong>{activeConnectionCount}</strong><small>Currently authorized</small></article>
    <article><span>Revoked connections</span><strong>{revokedConnectionCount}</strong><small>Access removed</small></article>
    <article><span>Permission types</span><strong>{activePermissions}</strong><small>Used by active connections</small></article>
  </section>

  <nav class="extension-section-nav" aria-label="Browser extension sections">
    <a href="#connection-create"><Icon name="add_link" size={15} />Create connection</a>
    <a href="#connection-list"><Icon name="devices" size={15} />Existing connections</a>
    <a href="#extension-safety"><Icon name="shield_lock" size={15} />Access and safety</a>
  </nav>

  <section class="panel" id="connection-create">
    <div class="section-heading">
      <div><h2>Create a connection</h2><p>Choose exactly which Maxer data and actions the extension can use.</p></div>
    </div>
    <form class="compact-form" onsubmit={createConnection}>
      <label for="extension-name">Connection name</label>
      <input id="extension-name" bind:value={name} maxlength="80" required />
      <fieldset>
        <legend>Permissions</legend>
        {#each permissionOptions as option}
          <label class="permission-option">
            <input type="checkbox" checked={permissions.includes(option.id)} onchange={(event) => togglePermission(option.id, event.currentTarget.checked)} />
            <span><strong>{option.label}</strong><small>{option.detail}</small></span>
          </label>
        {/each}
      </fieldset>
      <button type="submit" disabled={busy || !name.trim() || permissions.length === 0}>{busy ? 'Creating…' : 'Create extension connection'}</button>
    </form>
    {#if newToken}
      <div class="token-panel">
        <strong>Token for {createdName}</strong>
        <p>Copy this token into the extension popup. Maxer stores only its hash and cannot show it again after you leave this page.</p>
        <textarea readonly rows="3" aria-label="New extension connection token">{newToken}</textarea>
        <button class="secondary" type="button" onclick={copyToken}>Copy token</button>
      </div>
    {/if}
    {#if notice}<p class="notice" role="status">{notice}</p>{/if}
    {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  </section>

  <section class="panel" id="connection-list">
    <div class="section-heading">
      <div><h2>Existing connections</h2><p>Revoke devices or browser profiles that you no longer use.</p></div>
    </div>
    {#if data.connections.length}
      <div class="connection-list">
        {#each data.connections as connection}
          <article class="connection-row">
            <div>
              <strong>{connection.name}</strong>
              <p>{connection.permissions.join(' · ')}</p>
              <small>Created {new Date(connection.createdAt).toLocaleString()}{connection.lastUsedAt ? ' · Last used ' + new Date(connection.lastUsedAt).toLocaleString() : ''}</small>
              {#if connection.revokedAt}<small>Revoked {new Date(connection.revokedAt).toLocaleString()}</small>{/if}
            </div>
            {#if !connection.revokedAt}
              <button class="danger-button" type="button" disabled={busy} onclick={() => revokeConnection(connection.id)}>Revoke</button>
            {:else}
              <span class="muted-status">Revoked</span>
            {/if}
          </article>
        {/each}
      </div>
    {:else}
      <p class="empty-state">No browser extension connections have been created.</p>
    {/if}
  </section>

  <section class="panel safety-panel" id="extension-safety">
    <h2>Access and safety</h2>
    <p>Connection tokens are scoped to this Maxer workspace, stored as hashes, and can be revoked here. The extension only reads a page or fills matching blank fields after you click the corresponding action.</p>
    <p>Autofill does not answer screening questions, enter passwords, attach files, or submit forms. Marking a job as applied updates your Maxer application tracker only; it never submits anything to the employer.</p>
    <p>Resume documents, vault credentials, account passwords, cookies, and application submission controls are not exposed to the extension.</p>
  </section>
  <Dialog bind:open={revokeDialogOpen} title="Revoke extension connection?" description="This immediately removes the selected extension's access to Maxer. The connection token will no longer work.">
    {#if pendingRevokeId}
      <p>Revoke <strong>{data.connections.find((connection) => connection.id === pendingRevokeId)?.name ?? 'this connection'}</strong>? The external browser extension will need a new connection token to reconnect.</p>
    {/if}
    <div class="job-actions">
      <button class="danger-button" type="button" onclick={confirmRevokeConnection} disabled={busy}>Revoke connection</button>
      <button class="secondary" type="button" onclick={() => { revokeDialogOpen = false; pendingRevokeId = ''; }} disabled={busy}>Cancel</button>
    </div>
  </Dialog>
</main>

<style>
  .extension-connections { display: grid; gap: 1rem; }
  .extension-connections :global(.ui-page-header) { margin-bottom: 0; }
  .extension-connections :global(.ui-page-description) { max-width: 740px; }
  .extension-summary { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: .75rem; }
  .extension-summary article { display: grid; gap: .3rem; padding: 1rem; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); color: var(--mx-text); box-shadow: var(--mx-shadow-soft); }
  .extension-summary span { color: var(--mx-muted); font-size: .78rem; font-weight: 700; }
  .extension-summary strong { color: var(--mx-text); font-size: 1.4rem; font-variant-numeric: tabular-nums; }
  .extension-summary small { color: var(--mx-muted); font-size: .72rem; }
  .extension-section-nav { display: flex; flex-wrap: wrap; gap: .45rem; }
  .extension-section-nav a { display: inline-flex; min-height: 36px; align-items: center; gap: 5px; padding: 6px 10px; border: 1px solid var(--mx-border); border-radius: 9px; background: var(--mx-surface); color: var(--mx-muted); font-size: .72rem; font-weight: 700; text-decoration: none; }
  .extension-section-nav a:hover { border-color: var(--mx-accent); background: var(--mx-accent-soft); color: var(--mx-accent-strong); }
  .extension-section-nav a :global(.material-symbols-outlined) { color: var(--mx-accent); font-size: 17px; }
  .extension-connections #connection-create,.extension-connections #connection-list,.extension-connections #extension-safety { scroll-margin-top: 24px; }
  .extension-connections .panel { min-width: 0; padding: 1.25rem; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-card); background: var(--mx-surface); color: var(--mx-text); box-shadow: var(--mx-shadow-soft); }
  .section-heading { margin-bottom: 1rem; }
  .section-heading h2,.safety-panel h2 { margin: 0 0 .3rem; }
  .section-heading p,.safety-panel p { color: var(--mx-muted); margin: .2rem 0; font-size: .84rem; line-height: 1.5; }
  .compact-form { display: grid; gap: .75rem; max-width: 42rem; }
  .extension-connections input:not([type=checkbox]),.extension-connections textarea { box-sizing: border-box; width: 100%; padding: .7rem; border: 1px solid var(--mx-border); border-radius: var(--mx-radius-control); background: var(--mx-surface-muted); color: var(--mx-text); }
  .extension-connections fieldset { border: 1px solid var(--mx-border); border-radius: 10px; padding: .8rem; }
  .extension-connections legend { color: var(--mx-text); font-weight: 650; padding: 0 .3rem; }
  .permission-option { display: flex; align-items: flex-start; gap: .65rem; padding: .55rem 0; color: var(--mx-text); font-weight: 400; }
  .permission-option input { margin-top: .25rem; accent-color: var(--mx-accent); }
  .permission-option span { display: grid; gap: .15rem; }
  .permission-option small,.connection-row small { color: var(--mx-muted); line-height: 1.45; }
  .extension-connections button { display: inline-flex; justify-content: center; align-items: center; gap: 6px; min-height: 38px; border: 1px solid transparent; border-radius: 9px; padding: .6rem .85rem; font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
  .extension-connections button:not(.secondary):not(.danger-button) { background: var(--mx-accent); color: var(--mx-accent-foreground); }
  .extension-connections .secondary { border: 1px solid var(--mx-border); background: var(--mx-surface-muted); color: var(--mx-text); }
  .extension-connections .danger-button { background: var(--mx-danger-soft); color: var(--mx-danger); border: 1px solid color-mix(in srgb,var(--mx-danger) 30%,var(--mx-border)); }
  .extension-connections button:disabled { opacity: .55; cursor: not-allowed; }
  .token-panel { display: grid; gap: .6rem; margin-top: 1rem; padding: 1rem; border: 1px solid var(--mx-warning); border-radius: 10px; background: var(--mx-warning-soft); color: var(--mx-text); }
  .token-panel p { margin: 0; color: var(--mx-muted); font-size: .8rem; line-height: 1.5; }
  .token-panel textarea { font-family: var(--mx-font-mono,monospace); overflow-wrap: anywhere; }
  .connection-list { display: grid; gap: .75rem; }
  .connection-row { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .85rem 0; border-bottom: 1px solid var(--mx-border); }
  .connection-row:last-child { border-bottom: 0; }
  .connection-row strong { color: var(--mx-text); }
  .connection-row p { margin: .3rem 0; color: var(--mx-muted); font-size: .78rem; overflow-wrap: anywhere; }
  .connection-row small { display: block; margin-top: .2rem; }
  .extension-connections .notice { color: var(--mx-success); }
  .extension-connections .error { color: var(--mx-danger); }
  .muted-status,.empty-state { color: var(--mx-muted); }
  .safety-panel { border-color: color-mix(in srgb,var(--mx-info) 25%,var(--mx-border)) !important; background: var(--mx-info-soft) !important; }
  .safety-panel h2 { color: var(--mx-info); }
  @media(max-width:700px) {
    .extension-connections :global(.ui-page-actions) { width: 100%; }
    .extension-connections :global(.ui-page-actions a) { flex: 1; }
    .extension-summary { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .extension-summary article:last-child { grid-column: 1 / -1; }
    .connection-row { align-items: flex-start; flex-direction: column; }
    .connection-row button { width: 100%; }
    .extension-section-nav { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: thin; }
    .extension-section-nav a { flex: 0 0 auto; }
  }
</style>
