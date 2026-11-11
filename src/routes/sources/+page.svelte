<script lang="ts">
  import type { PageData } from './$types.js';
  import { APPLICATION_PLATFORM_CATALOG } from '#lib/application-platforms.js';
  export let data: PageData;
  type HealthEvent = PageData['sources'][number]['healthHistory']['events'][number];
  type HistoryState = { events: HealthEvent[]; hasMore: boolean; loading: boolean; error: string };
  type AccessPolicy = NonNullable<PageData['sources'][number]['accessPolicy']>;
  type PolicyDraft = {
    status: AccessPolicy['status'];
    evidenceUrl: string;
    termsUrl: string;
    attributionText: string;
    retentionDays: number | null;
    requestsPerMinute: number;
    maxPages: number;
    reviewNotes: string;
    capabilities: AccessPolicy['capabilities'];
  };
  let errorMessage = '';
  let savingId = '';
  let boardName = '';
  let boardUrl = '';
  let boardBusy = false;
  let boardNotice = '';
  let policyNotice = '';
  let policySavingId = '';
  let policyDrafts = Object.fromEntries(data.sources.filter((source) => source.accessPolicy).map((source) => {
    const policy = source.accessPolicy!;
    return [source.id, {
      status: policy.status,
      evidenceUrl: policy.evidenceUrl ?? '',
      termsUrl: policy.termsUrl ?? '',
      attributionText: policy.attributionText ?? '',
      retentionDays: policy.retentionDays,
      requestsPerMinute: policy.requestsPerMinute,
      maxPages: policy.maxPages,
      reviewNotes: policy.reviewNotes ?? '',
      capabilities: policy.capabilities.map((item) => ({ ...item }))
    }];
  })) as Record<string, PolicyDraft>;
  let histories = Object.fromEntries(data.sources.map((source) => [
    source.id,
    { ...source.healthHistory, loading: false, error: '' }
  ])) as Record<string, HistoryState>;

  function getHistory(id: string): HistoryState {
    return histories[id] ?? { events: [], hasMore: false, loading: false, error: '' };
  }

  function formatDuration(milliseconds: number): string {
    if (milliseconds < 1000) return milliseconds + ' ms';
    return (milliseconds / 1000).toFixed(milliseconds < 10000 ? 1 : 0) + ' s';
  }

  async function loadMoreHistory(id: string) {
    const current = histories[id];
    const before = current?.events.at(-1)?.id;
    if (!current || !current.hasMore || before === undefined || current.loading) return;
    histories = { ...histories, [id]: { ...current, loading: true, error: '' } };
    try {
      const response = await fetch('/api/sources/' + id + '/history?before=' + before);
      const result = await response.json() as { events?: HealthEvent[]; hasMore?: boolean; error?: string };
      if (!response.ok || !result.events) throw new Error(result.error ?? 'History could not be loaded.');
      histories = {
        ...histories,
        [id]: {
          events: [...current.events, ...result.events],
          hasMore: Boolean(result.hasMore),
          loading: false,
          error: ''
        }
      };
    } catch (error) {
      histories = {
        ...histories,
        [id]: { ...current, loading: false, error: error instanceof Error ? error.message : 'History could not be loaded.' }
      };
    }
  }

  async function setEnabled(id: string, enabled: boolean) {
    savingId = id;
    errorMessage = '';
    try {
      const response = await fetch('/api/sources/' + id, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ enabled }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? 'Source update failed.');
      location.reload();
    } catch (error) {
      errorMessage = error instanceof Error ? error.message : 'Source update failed.';
    } finally { savingId = ''; }
  }

  async function saveAccessPolicy(id: string, event: SubmitEvent) {
    event.preventDefault();
    const draft = policyDrafts[id];
    if (!draft) return;
    policySavingId = id;
    policyNotice = '';
    try {
      const response = await fetch('/api/sources/' + id + '/policy', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...draft,
          evidenceUrl: draft.evidenceUrl.trim() || null,
          termsUrl: draft.termsUrl.trim() || null,
          attributionText: draft.attributionText.trim() || null,
          reviewNotes: draft.reviewNotes.trim() || null,
          capabilities: draft.capabilities.map((item) => ({
            ...item,
            evidenceUrl: item.evidenceUrl?.trim() || null,
            permissionBasis: item.permissionBasis || null
          }))
        })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Source policy could not be saved.');
      location.reload();
    } catch (error) {
      policyNotice = error instanceof Error ? error.message : 'Source policy could not be saved.';
    } finally {
      policySavingId = '';
    }
  }

  async function addBoard(event: SubmitEvent) {
    event.preventDefault();
    boardBusy = true;
    boardNotice = '';
    try {
      const response = await fetch('/api/custom-boards', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ displayName: boardName, url: boardUrl })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to save this board.');
      location.reload();
    } catch (error) {
      boardNotice = error instanceof Error ? error.message : 'Unable to save this board.';
    } finally {
      boardBusy = false;
    }
  }

  async function setBoardEnabled(id: string, enabled: boolean) {
    boardBusy = true;
    try {
      const response = await fetch('/api/custom-boards/' + id, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ enabled })
      });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to update this board.');
      location.reload();
    } catch (error) {
      boardNotice = error instanceof Error ? error.message : 'Unable to update this board.';
    } finally {
      boardBusy = false;
    }
  }

  async function removeBoard(id: string) {
    boardBusy = true;
    try {
      const response = await fetch('/api/custom-boards/' + id, { method: 'DELETE' });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error ?? 'Unable to remove this board.');
      location.reload();
    } catch (error) {
      boardNotice = error instanceof Error ? error.message : 'Unable to remove this board.';
    } finally {
      boardBusy = false;
    }
  }
