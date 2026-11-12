<script lang="ts">
  import type { PageData } from './$types.js';
  export let data: PageData;
  let selected = new Set<string>();
  let dailyQuota = 3;
  let maxConcurrency = 1;
  let notice = '';
  let errorMessage = '';
  let busy = false;
  let adapterPlatform = 'greenhouse';
  let employerName = '';
  let host = 'boards.greenhouse.io';
  let evidenceUrl = '';
  let permissionNotes = '';
  let permissionConfirmed = false;
  let capabilities = ['open', 'autofill', 'screening'];
  let accountByApplication: Record<string, string> = Object.fromEntries(data.applications.map((app) => [
    app.id,
    data.accounts.find((account) => account.platformId === app.provider)?.id ?? ''
  ]));

  function toggleApplication(id: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(id); else next.delete(id);
    selected = next;
  }

  async function createSession(event: SubmitEvent) {
    event.preventDefault();
    busy = true; notice = ''; errorMessage = '';
    if ([...selected].some((id) => {
      const application = data.applications.find((item) => item.id === id);
      return Boolean(application && ['greenhouse', 'lever'].includes(application.provider) && !accountByApplication[id]);
    })) {
      errorMessage = 'Choose a connected account for every Greenhouse or Lever application.';
      busy = false;
      return;
    }
    try {
      const response = await fetch('/api/application-sessions', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          applicationIds: [...selected],
          mode: 'prepare',
          dailyQuota,
          maxConcurrency,
          accountByApplication: Object.fromEntries([...selected]
            .filter((id) => Boolean(accountByApplication[id]))
            .map((id) => [id, accountByApplication[id]]))
        })
      });
      const result = await response.json() as { session?: { id: string }; error?: string };
      if (!response.ok || !result.session) throw new Error(result.error ?? 'Session could not be created.');
      location.reload();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Session could not be created.'; }
    finally { busy = false; }
  }

  async function saveAdapter(event: SubmitEvent) {
    event.preventDefault();
    busy = true; notice = ''; errorMessage = '';
    try {
      const response = await fetch('/api/application-adapters', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          platformId: adapterPlatform, employerName, host, evidenceUrl: evidenceUrl || null,
          permissionNotes: permissionNotes || null, capabilities, permissionConfirmed,
          maxDailySubmissions: dailyQuota, maxConcurrency
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Permission record could not be saved.');
      location.reload();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Permission record could not be saved.'; }
    finally { busy = false; }
  }

  async function sessionAction(id: string, action: 'pause' | 'resume' | 'stop') {
    busy = true; errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + id, {
        method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Session update failed.');
      location.reload();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Session update failed.'; }
    finally { busy = false; }
  }


  async function updateItem(sessionId: string, itemId: string, action: 'mark_ready' | 'needs_user' | 'blocked' | 'cancel' | 'retry') {
    busy = true; errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Queue item update failed.');
      location.reload();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Queue item update failed.'; }
    finally { busy = false; }
  }

  async function recordManualSubmission(sessionId: string, itemId: string, employer: string, title: string) {
    if (!window.confirm('Have you already submitted ' + title + ' to ' + employer + ' directly on the employer website? Maxer will only record your confirmation.')) return;
    busy = true; errorMessage = ''; notice = '';
    try {
      const response = await fetch('/api/application-sessions/' + sessionId + '/items/' + itemId, {
        method: 'PATCH', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'record_submitted', confirmed: true })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Manual submission could not be recorded.');
      notice = 'Your manual submission confirmation was recorded.';
      location.reload();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Manual submission could not be recorded.'; }
    finally { busy = false; }
  }

  async function claimNext(id: string) {
    busy = true; notice = ''; errorMessage = '';
    try {
      const response = await fetch('/api/application-sessions/' + id + '/next', { method: 'POST' });
      const result = await response.json() as { item?: { title: string; employerName: string; status: string } | null; session?: unknown; error?: string };
      if (!response.ok) throw new Error(result.error ?? 'No queue item could be claimed.');
      notice = result.item ? 'Prepared queue item: ' + result.item.employerName + ' — ' + result.item.title + '. Open Applications to continue the visible browser workflow and final review.' : 'No queue item is currently ready.';
      location.reload();
    } catch (error) { errorMessage = error instanceof Error ? error.message : 'Queue operation failed.'; }
    finally { busy = false; }
  }
</script>

<svelte:head><title>Application sessions · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/applications">← Applications</a>
  <p class="eyebrow">APPLICATION AUTOMATION</p>
  <h1>Application sessions</h1>
  <p class="muted">Build a durable queue and prepare applications one at a time. Maxer may open the visible employer page, autofill permitted blank fields, and help review application information. You select documents and activate the employer's final Submit control yourself.</p>
  {#if notice}<p class="notice" role="status">{notice}</p>{/if}
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}

  <section class="panel account-panel">
    <h2>Employer adapter permissions</h2>
    <p class="fine-print">Record permission separately for each exact employer host, including the employer-specific Workday tenant or iCIMS subdomain. A saved record does not grant blanket permission. Record only the exact opening, autofill, and screening operations the employer permits. Maxer never activates the final Submit control.</p>
    <form class="account-form" onsubmit={saveAdapter}>
      <label>Platform
        <select bind:value={adapterPlatform} onchange={() => host = adapterPlatform === 'greenhouse' ? 'boards.greenhouse.io' : 'jobs.lever.co'}>
          <option value="greenhouse">Greenhouse</option><option value="lever">Lever</option>
        </select>
      </label>
      <label>Employer name<input bind:value={employerName} maxlength="160" required /></label>
      <label>Exact application host<input bind:value={host} maxlength="253" required placeholder={adapterPlatform === 'workday' ? 'tenant.wd5.myworkdayjobs.com' : adapterPlatform === 'icims' ? 'careers-company.icims.com' : ''} /></label>
      <label>Permission evidence URL<input type="url" bind:value={evidenceUrl} placeholder="https://employer.example/terms" /></label>
      <label>Permission notes<textarea bind:value={permissionNotes} rows="3" maxlength="2000" placeholder="Record the employer's documented permission and scope."></textarea></label>
      <fieldset>
        <legend>Allowed capabilities</legend>
        {#each ['open','autofill','screening'] as capability}
          <label class="check-option"><input type="checkbox" checked={capabilities.includes(capability)} onchange={(event) => capabilities = event.currentTarget.checked ? [...capabilities, capability] : capabilities.filter((item) => item !== capability)} /><span>{capability}</span></label>
        {/each}
      </fieldset>
      <label class="check-option"><input type="checkbox" bind:checked={permissionConfirmed} /><span>I reviewed the cited employer permission and confirm these capabilities are allowed.</span></label>
      <button class="primary" type="submit" disabled={busy || !employerName.trim() || !host.trim()}>Save employer permission</button>
    </form>
    {#if data.adapters.length}
      <div class="account-list">
        {#each data.adapters as adapter (adapter.id)}
          <article class="account-card">
            <h3>{adapter.employerName}</h3>
            <p>{adapter.platformId} · {adapter.host} · {adapter.permissionStatus}</p>
            <p class="fine-print">Allowed: {adapter.allowedCapabilities.join(', ') || 'none'} · Daily limit: {adapter.maxDailySubmissions}</p>
            {#if adapter.evidenceUrl}<a class="text-link" href={adapter.evidenceUrl} target="_blank" rel="noopener noreferrer">Permission evidence</a>{/if}
          </article>
        {/each}
      </div>
    {/if}
  </section>

  <section class="panel account-panel">
    <h2>Create a session</h2>
    <form class="account-form" onsubmit={createSession}>
      <p class="fine-print">Submission stays under your control. Maxer never clicks the employer's final Submit button.</p>
      <label>Daily application limit<input type="number" min="1" max="25" bind:value={dailyQuota} /></label>
      <label>Concurrent applications (currently serialized)<input type="number" min="1" max="1" bind:value={maxConcurrency} /></label>
      <fieldset>
        <legend>Select applications ({selected.size} selected)</legend>
        {#each data.applications as application (application.id)}
          <label class="check-option">
            <input type="checkbox" checked={selected.has(application.id)} onchange={(event) => toggleApplication(application.id, event.currentTarget.checked)} />
            <span>{application.employerName} — {application.title} · {application.status}</span>
          </label>
          {#if selected.has(application.id) && data.accounts.some((account) => account.platformId === application.provider)}
            <label>Destination account
              <select bind:value={accountByApplication[application.id]}>
                {#each data.accounts.filter((account) => account.platformId === application.provider) as account}
                  <option value={account.id}>{account.displayName}</option>
                {/each}
              </select>
            </label>
          {/if}
        {/each}
      </fieldset>
      <button class="primary" type="submit" disabled={busy || selected.size === 0}>Create preparation session</button>
    </form>
  </section>

  <section class="panel account-panel">
    <h2>Saved sessions</h2>
    {#if data.sessions.length}
      <div class="account-list">
        {#each data.sessions as session (session.id)}
          <article class="account-card">
            <div class="section-heading"><div><h3>Prepare/review session</h3><p>{session.status} · {session.items.length} application(s)</p></div></div>
            {#if session.pauseReason}<p class="fine-print">{session.pauseReason}</p>{/if}
            <ul class="preparation-list">
              {#each session.items as item (item.id)}
                <li>
                  {item.employerName} — {item.title}: {item.status === 'blocked' && item.lastError?.includes('Cancelled') ? 'cancelled' : item.status}{#if item.submissionResult} · {item.submissionResult}{/if}{#if item.lastError}<p class="fine-print">{item.lastError}</p>{/if}
                  <div class="account-card-actions">
                    {#if item.status === 'preparing'}
                      <button class="secondary" type="button" disabled={busy} onclick={() => updateItem(session.id,item.id,'mark_ready')}>Mark review-ready</button>
                    {/if}
                    {#if item.status === 'awaiting_approval'}
                      <span class="fine-print">Review and submit on the employer website yourself. Record it here only after submission is complete.</span>
                      <button class="primary" type="button" disabled={busy} onclick={() => recordManualSubmission(session.id,item.id,item.employerName,item.title)}>I submitted manually</button>
                    {/if}
                    {#if item.status === 'needs_user'}
                      <span class="fine-print">Manual verification required. This submission will not be retried.</span>
                      <button class="quiet-button" type="button" disabled={busy} onclick={() => updateItem(session.id,item.id,'blocked')}>Resolve without retry</button>
                    {/if}
                    {#if item.status === 'failed'}
                      <button class="secondary" type="button" disabled={busy || item.attempts >= 10} onclick={() => updateItem(session.id,item.id,'retry')}>Retry preparation</button>
                    {/if}
                    {#if ['queued','preparing','ready','awaiting_approval','paused'].includes(item.status)}
                      <button class="quiet-button" type="button" disabled={busy} onclick={() => updateItem(session.id,item.id,'cancel')}>Cancel queue item</button>
                    {/if}
                  </div>
                </li>
              {/each}
            </ul>
            <div class="account-card-actions">
              {#if ['queued','running'].includes(session.status)}<button class="secondary" type="button" disabled={busy} onclick={() => sessionAction(session.id,'pause')}>Pause</button>{/if}
              {#if session.status === 'paused'}<button class="secondary" type="button" disabled={busy} onclick={() => sessionAction(session.id,'resume')}>Resume</button>{/if}
              {#if !['stopped','completed','failed'].includes(session.status)}<button class="quiet-button" type="button" disabled={busy} onclick={() => sessionAction(session.id,'stop')}>Stop</button>{/if}
              {#if ['queued','running'].includes(session.status)}<button class="secondary" type="button" disabled={busy} onclick={() => claimNext(session.id)}>Prepare next</button>{/if}
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <p class="fine-print">No application sessions created yet.</p>
    {/if}
  </section>
</main>
