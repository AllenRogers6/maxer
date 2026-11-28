<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import type { PageData } from './$types.js';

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

  async function revokeConnection(id: string) {
    if (!confirm('Revoke this browser extension connection? The extension will immediately lose access to Maxer.')) return;
    busy = true;
    errorMessage = '';
    notice = '';
    try {
      const response = await fetch('/api/extension/connections/' + encodeURIComponent(id), { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'The connection could not be revoked.');
      if (newToken) newToken = '';
      notice = 'Extension connection revoked.';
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
  <header class="page-header">
    <div>
      <p class="eyebrow">INTEGRATIONS</p>
      <h1>Browser extension</h1>
      <p>Connect the Maxer extension to your local workspace with individually revocable permissions.</p>
    </div>
    <a class="secondary" href="/preferences">Settings</a>
  </header>

  <section class="panel">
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

  <section class="panel">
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

  <section class="panel safety-panel">
    <h2>Access and safety</h2>
    <p>Connection tokens are scoped to this Maxer workspace, stored as hashes, and can be revoked here. The extension only reads a page or fills matching blank fields after you click the corresponding action.</p>
    <p>Autofill does not answer screening questions, enter passwords, attach files, or submit forms. Marking a job as applied updates your Maxer application tracker only; it never submits anything to the employer.</p>
    <p>Resume documents, vault credentials, account passwords, cookies, and application submission controls are not exposed to the extension.</p>
  </section>
</main>

<style>
  .extension-connections{display:grid;gap:1.25rem}
  .page-header{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem}
  .page-header h1{margin:.15rem 0 .5rem}
  .page-header p{max-width:48rem}
  .panel{background:var(--surface,Canvas);border:1px solid var(--border,rgba(128,128,128,.25));border-radius:14px;padding:1.25rem;min-width:0}
  .section-heading{margin-bottom:1rem}
  .section-heading h2,.safety-panel h2{margin:0 0 .3rem}
  .section-heading p,.safety-panel p{color:var(--muted,GrayText);margin:.2rem 0}
  .compact-form{display:grid;gap:.75rem;max-width:42rem}
  input:not([type=checkbox]),textarea{box-sizing:border-box;width:100%;padding:.7rem;border:1px solid var(--border,GrayText);border-radius:8px;background:var(--background,Canvas);color:inherit}
  fieldset{border:1px solid var(--border,rgba(128,128,128,.25));border-radius:10px;padding:.8rem}
  legend{font-weight:650;padding:0 .3rem}
  .permission-option{display:flex;align-items:flex-start;gap:.65rem;padding:.55rem 0;font-weight:400}
  .permission-option input{margin-top:.25rem}
  .permission-option span{display:grid;gap:.15rem}
  .permission-option small,.connection-row small{color:var(--muted,GrayText)}
  button,.secondary{display:inline-flex;justify-content:center;align-items:center;border:0;border-radius:8px;padding:.65rem .9rem;font:inherit;font-weight:650;text-decoration:none;cursor:pointer}
  button:not(.secondary):not(.danger-button){background:var(--mx-accent);color:var(--mx-accent-foreground)}
  .secondary{border:1px solid var(--mx-border);background:var(--mx-surface-muted);color:var(--mx-text)}
  .danger-button{background:transparent;color:var(--danger,#b42318);border:1px solid currentColor}
  button:disabled{opacity:.55;cursor:not-allowed}
  .token-panel{display:grid;gap:.6rem;margin-top:1rem;padding:1rem;border:1px solid var(--accent,#0d9488);border-radius:10px}
  .connection-list{display:grid;gap:.75rem}
  .connection-row{display:flex;justify-content:space-between;align-items:center;gap:1rem;padding:.75rem 0;border-bottom:1px solid var(--border,rgba(128,128,128,.2))}
  .connection-row:last-child{border-bottom:0}
  .connection-row p{margin:.3rem 0;overflow-wrap:anywhere}
  .connection-row small{display:block;margin-top:.2rem}
  .notice{color:var(--success,#067647)}
  .error{color:var(--danger,#b42318)}
  .muted-status,.empty-state{color:var(--muted,GrayText)}
  @media(max-width:600px){.page-header,.connection-row{flex-direction:column;align-items:stretch}.page-header .secondary{align-self:flex-start}}
</style>