</script>

<svelte:head><title>Sources · Maxer</title></svelte:head>
<main class="content standalone">
  <a class="back-link" href="/">← Dashboard</a>
  <p class="eyebrow">SOURCE COVERAGE</p>
  <h1>Job sources</h1>
  <p class="muted">Maxer recognizes major ATS providers, job boards, and employer career portals. Save any public HTTPS board below for one-click manual access. Read-only job feeds are available from Greenhouse, Lever, Jobicy, and Remote OK. Adzuna and USAJOBS are enabled when their API credentials are configured. Other sites remain manual-only unless an authorized feed is added.</p>
  <section class="panel">
    <div class="section-heading"><div><h2>Your custom boards</h2><p class="fine-print">Add company career pages, recruiting portals, niche boards, or any other public HTTPS destination.</p></div></div>
    <form class="compact-form" onsubmit={addBoard}>
      <label for="custom-board-name">Board name</label>
      <input id="custom-board-name" bind:value={boardName} maxlength="120" required placeholder="Company careers, local trade jobs, university portal…" />
      <label for="custom-board-url">Board URL</label>
      <input id="custom-board-url" type="url" bind:value={boardUrl} maxlength="2048" required placeholder="https://careers.example.com/jobs" />
      <button class="secondary" type="submit" disabled={boardBusy}>{boardBusy ? 'Saving…' : 'Add custom board'}</button>
    </form>
    {#if boardNotice}<p class="error" role="alert">{boardNotice}</p>{/if}
    {#if data.customBoards.length}
      <div class="job-list">
        {#each data.customBoards as board}
          <article class="job-card">
            <div class="source-card-heading">
              <div>
                <h3>{board.displayName}</h3>
                <p>{board.platformName} · {board.enabled ? 'Available' : 'Disabled'}</p>
                <a class="text-link" href={board.url} target="_blank" rel="noopener noreferrer">Open board</a>
              </div>
              <div class="job-actions">
                <button class="secondary" type="button" disabled={boardBusy} onclick={() => setBoardEnabled(board.id, !board.enabled)}>{board.enabled ? 'Disable' : 'Enable'}</button>
                <button class="quiet-button" type="button" disabled={boardBusy} onclick={() => removeBoard(board.id)}>Remove</button>
              </div>
            </div>
          </article>
        {/each}
      </div>
    {:else}
      <p class="fine-print">No custom boards saved yet.</p>
    {/if}
  </section>
  <details class="panel">
    <summary><strong>Supported platform directory</strong></summary>
    <p class="fine-print">Detection is informational. It does not imply an API integration or permission to automate that site. Manual access is available for all public HTTPS destinations.</p>
    <h3>Common platforms</h3>
    <div class="source-platform-grid">
      {#each APPLICATION_PLATFORM_CATALOG.filter((platform) => platform.group === 'common') as platform}
        <div><strong>{platform.label}</strong><small>{platform.category}</small></div>
      {/each}
    </div>
    <h3>Additional and specialist platforms</h3>
    <div class="source-platform-grid">
      {#each APPLICATION_PLATFORM_CATALOG.filter((platform) => platform.group === 'additional') as platform}
        <div><strong>{platform.label}</strong><small>{platform.category}</small></div>
      {/each}
    </div>
  </details>
  <section class="panel">
    <h2>Find an employer board identifier</h2>
    <p>Use the employer's public career page and enter its board or site identifier on the dashboard. For every other provider, add the complete public URL under Your custom boards.</p>
    <h3>Greenhouse</h3>
    <p>For a hosted board URL such as <code>https://boards.greenhouse.io/acme</code>, enter <code>acme</code>. This final URL segment is the Greenhouse board token.</p>
    <p><a href="https://support.greenhouse.io/hc/en-us/articles/5888210160155-Find-your-job-board-URL" target="_blank" rel="noopener noreferrer">How to find a Greenhouse board URL</a> · <a href="https://docs.greenhouse.io/job-board" target="_blank" rel="noopener noreferrer">Greenhouse Job Board API</a></p>
    <h3>Lever</h3>
    <p>For a Lever career page such as <code>https://jobs.lever.co/acme</code>, enter <code>acme</code>. Lever uses a site name to namespace an employer's postings; it is often the company name without spaces.</p>
    <p><a href="https://github.com/lever/postings-api" target="_blank" rel="noopener noreferrer">Lever Postings API guide</a></p>
    <p class="fine-print">Each API connector retrieves postings only for the configured employer board. Custom boards are saved as manual links and are not fetched, scraped, or included in automatic searches.</p>
    <a class="text-link" href="/">Go to dashboard to add a board</a>
  </section>
  {#if errorMessage}<p class="error" role="alert">{errorMessage}</p>{/if}
  {#if policyNotice}<p class="error" role="alert">{policyNotice}</p>{/if}
  {#if data.sources.length}
    <div class="job-list">
      {#each data.sources as source}
        <article class="job-card source-card">
          <div class="source-card-heading">
            <div>
              <h3>{source.displayName}</h3>
              <p>{source.kind} · {source.identifier}</p>
              <small>{source.lastSuccessAt ? 'Last successful retrieval: ' + new Date(source.lastSuccessAt).toLocaleString() : 'Not searched yet'}</small>
              {#if source.lastErrorAt}<small class="error">Most recent failure: {source.lastErrorCode ?? 'Unknown error'}</small>{/if}
            </div>
            <div class="job-actions">
              <span class="status-dot" class:status-on={source.enabled}>{source.enabled ? 'Enabled' : 'Disabled'}</span>
              <button class="secondary" disabled={savingId === source.id} onclick={() => setEnabled(source.id, !source.enabled)}>{source.enabled ? 'Disable' : 'Enable'}</button>
            </div>
          </div>
          {#if source.accessPolicy}
            {@const draft = policyDrafts[source.id]}
            {#if draft}
            <details class="source-history">
              <summary><strong>Access policy · {source.accessPolicy.status}</strong></summary>
              <p class="fine-print">{source.accessPolicy.accessType} · {source.accessPolicy.host}. Only capabilities explicitly approved with evidence may be used. All grants start denied.</p>
              <form class="compact-form" onsubmit={(event) => saveAccessPolicy(source.id, event)}>
                <label for={'policy-status-' + source.id}>Review status</label>
                <select id={'policy-status-' + source.id} bind:value={draft.status}>
                  <option value="unreviewed">Unreviewed</option>
                  <option value="approved">Approved</option>
                  <option value="restricted">Restricted</option>
                  <option value="revoked">Revoked</option>
                  <option value="expired">Expired</option>
                </select>
                <label for={'policy-evidence-' + source.id}>Permission documentation URL</label>
                <input id={'policy-evidence-' + source.id} type="url" bind:value={draft.evidenceUrl} placeholder="https://…" />
                <label for={'policy-terms-' + source.id}>Terms / permission URL</label>
                <input id={'policy-terms-' + source.id} type="url" bind:value={draft.termsUrl} placeholder="https://…" />
                <label for={'policy-attribution-' + source.id}>Required attribution</label>
                <input id={'policy-attribution-' + source.id} bind:value={draft.attributionText} maxlength="1000" />
                <label for={'policy-retention-' + source.id}>Maximum retention (days; blank if not specified)</label>
                <input id={'policy-retention-' + source.id} type="number" min="1" max="3650" bind:value={draft.retentionDays} />
                <label for={'policy-rate-' + source.id}>Request budget per minute</label>
                <input id={'policy-rate-' + source.id} type="number" min="1" max="120" bind:value={draft.requestsPerMinute} required />
                <label for={'policy-pages-' + source.id}>Maximum pages per fetch</label>
                <input id={'policy-pages-' + source.id} type="number" min="1" max="100" bind:value={draft.maxPages} required />
                <h4>Operation permissions</h4>
                {#each draft.capabilities as capability}
                  <div class="compact-form">
                    <label><input type="checkbox" bind:checked={capability.allowed} /> {capability.capability}</label>
                    <label for={'policy-permission-' + source.id + '-' + capability.capability}>Permission basis</label>
                    <select id={'policy-permission-' + source.id + '-' + capability.capability} bind:value={capability.permissionBasis}>
                      <option value={null}>Not granted</option>
                      <option value="api_documentation">API documentation</option>
                      <option value="terms_of_service">Terms of service</option>
                      <option value="partner_agreement">Partner agreement</option>
                      <option value="written_authorization">Written authorization</option>
                    </select>
                    <label for={'policy-capability-evidence-' + source.id + '-' + capability.capability}>Operation-specific evidence URL (optional)</label>
                    <input id={'policy-capability-evidence-' + source.id + '-' + capability.capability} type="url" bind:value={capability.evidenceUrl} placeholder="Uses policy evidence URL when blank" />
                  </div>
                {/each}
                <label for={'policy-notes-' + source.id}>Review notes</label>
                <textarea id={'policy-notes-' + source.id} rows="3" bind:value={draft.reviewNotes} maxlength="4000"></textarea>
                <button class="secondary" type="submit" disabled={policySavingId === source.id}>{policySavingId === source.id ? 'Saving…' : 'Save access policy'}</button>
                <p class="fine-print">Approval requires HTTPS evidence and a permission basis for every granted operation. Restricted or revoked policies disable all grants. Application-form permissions are separate from job-feed permissions.</p>
              </form>
            </details>
            {/if}
          {/if}
          <section class="source-history" aria-label={'Health history for ' + source.displayName}>
            <div class="section-heading"><h4>Health history</h4><span class="fine-print">Newest first</span></div>
            {#if getHistory(source.id).events.length}
              <ol class="health-events">
                {#each getHistory(source.id).events as event (event.id)}
                  <li class:health-failure={event.status === 'failure'}>
                    <div class="health-event-heading">
                      <strong>{event.status === 'success' ? 'Successful fetch' : 'Failed fetch'}</strong>
                      <time datetime={event.completedAt}>{new Date(event.completedAt).toLocaleString()}</time>
                    </div>
                    <p>{event.jobsReturned} postings · {formatDuration(event.durationMs)}</p>
                    {#if event.errorMessage}<small class="error">{event.errorCode}: {event.errorMessage}</small>{/if}
                  </li>
                {/each}
              </ol>
            {:else}
              <p class="fine-print">No search attempts have been recorded for this board yet.</p>
            {/if}
            {#if getHistory(source.id).error}<p class="error" role="alert">{getHistory(source.id).error}</p>{/if}
            {#if getHistory(source.id).hasMore}
              <button class="secondary history-more" disabled={getHistory(source.id).loading} onclick={() => loadMoreHistory(source.id)}>{getHistory(source.id).loading ? 'Loading…' : 'Load older attempts'}</button>
            {/if}
          </section>
        </article>
      {/each}
    </div>
  {:else}
    <div class="empty-state"><h2>No sources configured</h2><p>Add an employer board from the dashboard.</p><a class="text-link" href="/">Return to dashboard</a></div>
  {/if}
</main>
